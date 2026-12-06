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
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
} from '@solana-program/token'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { assertCanPayTransactionFee } from './assert-can-pay-transaction-fee'

// Fallback rent-exempt minimum for a token account, used only when the
// real account size cannot be read. Since v1.3.7 (finding: hardcoded
// Token-2022 rent) the rent for a new recipient ATA is computed from
// the actual size of the sender's own account for the same mint —
// Token-2022 accounts grow with the mint's extensions, so a fixed
// 165-byte figure underfunds the check for extended mints.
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

    // Sources: ALL of the sender's token accounts for this mint, largest
    // first. The send is covered greedily across accounts in a single
    // transaction (v1.3.7: previously only the single largest account
    // was used, so a balance split across accounts could not be sent
    // even when the total was enough).
    const owned = await client.rpc
      .getTokenAccountsByOwner(account.address, { mint: mintAddress }, { encoding: 'jsonParsed' })
      .send()
    const ownedAccounts = owned.value
      .map((entry) => {
        const data = (entry.account.data as ParsedTokenAccountInfo).parsed?.info?.tokenAmount?.amount
        return { amount: typeof data === 'string' ? BigInt(data) : 0n, pubkey: entry.pubkey }
      })
      .filter((entry) => entry.amount > 0n)
      .sort((a, b) => (a.amount > b.amount ? -1 : a.amount < b.amount ? 1 : 0))
    const totalHeld = ownedAccounts.reduce((sum, entry) => sum + entry.amount, 0n)
    if (ownedAccounts.length === 0 || totalHeld < params.amountBaseUnits) {
      throw new Error('The connected wallet no longer holds enough of this token.')
    }
    const sources: { amount: bigint; pubkey: Address }[] = []
    let remaining = params.amountBaseUnits
    for (const entry of ownedAccounts) {
      if (remaining <= 0n) {
        break
      }
      const take = entry.amount < remaining ? entry.amount : remaining
      sources.push({ amount: take, pubkey: entry.pubkey })
      remaining -= take
    }

    const [destinationAta] = await findAssociatedTokenPda({
      mint: mintAddress,
      owner: params.recipient,
      tokenProgram,
    })
    const destinationAccount = await client.rpc.getAccountInfo(destinationAta, { encoding: 'base64' }).send()
    if (!destinationAccount.value) {
      needsAtaCreate = true
      instructions.push(
        getCreateAssociatedTokenIdempotentInstruction({
          ata: destinationAta,
          mint: mintAddress,
          owner: params.recipient,
          payer: transactionSigner,
          tokenProgram,
        }),
      )
      // The new ATA has the same layout as the sender's own account for
      // this mint, so its rent-exempt minimum is computed from that
      // account's real on-chain size instead of a hardcoded figure.
      const sourceAccount = await client.rpc.getAccountInfo(sources[0].pubkey, { encoding: 'base64' }).send()
      if (sourceAccount.value) {
        ataRentLamports = await client.rpc
          .getMinimumBalanceForRentExemption(BigInt(sourceAccount.value.space))
          .send()
      }
    }
    for (const source of sources) {
      instructions.push(
        getTransferCheckedInstruction(
          {
            amount: source.amount,
            authority: transactionSigner,
            destination: destinationAta,
            decimals: params.decimals,
            mint: mintAddress,
            source: source.pubkey,
          },
          { programAddress: tokenProgram },
        ),
      )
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
    throw new Error('The network fee could not be estimated for this transfer, so the send was cancelled. Please try again.')
  }
  assertCanPayTransactionFee({ balance, fee })
  const totalSolNeeded = fee + (needsAtaCreate ? ataRentLamports : 0n) + (params.mint === null ? params.amountBaseUnits : 0n)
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
