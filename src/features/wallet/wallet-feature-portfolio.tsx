import Ionicons from '@expo/vector-icons/Ionicons'
import { Account } from '@wallet-ui/react-native-kit'
import { Pressable, Text, View } from 'react-native'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { useSolanaPrice, useTokenImages, useTokenPrices } from '@/features/markets/data-access/use-coingecko'
import { formatChange, formatTokenAmount, formatUsd } from '@/features/markets/util/format'
import { useLanguage } from '@/features/shell/data-access/i18n'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { useGetBalance } from '@/features/wallet/data-access/use-get-balance'
import { useGetTokenAccounts } from '@/features/wallet/data-access/use-get-token-accounts'
import { WalletUiTokenIcon } from '@/features/wallet/ui/wallet-ui-token-icon'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'
import { LAMPORTS_PER_SOL } from '@/features/wallet/wallet-feature-balance'
import { WalletUiStatusAlert } from '@/features/wallet/ui/wallet-ui-status-alert'

const WRAPPED_SOL_MINT = 'So11111111111111111111111111111111111111112'

function usePortfolioData(account: Account) {
  const { cluster } = useAppCluster()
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
  const isFetching = balance.isFetching || tokenAccounts.isFetching || solPrice.isFetching || tokenPrices.isFetching
  const priceError = solPrice.error ?? tokenPrices.error

  function handleRefresh() {
    void balance.refetch()
    void tokenAccounts.refetch()
    void solPrice.refetch()
    void tokenPrices.refetch()
  }

  return {
    handleRefresh,
    isFetching,
    isMainnet: cluster.id === 'solana:mainnet',
    priceError,
    rows,
    solAmount,
    solPrice: solPrice.data,
    solValue,
    tokenAccounts: tokenAccounts.data,
    tokenImages: tokenImages.data,
    totalValue,
  }
}

// Big total block at the top of the Wallet tab, in the demo layout: small
// label, large combined value, then the address chip and cluster line.
export function WalletPortfolioTotal({ account }: { account: Account }) {
  const { tintColor } = useTheme()
  const { t } = useLanguage()
  const data = usePortfolioData(account)

  return (
    <View className="w-full gap-2 px-1">
      <View className="flex-row items-center justify-between">
        <Text className="text-sm text-neutral-500 dark:text-neutral-400">{t('wallet.totalBalance')}</Text>
        <Pressable accessibilityLabel="Refresh portfolio" disabled={data.isFetching} onPress={data.handleRefresh}>
          <Ionicons color={tintColor} name={data.isFetching ? 'sync-outline' : 'refresh-outline'} size={18} />
        </Pressable>
      </View>
      <Text className="text-4xl font-bold text-neutral-900 dark:text-white">
        {data.totalValue !== undefined ? formatUsd(data.totalValue) : data.priceError ? t('wallet.pricesUnavailable') : 'Loading...'}
      </Text>
      <View className="mt-1 flex-row items-center gap-2">
        <View className="rounded-lg bg-neutral-200 px-2.5 py-1.5 dark:bg-[#1A1A22]">
          <Text className="text-xs text-neutral-700 dark:text-neutral-300">{ellipsify(account.address, 6)}</Text>
        </View>
        <Text className="text-xs text-neutral-500 dark:text-neutral-400">
          {data.isMainnet ? t('wallet.pricesBy') : `${t('wallet.pricesBy')} · Mainnet`}
        </Text>
      </View>
      {data.priceError ? (
        <WalletUiStatusAlert description={formatError(data.priceError)} status="danger" title="Price error" />
      ) : null}
    </View>
  )
}

// Token rows under the total, demo style: icon, name and amount on the
// left, value and colored 24h change on the right.
export function WalletPortfolioTokens({ account }: { account: Account }) {
  const { t } = useLanguage()
  const data = usePortfolioData(account)
  const count = (data.solAmount !== undefined ? 1 : 0) + data.rows.length

  return (
    <View className="w-full gap-3 px-1">
      <Text className="text-lg font-bold text-neutral-900 dark:text-white">{t('wallet.tokens')}{count > 0 ? ` (${count})` : ''}</Text>
      {data.solAmount !== undefined ? (
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-3">
            <WalletUiTokenIcon imageUrl={data.tokenImages?.[WRAPPED_SOL_MINT]} label="SOL" />
            <View>
              <Text className="text-base font-bold text-neutral-900 dark:text-white">Solana</Text>
              <Text className="text-sm text-neutral-500 dark:text-neutral-400">
                {data.solAmount.toLocaleString('en-US', { maximumFractionDigits: 4 })} SOL
              </Text>
            </View>
          </View>
          <View className="items-end">
            <Text className="text-base text-neutral-900 dark:text-white">
              {data.solValue !== undefined ? formatUsd(data.solValue) : '...'}
            </Text>
            {data.solPrice ? (
              <Text
                className="text-sm"
                style={{ color: (data.solPrice.usd24hChange ?? 0) >= 0 ? '#14F195' : '#F6465D' }}
              >
                {formatChange(data.solPrice.usd24hChange)}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}
      {data.rows.map((row) => (
        <View className="flex-row items-center justify-between" key={row.mint}>
          <View className="flex-row items-center gap-3">
            <WalletUiTokenIcon imageUrl={data.tokenImages?.[row.mint]} label={row.mint} />
            <View>
              <Text className="text-base font-bold text-neutral-900 dark:text-white">{ellipsify(row.mint)}</Text>
              <Text className="text-sm text-neutral-500 dark:text-neutral-400">{formatTokenAmount(row.amount)}</Text>
            </View>
          </View>
          <View className="items-end">
            <Text className="text-base text-neutral-900 dark:text-white">
              {row.value !== undefined ? formatUsd(row.value) : t('wallet.noPrice')}
            </Text>
            {row.change !== undefined ? (
              <Text className="text-sm" style={{ color: row.change >= 0 ? '#14F195' : '#F6465D' }}>
                {formatChange(row.change)}
              </Text>
            ) : null}
          </View>
        </View>
      ))}
      {data.tokenAccounts && data.tokenAccounts.length === 0 ? (
        <Text className="text-sm text-neutral-500 dark:text-neutral-400">{t('wallet.noTokens')}</Text>
      ) : null}
      <Text className="text-xs text-neutral-500 dark:text-neutral-400">
        {t('wallet.pricesBy')}{data.isMainnet ? '.' : ' (mainnet market data, shown on every cluster).'}
      </Text>
    </View>
  )
}

// Kept for compatibility: the combined portfolio block.
export function WalletFeaturePortfolio({ account }: { account: Account }) {
  return (
    <View className="gap-5">
      <WalletPortfolioTotal account={account} />
      <WalletPortfolioTokens account={account} />
    </View>
  )
}
