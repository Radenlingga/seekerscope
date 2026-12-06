import type { Account } from '@wallet-ui/react-native-kit'
import {
  decompileTransactionMessageFetchingLookupTables,
  getBase58Decoder,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  type Transaction,
} from '@solana/kit'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { fetchJupiterSwapTransaction, type JupiterQuote } from '@/features/swap/data-access/jupiter-client'
import { buildSwapExpectation } from '@/features/swap/util/swap-expectation'
import { verifySwapBySimulation } from '@/features/swap/util/verify-swap-simulation'
import {
  deriveSwapAllowedSystemDestinations,
  verifySwapTransactionStructure,
} from '@/features/swap/util/verify-swap-transaction'

export async function executeJupiterSwap({
  account,
  client,
  expectedInAmount,
  expectedInputMint,
  expectedOutputMint,
  quote,
  signAndSendTransactions,
  slippageBps,
}: {
  account: Account
  client: SolanaClient
  // The amount the user typed, in base units, from the swap screen's
  // own parser — the authoritative input for the verification
  // expectation (finding N9). The quote is only used if it quotes
  // exactly this amount.
  expectedInAmount: bigint
  // The mints of the tokens the user selected on the swap screen —
  // the authoritative pair for the expectation (finding N13). The
  // quote is only used if it quotes exactly this pair.
  expectedInputMint: string
  expectedOutputMint: string
  quote: JupiterQuote
  signAndSendTransactions: (transaction: Transaction, minContextSlot: bigint) => Promise<Uint8Array>
  // The slippage tolerance the user picked on the swap screen; the
  // minimum-out bound is derived from it, not from the server.
  slippageBps: number
}): Promise<string> {
  // Anchor the expectation to the user BEFORE the swap transaction
  // is fetched (findings N9 + N13): buildSwapExpectation throws when
  // the quote's inAmount differs from the amount the user entered,
  // or when its input/output mints differ from the tokens the user
  // selected, so a disagreeing quote cancels the swap before any
  // server-built transaction exists. Both verification layers below
  // measure against this expectation — the typed amount, the
  // selected pair, and the stricter of the user's slippage bound and
  // the server's threshold — never against the server's numbers
  // alone.
  const expectation = buildSwapExpectation({
    expectedInAmount,
    expectedInputMint,
    expectedOutputMint,
    quote,
    slippageBps,
    userAddress: account.address,
  })

  const swapTransaction = await fetchJupiterSwapTransaction({ quote, userPublicKey: account.address })
  const transactionBytes = getBase64Encoder().encode(swapTransaction)
  const transaction = getTransactionDecoder().decode(transactionBytes)
  // Decompiled view of the same bytes for the structural check (the
  // wire transaction above is what the wallet ultimately signs).
  const message = await decompileTransactionMessageFetchingLookupTables(
    getCompiledTransactionMessageDecoder().decode(transactionBytes),
    client.rpc,
  )

  // Pre-signing verification (v1.3.7, finding N8): the transaction
  // above was built by a server, so it is verified in two layers
  // before the wallet is ever asked to sign. Either layer rejecting
  // cancels the swap with the reason shown to the user — the same
  // error path every other swap failure takes (the swap screen shows
  // it and the wallet-feedback toast reports the attempt as failed).
  const structural = await verifySwapTransactionStructure(
    { feePayer: message.feePayer.address, instructions: message.instructions },
    {
      ...expectation,
      allowedSystemDestinations: await deriveSwapAllowedSystemDestinations({
        inputMint: expectation.inputMint,
        userAddress: account.address,
      }),
    },
  )
  if (!structural.ok) {
    throw new Error(`Swap cancelled before signing: ${structural.reason}`)
  }
  await verifySwapBySimulation({ client, expectation, transaction })

  const minContextSlot = await client.rpc.getSlot({ commitment: 'confirmed' }).send()
  const signatureBytes = await signAndSendTransactions(transaction, minContextSlot)
  const signature = getBase58Decoder().decode(signatureBytes)
  if (!signature) {
    throw new Error('Swap submitted but no signature was returned by the wallet.')
  }
  return signature
}
