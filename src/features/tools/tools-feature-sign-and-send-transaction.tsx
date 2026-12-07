import { useLanguage } from '@/features/shell/data-access/i18n'
import {
  useWalletSignAndSendTransaction,
  type UseWalletSignAndSendTransactionProps,
} from '@/features/wallet/data-access/use-wallet-sign-and-send-transaction'
import { ToolsUiActionCard } from '@/features/tools/ui/tools-ui-action-card'

export function ToolsFeatureSignAndSendTransaction(props: UseWalletSignAndSendTransactionProps) {
  const { isPending, mutateAsync } = useWalletSignAndSendTransaction(props)
  const { t } = useLanguage()

  return (
    <ToolsUiActionCard
      actionLabel={t('tools.signAndSend')}
      defaultText="Hello Solana!"
      description={t('tools.signAndSendDesc')}
      isLoading={isPending}
      onSubmit={async (text) => {
        const signature = await mutateAsync(text)

        return {
          description: t('tools.signatureDesc').replace('{signature}', signature),
          status: 'success',
          title: t('tools.transactionSent'),
        }
      }}
      title={t('tools.signAndSend')}
    />
  )
}
