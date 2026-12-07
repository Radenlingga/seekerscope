// FIRST import on purpose (v1.3.7, finding N20): this side-effect
// module installs the cleartext guard before any other module in the
// graph is evaluated — some library transports snapshot the global
// fetch / WebSocket at evaluation time, so the wrappers must already
// be in place by then. Do not move this below the other imports.
import '@/features/core/util/install-cleartext-guard'

import '../global.css'

import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { Tabs } from 'expo-router/js-tabs'
import { Text, View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'

import { AppProviders } from '@/features/core/data-access/app-providers'
import { useLanguage } from '@/features/shell/data-access/i18n'
import { $introDone } from '@/features/shell/data-access/intro-store'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiIntro } from '@/features/shell/ui/shell-ui-intro'
import { WalletFeatureConnectGate } from '@/features/wallet/wallet-feature-connect-gate'

// The app-wide cleartext guard (finding N1) is installed by the
// side-effect import at the very top of this file — see
// features/core/util/install-cleartext-guard.ts for why it must be
// the first module evaluated (finding N20).

export default function Layout() {
  return (
    <AppProviders>
      <AppGate />
      <ShellUiIntro />
    </AppProviders>
  )
}

// Entry gate (v1.3.6): while the intro animation runs, the tabs render
// underneath it so the app is ready the moment it fades. Once the intro
// is done, the main tabs stay locked until a wallet is connected through
// MWA — before that, the connect screen with the wallet list is the only
// thing on screen. Disconnecting returns to the gate.
function AppGate() {
  const { account } = useMobileWallet()
  const introDone = useStore($introDone)

  if (!introDone || account) {
    return <AppTabs />
  }
  return <WalletFeatureConnectGate />
}

// Demo tab bar label: the word, with a small gradient dot under the active
// tab and no dot on the inactive ones.
function TabLabel({ children, color, focused }: { children: string; color?: string; focused: boolean }) {
  return (
    <View className="items-center gap-[3px]">
      <Text style={{ color, fontSize: 11.5, fontWeight: '700' }}>{children}</Text>
      <View className="h-1 w-1 overflow-hidden rounded-full">
        {focused ? (
          <Svg height="100%" width="100%">
            <Defs>
              <LinearGradient id="tabDotGradient" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor="#12B5C9" />
                <Stop offset="1" stopColor="#34E3C0" />
              </LinearGradient>
            </Defs>
            <Rect fill="url(#tabDotGradient)" height="100%" width="100%" x="0" y="0" />
          </Svg>
        ) : null}
      </View>
    </View>
  )
}

// Three main tabs, exactly like the demo: Wallet, Markets, Swap. The
// settings and tools routes take no tab bar slots but stay reachable:
// settings from the Settings entry row on the Wallet screen, directly
// under the data source card (finding N31), and the tools screens from
// the settings screen.
function AppTabs() {
  const { backgroundColor, isDark } = useTheme()
  const { t } = useLanguage()

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor },
        tabBarActiveTintColor: isDark ? '#F5F5F7' : '#111827',
        tabBarHideOnKeyboard: true,
        tabBarInactiveTintColor: isDark ? '#6D6D77' : '#9CA3AF',
        tabBarStyle: {
          backgroundColor: isDark ? '#0E0E12' : backgroundColor,
          borderTopColor: isDark ? '#1C1C22' : '#E5E7EB',
        },
      }}
    >
      <Tabs.Screen
        name="(wallet)"
        options={{
          tabBarIcon: ({ focused, size }) => (
            <Ionicons color={focused ? '#34E3C0' : isDark ? '#6D6D77' : '#9CA3AF'} name="wallet-outline" size={size} />
          ),
          tabBarLabel: ({ children, color, focused }) => (
            <TabLabel color={color ? String(color) : undefined} focused={focused}>
              {children}
            </TabLabel>
          ),
          title: t('tab.wallet'),
        }}
      />
      <Tabs.Screen
        name="markets"
        options={{
          tabBarIcon: ({ focused, size }) => (
            <Ionicons
              color={focused ? '#34E3C0' : isDark ? '#6D6D77' : '#9CA3AF'}
              name="stats-chart-outline"
              size={size}
            />
          ),
          tabBarLabel: ({ children, color, focused }) => (
            <TabLabel color={color ? String(color) : undefined} focused={focused}>
              {children}
            </TabLabel>
          ),
          title: t('tab.markets'),
        }}
      />
      <Tabs.Screen
        name="swap"
        options={{
          tabBarIcon: ({ focused, size }) => (
            <Ionicons
              color={focused ? '#34E3C0' : isDark ? '#6D6D77' : '#9CA3AF'}
              name="swap-horizontal-outline"
              size={size}
            />
          ),
          tabBarLabel: ({ children, color, focused }) => (
            <TabLabel color={color ? String(color) : undefined} focused={focused}>
              {children}
            </TabLabel>
          ),
          title: t('tab.swap'),
        }}
      />
      <Tabs.Screen name="tools" options={{ href: null }} />
      <Tabs.Screen name="settings" options={{ href: null }} />
    </Tabs>
  )
}
