import { Account } from '@wallet-ui/react-native-kit'
import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { Address, TransactionSendingSigner } from '@solana/kit'
import { useMutation } from '@tanstack/react-query'
import { executeWalletSendTransfer, type SendTransferParams } from '@/features/wallet/util/execute-wallet-send-transfer'

export interface UseWalletSendTransferProps {
  account: Account
  client: SolanaClient
  getTransactionSigner: (address: Address, minContextSlot: bigint) => TransactionSendingSigner
}

export function useWalletSendTransfer({ account, client, getTransactionSigner }: UseWalletSendTransferProps) {
  return useMutation({
    mutationFn: (params: SendTransferParams) =>
      executeWalletSendTransfer({ account, client, getTransactionSigner, params }),
  })
}
