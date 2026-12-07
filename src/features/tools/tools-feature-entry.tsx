import Ionicons from '@expo/vector-icons/Ionicons'
import { Link } from 'expo-router'
import { Card } from 'heroui-native/card'
import type { ComponentProps } from 'react'
import { Pressable, View } from 'react-native'

import { useLanguage, type TranslationKey } from '@/features/shell/data-access/i18n'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

type ToolIcon = ComponentProps<typeof Ionicons>['name']
type ToolItem = {
  descriptionKey: TranslationKey
  href: `/tools/${string}`
  icon: ToolIcon
  id: string
  titleKey: TranslationKey
}

const toolItems = [
  {
    descriptionKey: 'tools.walletActionsDesc',
    href: '/tools/wallet-actions',
    icon: 'wallet-outline',
    id: 'wallet-actions',
    titleKey: 'tools.walletActions',
  },
] as const satisfies readonly ToolItem[]

export function ToolsFeatureEntry() {
  const { tintColor } = useTheme()
  const { t } = useLanguage()

  return (
    <ShellUiPage>
      {toolItems.map((item) => (
        <Link asChild href={item.href} key={item.id}>
          <Pressable accessibilityRole="button">
            <Card className="gap-2 p-5">
              <View className="flex-row items-center gap-2">
                <Ionicons color={tintColor} name={item.icon} size={22} />
                <Card.Title className="flex-1 text-xl font-bold">{t(item.titleKey)}</Card.Title>
                <Ionicons color={tintColor} name="chevron-forward" size={18} />
              </View>
              <Card.Description className="leading-relaxed">{t(item.descriptionKey)}</Card.Description>
            </Card>
          </Pressable>
        </Link>
      ))}
    </ShellUiPage>
  )
}
