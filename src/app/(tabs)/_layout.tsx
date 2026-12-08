import Ionicons from '@expo/vector-icons/Ionicons'
import { Tabs } from 'expo-router/js-tabs'
import { Text, View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'

import { useLanguage } from '@/features/shell/data-access/i18n'
import { useTheme } from '@/features/shell/data-access/use-theme'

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
// settings and tools routes are NOT tabs (finding N67): they are screens
// of the root stack in src/app/_layout.tsx, pushed over the tabs, after
// two on-device reports (the 1.3.7 header gear, then the N31 entry row on
// the 1.3.9 build) that tapping the settings door changed nothing while
// the routes lived as hidden tabs (href: null) in this navigator.
export default function TabsLayout() {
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
    </Tabs>
  )
}
