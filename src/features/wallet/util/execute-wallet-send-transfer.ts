import { Account } from '@wallet-ui/react-native-kit'
import {
  Address,
  address,
  appendTransactionMessageInstructions,
  assertIsTransactionMessageWithSingleSendingSigner,
  compileTransactionMessage,
  createTransactionMessage,
  getBase58Decoder,
  getBase64Decoder,
  getCompiledTransactionMessageEncoder,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signAndSendTransactionMessageWithSigners,
  type Instruction,
  type TransactionMessageBytesBase64,
  TransactionSendingSigner,
} from '@solana/kit'
import { getTransferSolInstruction } from '@solana-program/system'
import { findAssociatedTokenPda } from '@solana-program/token'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { assertCanPayTransactionFee } from './assert-can-pay-transaction-fee'
import { buildTokenTransferInstructions, selectTransferSources } from './plan-token-transfer'

// Fallback rent-exempt minimum for a token account, used only when no
// account size can be read at all. Since v1.3.7 (finding: hardcoded
// Token-2022 rent) the rent for a new recipient ATA is computed from
// the account size the mint requires, observed from the sender's own
// live accounts for the same mint — see the rent note in the SPL
// branch below for exactly how, and for the honest limit of that
// approach.
const FALLBACK_TOKEN_ACCOUNT_RENT_LAMPORTS = 2_039_280n

export interface SendTransferParams {
  // Base units of the token to send (lamports when sending SOL).
  amountBaseUnits: bigint
  // Token decimals as read from the wallet's token accounts on-chain.
  decimals: number
  // Mint address, or null to send native SOL.
  mint: string | null
  recipient: Address
}

interface ParsedTokenAccountInfo {
  parsed?: {
    info?: {
      tokenAmount?: { amount?: string }
    }
  }
}

