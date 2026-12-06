import { useToast } from 'heroui-native/toast'

import { useLanguage, type TranslationKey } from '@/features/shell/data-access/i18n'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import type { WalletToastPlan } from '@/features/wallet/util/wallet-feedback'

// Presenter for wallet-attempt feedback plans: turns the pure decision
// in util/wallet-feedback into a HeroUI toast in the user's language.
// Connect rejections stay up until dismissed and offer a retry action
// (the connect handler passes one); every other outcome is a timed
// toast. The toast id is derived from the attempt id, so the same
// attempt can never stack two toasts.
export function useWalletFeedbackToasts() {
  const { toast } = useToast()
  const { t } = useLanguage()

  function describe(plan: WalletToastPlan): string | undefined {
    if (plan.descriptionText) {
      return plan.descriptionText
    }
    if (!plan.descriptionKey) {
      return undefined
    }
    const template = t(plan.descriptionKey as TranslationKey)
    if (plan.descriptionKey === 'feedback.connectSuccessDesc') {
      const wallet = plan.accountLabel
        ? plan.accountAddress
          ? `${plan.accountLabel} · ${ellipsify(plan.accountAddress)}`
          : plan.accountLabel
        : plan.accountAddress
          ? ellipsify(plan.accountAddress)
          : ''
      return wallet ? template.replace('{wallet}', wallet) : undefined
    }
    if (plan.detail) {
      return template.replace('{sig}', ellipsify(plan.detail, 4))
    }
    return template
  }

  function showWalletFeedback(plan: WalletToastPlan, options?: { onRetry?: () => void }) {
    const id = `wallet-feedback-${plan.attemptId}`
    const retry = plan.allowRetry ? options?.onRetry : undefined
    toast.show({
      ...(retry
        ? {
            actionLabel: t('feedback.tryAgain'),
            duration: 'persistent' as const,
            onActionPress: ({ hide }: { hide: (ids?: string) => void }) => {
              hide(id)
              retry()
            },
          }
        : {}),
      description: describe(plan),
      id,
      label: t(plan.labelKey as TranslationKey),
      placement: 'bottom',
      variant: plan.variant,
    })
  }

  return showWalletFeedback
}
