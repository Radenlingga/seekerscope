import type { Account } from '@wallet-ui/react-native-kit'
import { getBase58Decoder, getBase64Encoder, getTransactionDecoder, type Transaction } from '@solana/kit'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { fetchJupiterSwapTransaction, type JupiterQuote } from '@/features/swap/data-access/jupiter-client'

export async function executeJupiterSwap({
  account,
  client,
  quote,
  signAndSendTransactions,
}: {
  account: Account
  client: SolanaClient
  quote: JupiterQuote
  signAndSendTransactions: (transaction: Transaction, minContextSlot: bigint) => Promise<Uint8Array>
}): Promise<string> {
  const swapTransaction = await fetchJupiterSwapTransaction({ quote, userPublicKey: account.address })
  const transaction = getTransactionDecoder().decode(getBase64Encoder().encode(swapTransaction))
  const minContextSlot = await client.rpc.getSlot({ commitment: 'confirmed' }).send()
  const signatureBytes = await signAndSendTransactions(transaction, minContextSlot)
  const signature = getBase58Decoder().decode(signatureBytes)
  if (!signature) {
    throw new Error('Swap submitted but no signature was returned by the wallet.')
  }
  return signature
}