// Builds and sends a real SOL or SPL transfer through the connected
// wallet, following the same message-building pattern as
// executeWalletSignAndSendTransaction: fee payer is the wallet signer, the
// fee is estimated from the compiled message before anything is signed,
// and the wallet is asked to sign and send exactly that message.
export async function executeWalletSendTransfer({
  account,
  client,
  getTransactionSigner,
  params,
}: {
  account: Account
  client: SolanaClient
  getTransactionSigner: (address: Address, minContextSlot: bigint) => TransactionSendingSigner
  params: SendTransferParams
}): Promise<string> {
  const {
    context: { slot: minContextSlot },
    value: latestBlockhash,
  } = await client.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
  const transactionSigner = getTransactionSigner(account.address, minContextSlot)

  const instructions: Instruction[] = []
  let needsAtaCreate = false
  let ataRentLamports = FALLBACK_TOKEN_ACCOUNT_RENT_LAMPORTS

  if (params.mint === null) {
    instructions.push(
      getTransferSolInstruction({
        amount: params.amountBaseUnits,
        destination: params.recipient,
        source: transactionSigner,
      }),
    )
  } else {
    const mintAddress = address(params.mint)
    // The mint account's owner is the token program that governs it
    // (classic Token or Token-2022, e.g. xStocks). Read it live instead of
    // assuming, so both families transfer correctly.
    const mintAccount = await client.rpc.getAccountInfo(mintAddress, { encoding: 'base64' }).send()
    if (!mintAccount.value) {
      throw new Error('That token mint could not be read on this cluster.')
    }
    const tokenProgram = mintAccount.value.owner

    // Sources: ALL of the sender's token accounts for this mint. The
    // split itself is planned by the pure selectTransferSources (see
    // plan-token-transfer.ts, where the offline checks pin its
    // invariants): largest first, covered greedily in one transaction.
    const owned = await client.rpc
      .getTokenAccountsByOwner(account.address, { mint: mintAddress }, { encoding: 'jsonParsed' })
      .send()
    const ownedAccounts = owned.value.map((entry) => {
      const data = (entry.account.data as ParsedTokenAccountInfo).parsed?.info?.tokenAmount?.amount
      return {
        amount: typeof data === 'string' ? BigInt(data) : 0n,
        pubkey: entry.pubkey,
        space: typeof entry.account.space === 'bigint' ? Number(entry.account.space) : undefined,
      }
    })
    const sources = selectTransferSources(ownedAccounts, params.amountBaseUnits)
    if (!sources) {
      throw new Error('The connected wallet no longer holds enough of this token.')
    }

    const [destinationAta] = await findAssociatedTokenPda({
      mint: mintAddress,
      owner: params.recipient,
      tokenProgram,
    })
    const destinationAccount = await client.rpc.getAccountInfo(destinationAta, { encoding: 'base64' }).send()
    needsAtaCreate = !destinationAccount.value
    instructions.push(
      ...buildTokenTransferInstructions({
        authority: transactionSigner,
        decimals: params.decimals,
        destinationAta,
        mint: mintAddress,
        needsAtaCreate,
        recipient: params.recipient,
        sources,
        tokenProgram,
      }),
    )
    if (needsAtaCreate) {
      // Rent for the new ATA, derived from the account size the MINT
      // requires: every existing account of a mint occupies exactly
      // that size (the 165-byte base plus the TLV space of the account
      // extensions the mint demands, e.g. for Token-2022 mints), so
      // the largest space among the sender's live accounts for this
      // same mint is that required size, not an arbitrary proxy.
      // Honest limit (Accio re-review of v1.3.7): deriving the size
      // from the mint's extension list directly would take
      // @solana-program/token-2022, which this project does not
      // bundle; and if all of the sender's accounts were plain
      // non-ATA accounts, an ATA-only extension could make a fresh
      // ATA marginally larger. The figure only feeds the pre-flight
      // SOL check below (the creation itself charges whatever the
      // network charges), and the constant fallback applies when no
      // account reports a size.
      const requiredSpace = ownedAccounts.reduce<number | undefined>(
        (largest, entry) =>
          entry.space !== undefined && (largest === undefined || entry.space > largest) ? entry.space : largest,
        undefined,
      )
      if (requiredSpace !== undefined) {
        ataRentLamports = await client.rpc.getMinimumBalanceForRentExemption(BigInt(requiredSpace)).send()
      }
    }
  }

  const baseMessage = pipe(
    createTransactionMessage({ version: 0 }),
    (transactionMessage) => setTransactionMessageFeePayerSigner(transactionSigner, transactionMessage),
    (transactionMessage) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, transactionMessage),
  )
  const message = appendTransactionMessageInstructions(instructions, baseMessage)

  assertIsTransactionMessageWithSingleSendingSigner(message)

  const encodedMessage = getCompiledTransactionMessageEncoder().encode(compileTransactionMessage(message))
  const [{ value: balance }, { value: fee }] = await Promise.all([
    client.rpc.getBalance(transactionSigner.address, { commitment: 'confirmed' }).send(),
    client.rpc
      .getFeeForMessage(getBase64Decoder().decode(encodedMessage) as TransactionMessageBytesBase64, {
        commitment: 'confirmed',
      })
      .send(),
  ])

  // A null fee estimate cancels the send outright (v1.3.7): previously
  // the sufficiency check was wrapped in `if (fee !== null)` and was
  // silently skipped in exactly the case where the fee was unknown.
  if (fee === null) {
    throw new Error(
      'The network fee could not be estimated for this transfer, so the send was cancelled. Please try again.',
    )
  }
  assertCanPayTransactionFee({ balance, fee })
  const totalSolNeeded =
    fee + (needsAtaCreate ? ataRentLamports : 0n) + (params.mint === null ? params.amountBaseUnits : 0n)
  if (balance < totalSolNeeded) {
    throw new Error(
      params.mint === null
        ? 'Not enough SOL to cover the amount plus the network fee.'
        : 'Not enough SOL to cover the network fee and the new token account rent for the recipient.',
    )
  }

  const signatureBytes = await signAndSendTransactionMessageWithSigners(message)
  const signature = getBase58Decoder().decode(signatureBytes)
  if (!signature) {
    throw new Error('Transaction submitted but no signature was returned by the wallet adapter.')
  }
  return signature
}
