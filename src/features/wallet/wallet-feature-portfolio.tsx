import Ionicons from '@expo/vector-icons/Ionicons'
import { Account } from '@wallet-ui/react-native-kit'
import { Card } from 'heroui-native/card'
import { Pressable, Text, View } from 'react-native'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { useSolanaPrice, useTokenImages, useTokenPrices } from '@/features/markets/data-access/use-coingecko'
import { formatChange, formatTokenAmount, formatUsd } from '@/features/markets/util/format'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { useGetBalance } from '@/features/wallet/data-access/use-get-balance'
import { useGetTokenAccounts } from '@/features/wallet/data-access/use-get-token-accounts'
import { WalletUiTokenIcon } from '@/features/wallet/ui/wallet-ui-token-icon'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'
import { LAMPORTS_PER_SOL } from '@/features/wallet/wallet-feature-balance'
import { WalletUiStatusAlert } from '@/features/wallet/ui/wallet-ui-status-alert'

const WRAPPED_SOL_MINT = 'So11111111111111111111111111111111111111112'

export function WalletFeaturePortfolio({ account }: { account: Account }) {
  const { cluster } = useAppCluster()
  const { tintColor } = useTheme()
  const balance = useGetBalance(account.address)
  const tokenAccounts = useGetTokenAccounts(account.address)
  const solPrice = useSolanaPrice()
  const mints = (tokenAccounts.data ?? []).map((holding) => holding.mint)
  const tokenPrices = useTokenPrices(mints)
  const tokenImages = useTokenImages([...mints, WRAPPED_SOL_MINT])

  const solAmount = balance.data ? Number(balance.data.value) / Number(LAMPORTS_PER_SOL) : undefined
  const solValue = solAmount !== undefined && solPrice.data ? solAmount * solPrice.data.usd : undefined

  const rows = (tokenAccounts.data ?? []).map((holding) => {
    const price = tokenPrices.data?.[holding.mint]
    return {
      amount: holding.amount,
      change: price?.usd24hChange,
      mint: holding.mint,
      value: price ? holding.amount * price.usd : undefined,
    }
  })
  const tokenValue = rows.reduce((sum, row) => sum + (row.value ?? 0), 0)
  const totalValue = solValue !== undefined ? solValue + tokenValue : undefined
  const isMainnet = cluster.id === 'solana:mainnet'
  const isFetching = balance.isFetching || tokenAccounts.isFetching || solPrice.isFetching || tokenPrices.isFetching
  const priceError = solPrice.error ?? tokenPrices.error

  function handleRefresh() {
    void balance.refetch()
    void tokenAccounts.refetch()
    void solPrice.refetch()
    void tokenPrices.refetch()
  }

  return (
    <Card className="w-full gap-3 p-4">
      <Card.Body className="gap-3">
        <View className="flex-row items-center gap-2">
          <Ionicons color={tintColor} name="pie-chart-outline" size={22} />
          <Card.Title className="flex-1 text-xl font-bold">Portfolio value</Card.Title>
          <Pressable accessibilityLabel="Refresh portfolio" disabled={isFetching} onPress={handleRefresh}>
            <Ionicons color={tintColor} name={isFetching ? 'sync-outline' : 'refresh-outline'} size={20} />
          </Pressable>
        </View>
        <Text className="text-right text-2xl font-bold text-neutral-900 dark:text-white">
          {totalValue !== undefined ? formatUsd(totalValue) : priceError ? 'Prices unavailable' : 'Loading...'}
        </Text>
        {solAmount !== undefined ? (
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-3">
              <WalletUiTokenIcon imageUrl={tokenImages.data?.[WRAPPED_SOL_MINT]} label="SOL" />
              <Text className="text-base text-neutral-900 dark:text-white">SOL</Text>
            </View>
            <View className="items-end">
              <Text className="text-base text-neutral-900 dark:text-white">
                {solValue !== undefined ? formatUsd(solValue) : '...'}
              </Text>
              <Text className="text-sm text-neutral-500 dark:text-neutral-400">
                {`${solAmount.toLocaleString('en-US', { maximumFractionDigits: 4 })} SOL`}
                {solPrice.data ? ` at ${formatUsd(solPrice.data.usd)} ${formatChange(solPrice.data.usd24hChange)}` : ''}
              </Text>
            </View>
          </View>
        ) : null}
        {rows.map((row) => (
          <View className="flex-row items-center justify-between" key={row.mint}>
            <View className="flex-row items-center gap-3">
              <WalletUiTokenIcon imageUrl={tokenImages.data?.[row.mint]} label={row.mint} />
              <Text className="text-base text-neutral-900 dark:text-white">{ellipsify(row.mint)}</Text>
            </View>
            <View className="items-end">
              <Text className="text-base text-neutral-900 dark:text-white">
                {row.value !== undefined ? formatUsd(row.value) : 'No price'}
              </Text>
              <Text className="text-sm text-neutral-500 dark:text-neutral-400">
                {formatTokenAmount(row.amount)}
                {row.change !== undefined ? ` ${formatChange(row.change)}` : ''}
              </Text>
            </View>
          </View>
        ))}
        {tokenAccounts.data && tokenAccounts.data.length === 0 ? (
          <Text className="text-sm text-neutral-500 dark:text-neutral-400">No token accounts found for this wallet.</Text>
        ) : null}
        {priceError ? (
          <WalletUiStatusAlert description={formatError(priceError)} status="danger" title="Price error" />
        ) : null}
        <Text className="text-xs text-neutral-500 dark:text-neutral-400">
          Prices by CoinGecko{isMainnet ? '' : ' (mainnet market data, shown on every cluster)'}.
        </Text>
      </Card.Body>
    </Card>
  )
}
