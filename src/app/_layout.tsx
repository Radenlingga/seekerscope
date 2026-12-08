// FIRST import on purpose (v1.3.7, finding N20): this side-effect
// module installs the cleartext guard before any other module in the
// graph is evaluated — some library transports snapshot the global
// fetch / WebSocket at evaluation time, so the wrappers must already
// be in place by then. Do not move this below the other imports.
import '@/features/core/util/install-cleartext-guard'

import '../global.css'

import { useStore } from '@nanostores/react'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { Stack } from 'expo-router/stack'

import { AppProviders } from '@/features/core/data-access/app-providers'
import { $introDone } from '@/features/shell/data-access/intro-store'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiIntro } from '@/features/shell/ui/shell-ui-intro'
import { WalletFeatureConnectGate } from '@/features/wallet/wallet-feature-connect-gate'

// The app-wide cleartext guard (finding N1) is installed by the
// side-effect import at the very top of this file — see
// features/core/util/install-cleartext-guard.ts for why it must be
// the first module evaluated (finding N20).

// The root stack opens on the tab group; the settings and tools
// routes sit beside it as stack screens (finding N67).
export const unstable_settings = {
  initialRouteName: '(tabs)',
}

export default function Layout() {
  return (
    <AppProviders>
      <AppGate />
      <ShellUiIntro />
    </AppProviders>
  )
}

// Entry gate (v1.3.6): while the intro animation runs, the app renders
// underneath it so it is ready the moment it fades. Once the intro
// is done, the app stays locked until a wallet is connected through
// MWA — before that, the connect screen with the wallet list is the
// only thing on screen. Disconnecting returns to the gate.
function AppGate() {
  const { account } = useMobileWallet()
  const introDone = useStore($introDone)

  if (!introDone || account) {
    return <AppRootStack />
  }
  return <WalletFeatureConnectGate />
}

// Root stack (finding N67): the tab group is the home screen, and the
// settings and tools routes are ordinary stack screens pushed over
// it. They used to be hidden tabs of the tab navigator (href: null),
// and navigating to the settings tab silently did nothing on device
// — reported twice, on the 1.3.7 header gear and again on the N31
// entry row in the 1.3.9 build — while stack pushes (Send, Receive)
// worked. As stack screens their doors are the same push every other
// screen uses: the Settings entry row and the data source card on
// the Wallet screen, and the settings screens' own links. Each
// nested layout draws its own headers, so the root stack shows none.
function AppRootStack() {
  const { backgroundColor } = useTheme()

  return (
    <Stack
      screenOptions={{
        contentStyle: { backgroundColor },
        headerShown: false,
      }}
    >
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="settings" />
      <Stack.Screen name="tools" />
    </Stack>
  )
}
