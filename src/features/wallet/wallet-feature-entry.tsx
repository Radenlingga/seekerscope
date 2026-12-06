import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { WalletFeatureConnected } from '@/features/wallet/wallet-feature-connected'
import { WalletFeatureDisconnected } from '@/features/wallet/wallet-feature-disconnected'

export function WalletFeatureEntry() {
  const wallet = useMobileWallet()
  const { account, connect } = wallet

  return (
    <ShellUiPage safeTop>
      {account ? (
        <WalletFeatureConnected account={account} wallet={wallet} />
      ) : (
        <WalletFeatureDisconnected connect={connect} />
      )}
    </ShellUiPage>
  )
}
