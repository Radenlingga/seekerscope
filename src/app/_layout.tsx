import '../global.css'

import Ionicons from '@expo/vector-icons/Ionicons'
import { Tabs } from 'expo-router/js-tabs'
import { AppProviders } from '@/features/core/data-access/app-providers'
import { useLanguage } from '@/features/shell/data-access/i18n'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiIntro } from '@/features/shell/ui/shell-ui-intro'

export default function Layout() {
  return (
    <AppProviders>
      <AppTabs />
      <ShellUiIntro />
    </AppProviders>
  )
}

function AppTabs() {
  const { backgroundColor, isDark, mutedColor, tintColor } = useTheme()
  const { t } = useLanguage()

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor },
        tabBarActiveTintColor: tintColor,
        tabBarHideOnKeyboard: true,
        tabBarInactiveTintColor: mutedColor,
        tabBarStyle: {
          backgroundColor,
          borderTopColor: isDark ? '#1F2937' : '#E5E7EB',
        },
      }}
    >
      <Tabs.Screen
        name="(wallet)"
        options={{
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'wallet' : 'wallet-outline'} size={size} />
          ),
          title: t('tab.wallet'),
        }}
      />
      <Tabs.Screen
        name="markets"
        options={{
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'pulse' : 'pulse-outline'} size={size} />
          ),
          title: t('tab.markets'),
        }}
      />
      <Tabs.Screen
        name="swap"
        options={{
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'swap-horizontal' : 'swap-horizontal-outline'} size={size} />
          ),
          title: t('tab.swap'),
        }}
      />
      <Tabs.Screen
        name="tools"
        options={{
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'construct' : 'construct-outline'} size={size} />
          ),
          title: t('tab.tools'),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'settings' : 'settings-outline'} size={size} />
          ),
          title: t('tab.settings'),
        }}
      />
    </Tabs>
  )
}
