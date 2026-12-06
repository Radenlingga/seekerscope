import Constants from 'expo-constants'
import Ionicons from '@expo/vector-icons/Ionicons'
import { Link } from 'expo-router'
import { Card } from 'heroui-native/card'
import { Pressable, Text, View } from 'react-native'

import { useLanguage } from '@/features/shell/data-access/i18n'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { ShellUiLanguageSwitcher } from '@/features/shell/ui/shell-ui-language-switcher'
import { ShellUiThemeSwitcher } from '@/features/shell/ui/shell-ui-theme-switcher'
import packageJson from '../../../package.json'

export function SettingsFeatureEntry() {
  const { tintColor } = useTheme()
  const { t } = useLanguage()
  const appName = Constants.expoConfig?.name ?? 'Seekerscope'
  const appVersion = packageJson.version

  return (
    <ShellUiPage contentClassName="flex-1 justify-between gap-0">
      <View className="gap-6">
        <Link asChild href="/settings/cluster">
          <Pressable accessibilityRole="button">
            <Card className="gap-2 p-5">
              <View className="flex-row items-center gap-2">
                <Ionicons color={tintColor} name="server-outline" size={22} />
                <Card.Title className="flex-1 text-xl font-bold">Cluster</Card.Title>
                <Ionicons color={tintColor} name="chevron-forward" size={18} />
              </View>
              <Card.Description className="leading-relaxed">{t('settings.clusterDesc')}</Card.Description>
            </Card>
          </Pressable>
        </Link>
        <Link asChild href="/settings/coingecko">
          <Pressable accessibilityRole="button">
            <Card className="gap-2 p-5">
              <View className="flex-row items-center gap-2">
                <Ionicons color={tintColor} name="analytics-outline" size={22} />
                <Card.Title className="flex-1 text-xl font-bold">CoinGecko</Card.Title>
                <Ionicons color={tintColor} name="chevron-forward" size={18} />
              </View>
              <Card.Description className="leading-relaxed">{t('settings.coingeckoDesc')}</Card.Description>
            </Card>
          </Pressable>
        </Link>
        <Link asChild href="/tools/wallet-actions">
          <Pressable accessibilityRole="button">
            <Card className="gap-2 p-5">
              <View className="flex-row items-center gap-2">
                <Ionicons color={tintColor} name="wallet-outline" size={22} />
                <Card.Title className="flex-1 text-xl font-bold">{t('settings.walletActions')}</Card.Title>
                <Ionicons color={tintColor} name="chevron-forward" size={18} />
              </View>
              <Card.Description className="leading-relaxed">{t('settings.walletActionsDesc')}</Card.Description>
            </Card>
          </Pressable>
        </Link>
        <Link asChild href="/activity">
          <Pressable accessibilityRole="button">
            <Card className="gap-2 p-5">
              <View className="flex-row items-center gap-2">
                <Ionicons color={tintColor} name="time-outline" size={22} />
                <Card.Title className="flex-1 text-xl font-bold">{t('settings.activity')}</Card.Title>
                <Ionicons color={tintColor} name="chevron-forward" size={18} />
              </View>
              <Card.Description className="leading-relaxed">{t('settings.activityDesc')}</Card.Description>
            </Card>
          </Pressable>
        </Link>
        <ShellUiLanguageSwitcher />
        <ShellUiThemeSwitcher />
      </View>
      <Text className="w-full py-3 text-center text-muted">{`${appName} v${appVersion}`}</Text>
    </ShellUiPage>
  )
}
