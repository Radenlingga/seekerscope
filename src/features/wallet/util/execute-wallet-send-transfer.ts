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
// Rent-exempt minimum for one token account, paid by the sender when the
// recipient does not have an associated token account yet.
const TOKEN_ACCOUNT_RENT_LAMPORTS = 2_039_280n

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

    // Source: the sender's own token account holding the most of this
    // mint, read live with its pubkey (the portfolio hook aggregates
    // balances per mint and does not keep account addresses).
    const owned = await client.rpc
      .getTokenAccountsByOwner(account.address, { mint: mintAddress }, { encoding: 'jsonParsed' })
      .send()
    let source: Address | undefined
    let sourceAmount = -1n
    for (const entry of owned.value) {
      const data = (entry.account.data as ParsedTokenAccountInfo).parsed?.info?.tokenAmount?.amount
      const amount = typeof data === 'string' ? BigInt(data) : 0n
      if (amount > sourceAmount) {
        sourceAmount = amount
        source = entry.pubkey
      }
    }
    if (!source || sourceAmount < params.amountBaseUnits) {
      throw new Error('The connected wallet no longer holds enough of this token.')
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
    }
    instructions.push(
      getTransferCheckedInstruction(
        {
          amount: params.amountBaseUnits,
          authority: transactionSigner,
          destination: destinationAta,
          decimals: params.decimals,
          mint: mintAddress,
          source,
        },
        { programAddress: tokenProgram },
      ),
    )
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

  assertCanPayTransactionFee({ balance, fee })
  if (fee !== null) {
    const totalSolNeeded = fee + (needsAtaCreate ? TOKEN_ACCOUNT_RENT_LAMPORTS : 0n) + (params.mint === null ? params.amountBaseUnits : 0n)
    if (balance < totalSolNeeded) {
      throw new Error(
        params.mint === null
          ? 'Not enough SOL to cover the amount plus the network fee.'
          : 'Not enough SOL to cover the network fee and the new token account rent for the recipient.',
      )
    }
  }

  const signatureBytes = await signAndSendTransactionMessageWithSigners(message)
  const signature = getBase58Decoder().decode(signatureBytes)
  if (!signature) {
    throw new Error('Transaction submitted but no signature was returned by the wallet adapter.')
  }
  return signature
}
