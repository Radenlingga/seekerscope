import Ionicons from '@expo/vector-icons/Ionicons'
import type { Address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'

import {
  fetchTokenInfo,
  type TokenInfo,
  type TokenizedStock,
  type TrendingPool,
} from '@/features/markets/data-access/coingecko-client'
import {
  useCoingeckoBaseUrl,
  useSolanaPrice,
  useTokenImages,
  useTokenInfo,
  useTokenPrices,
  useTokenizedCommodities,
  useTokenizedStocks,
  useTrendingPools,
} from '@/features/markets/data-access/use-coingecko'
import { formatChange, formatCompactUsd, formatTokenAmount, formatUsd } from '@/features/markets/util/format'
import { useLanguage, type TranslationKey } from '@/features/shell/data-access/i18n'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { useGetBalance } from '@/features/wallet/data-access/use-get-balance'
import { useGetTokenAccounts } from '@/features/wallet/data-access/use-get-token-accounts'
import { WalletUiTokenIcon } from '@/features/wallet/ui/wallet-ui-token-icon'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'
import { LAMPORTS_PER_SOL } from '@/features/wallet/wallet-feature-balance'
import { WalletUiStatusAlert } from '@/features/wallet/ui/wallet-ui-status-alert'

function liquidityVerdict(info: TokenInfo): { label: string; detail: string } {
  const reserve = info.totalReserveUsd
  if (reserve !== undefined) {
    if (reserve >= 100_000) {
      return { detail: 'Deep pool reserves. Normal trade sizes should execute close to the quoted price.', label: 'Deep liquidity' }
    }
    if (reserve >= 10_000) {
      return { detail: 'Moderate pool reserves. Larger trades can move the price, so size positions carefully.', label: 'Moderate liquidity' }
    }
    if (reserve >= 1_000) {
      return { detail: 'Thin pool reserves. Expect slippage even on small trades.', label: 'Thin liquidity' }
    }
    return {
      detail: 'Almost no pool reserves. Most buy or sell orders will fail or execute at extreme prices.',
      label: 'Almost no liquidity',
    }
  }
  // Keyless fallback data has no pool reserves, so judge by market size and
  // trading activity instead, and say so in the verdict.
  const marketCap = info.marketCapUsd ?? 0
  const volume = info.volume24hUsd ?? 0
  const basis = 'CoinGecko pool reserves need the Analyst proxy for this token, so this verdict is based on market cap and 24h trading volume instead.'
  if (marketCap >= 10_000_000 && volume >= 100_000) {
    return { detail: `Large, actively traded market. ${basis}`, label: 'Deep liquidity' }
  }
  if (marketCap >= 1_000_000 && volume >= 10_000) {
    return { detail: `Mid-sized market with steady trading. ${basis}`, label: 'Moderate liquidity' }
  }
  if (marketCap >= 100_000) {
    return { detail: `Small market. Expect slippage and wide spreads. ${basis}`, label: 'Thin liquidity' }
  }
  return { detail: `Tiny or inactive market. Most orders will struggle to execute fairly. ${basis}`, label: 'Almost no liquidity' }
}

function TokenCheckResult({ address }: { address: string }) {
  const info = useTokenInfo(address)
  if (info.isPending) {
    return <Text className="text-sm text-neutral-500 dark:text-neutral-400">Checking token with CoinGecko...</Text>
  }
  if (info.isError || !info.data) {
    return (
      <WalletUiStatusAlert
        description={info.error ? formatError(info.error) : 'No data returned.'}
        status="danger"
        title="CoinGecko has no data for this address"
      />
    )
  }
  const verdict = liquidityVerdict(info.data)
  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-3">
        <WalletUiTokenIcon imageUrl={info.data.imageUrl} label={info.data.symbol} />
        <Text className="text-lg font-bold text-neutral-900 dark:text-white">
          {info.data.name} ({info.data.symbol})
        </Text>
      </View>
      <View className="flex-row items-center justify-between">
        <Text className="text-sm text-neutral-500 dark:text-neutral-400">Price</Text>
        <Text className="text-base text-neutral-900 dark:text-white">{formatUsd(info.data.priceUsd, 6)}</Text>
      </View>
      <View className="flex-row items-center justify-between">
        <Text className="text-sm text-neutral-500 dark:text-neutral-400">Pool reserves (all pools)</Text>
        <Text className="text-base text-neutral-900 dark:text-white">
          {info.data.totalReserveUsd !== undefined ? formatCompactUsd(info.data.totalReserveUsd) : 'Via proxy only'}
        </Text>
      </View>
      {info.data.volume24hUsd !== undefined ? (
        <View className="flex-row items-center justify-between">
          <Text className="text-sm text-neutral-500 dark:text-neutral-400">24h trading volume</Text>
          <Text className="text-base text-neutral-900 dark:text-white">{formatCompactUsd(info.data.volume24hUsd)}</Text>
        </View>
      ) : null}
      <View className="flex-row items-center justify-between">
        <Text className="text-sm text-neutral-500 dark:text-neutral-400">Fully diluted value</Text>
        <Text className="text-base text-neutral-900 dark:text-white">
          {info.data.fdvUsd !== undefined ? formatCompactUsd(info.data.fdvUsd) : 'Unknown'}
        </Text>
      </View>
      <WalletUiStatusAlert description={verdict.detail} status="success" title={verdict.label} />
    </View>
  )
}

type MarketTab = 'asset' | 'crypto' | 'saham' | 'komoditas'
type MarketFilter = 'populer' | 'gainer' | 'loser' | 'baru' | 'volume'

const TABS: { key: MarketTab; labelKey: TranslationKey }[] = [
  { key: 'asset', labelKey: 'markets.asset' },
  { key: 'crypto', labelKey: 'markets.crypto' },
  { key: 'saham', labelKey: 'markets.stocks' },
  { key: 'komoditas', labelKey: 'markets.commodities' },
]

const FILTERS: { key: MarketFilter; labelKey: TranslationKey }[] = [
  { key: 'populer', labelKey: 'markets.popular' },
  { key: 'gainer', labelKey: 'markets.gainer' },
  { key: 'loser', labelKey: 'markets.loser' },
  { key: 'baru', labelKey: 'markets.new' },
  { key: 'volume', labelKey: 'markets.volume' },
]

function ChangePill({ change }: { change?: number }) {
  if (change === undefined) {
    return <Text className="text-sm text-neutral-500 dark:text-neutral-400">-</Text>
  }
  const positive = change >= 0
  return (
    <View
      className="min-w-16 items-center rounded-full px-2 py-1"
      style={{ backgroundColor: positive ? '#14F195' : '#FF7A8A' }}
    >
      <Text className="text-sm font-bold" style={{ color: positive ? '#052E16' : '#3D0A12' }}>
        {formatChange(change)}
      </Text>
    </View>
  )
}

function TableHeader() {
  const { t } = useLanguage()
  return (
    <View className="flex-row items-center justify-between">
      <Text className="text-sm text-neutral-500 dark:text-neutral-400">{t('markets.name')}</Text>
      <View className="flex-row items-center gap-4">
        <Text className="text-sm text-neutral-500 dark:text-neutral-400">{t('markets.price')}</Text>
        <Text className="min-w-16 text-center text-sm text-neutral-500 dark:text-neutral-400">{t('markets.change')}</Text>
      </View>
    </View>
  )
}

function sortByFilter<T extends { change24h?: number; volume24hUsd?: number }>(rows: T[], filter: MarketFilter): T[] {
  const sorted = [...rows]
  if (filter === 'gainer') {
    sorted.sort((a, b) => (b.change24h ?? 0) - (a.change24h ?? 0))
  } else if (filter === 'loser') {
    sorted.sort((a, b) => (a.change24h ?? 0) - (b.change24h ?? 0))
  } else if (filter === 'volume') {
    sorted.sort((a, b) => (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0))
  }
  return sorted
}

const WRAPPED_SOL_MINT = 'So11111111111111111111111111111111111111112'

// The Asset tab: the connected wallet's own holdings combined into one
// total across crypto, tokenized stocks and commodities, with the holdings
// listed under it in the same table style as the market tabs.
function AssetTab() {
  const { account } = useMobileWallet()
  const { t } = useLanguage()
  if (!account) {
    return (
      <View className="w-full gap-2 px-1">
        <Text className="text-xl font-bold text-neutral-900 dark:text-white">{t('markets.yourAssets')}</Text>
        <Text className="leading-relaxed text-neutral-500 dark:text-neutral-400">{t('markets.connectHint')}</Text>
      </View>
    )
  }
  return <AssetHoldings address={account.address} />
}

function AssetHoldings({ address }: { address: Address }) {
  const { t } = useLanguage()
  const baseUrl = useCoingeckoBaseUrl()
  const balance = useGetBalance(address)
  const tokenAccounts = useGetTokenAccounts(address)
  const solPrice = useSolanaPrice()
  const mints = (tokenAccounts.data ?? []).map((holding) => holding.mint)
  const tokenPrices = useTokenPrices(mints)
  const tokenImages = useTokenImages([...mints, WRAPPED_SOL_MINT])
  const stocksList = useTokenizedStocks()
  const commoditiesList = useTokenizedCommodities()
  // Symbols per holding mint, used only to split the Asset total into
  // crypto / stocks / commodities. Unknown mints stay in crypto.
  const symbols = useQuery({
    enabled: mints.length > 0,
    queryFn: async () => {
      const map: Record<string, string> = {}
      for (const mint of mints) {
        try {
          const info = await fetchTokenInfo(baseUrl, mint)
          map[mint] = info.symbol.toUpperCase()
        } catch {
          // No symbol for this mint; it counts as crypto below.
        }
      }
      return map
    },
    queryKey: ['coingecko', 'token-symbols', baseUrl, mints.join(',')],
    staleTime: 3_600_000,
  })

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
  const priceError = solPrice.error ?? tokenPrices.error

  const stockSymbols = new Set((stocksList.data ?? []).map((stock) => stock.symbol.toUpperCase()))
  const commoditySymbols = new Set((commoditiesList.data ?? []).map((item) => item.symbol.toUpperCase()))
  let cryptoValue = solValue ?? 0
  let stocksValue = 0
  let commoditiesValue = 0
  for (const row of rows) {
    const value = row.value ?? 0
    const symbol = symbols.data?.[row.mint]
    if (symbol && commoditySymbols.has(symbol)) {
      commoditiesValue += value
    } else if (symbol && stockSymbols.has(symbol)) {
      stocksValue += value
    } else {
      cryptoValue += value
    }
  }
  const categoryRows: { label: string; value: number }[] = [
    { label: t('markets.crypto'), value: cryptoValue },
    { label: t('markets.stocks'), value: stocksValue },
    { label: t('markets.commodities'), value: commoditiesValue },
  ]

  return (
    <View className="w-full gap-3">
      <View className="w-full gap-1 rounded-3xl bg-neutral-100 p-4 dark:bg-[#121218]">
        <Text className="text-sm text-neutral-500 dark:text-neutral-400">{t('markets.totalAsset')}</Text>
        <Text className="text-3xl font-bold text-neutral-900 dark:text-white">
          {totalValue !== undefined ? formatUsd(totalValue) : priceError ? t('wallet.pricesUnavailable') : 'Loading...'}
        </Text>
        <View className="mt-2 gap-1.5">
          {categoryRows.map((row) => (
            <View className="flex-row items-center justify-between" key={row.label}>
              <Text className="text-sm text-neutral-500 dark:text-neutral-400">{row.label}</Text>
              <Text className="text-sm font-semibold text-neutral-900 dark:text-white">
                {totalValue !== undefined ? formatUsd(row.value) : '...'}
              </Text>
            </View>
          ))}
        </View>
      </View>
      <View className="w-full gap-3 px-1">
        <TableHeader />
        {solAmount !== undefined ? (
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-3">
              <WalletUiTokenIcon imageUrl={tokenImages.data?.[WRAPPED_SOL_MINT]} label="SOL" />
              <View>
                <Text className="text-base font-bold text-neutral-900 dark:text-white">SOL</Text>
                <Text className="text-sm text-neutral-500 dark:text-neutral-400">
                  {solAmount.toLocaleString('en-US', { maximumFractionDigits: 4 })} SOL
                </Text>
              </View>
            </View>
            <View className="flex-row items-center gap-4">
              <View className="items-end">
                <Text className="text-base text-neutral-900 dark:text-white">
                  {solValue !== undefined ? formatUsd(solValue) : '...'}
                </Text>
                <Text className="text-sm text-neutral-500 dark:text-neutral-400">
                  {solPrice.data ? formatUsd(solPrice.data.usd) : ''}
                </Text>
              </View>
              <ChangePill change={solPrice.data?.usd24hChange} />
            </View>
          </View>
        ) : null}
        {rows.map((row) => (
          <View className="flex-row items-center justify-between" key={row.mint}>
            <View className="flex-row items-center gap-3">
              <WalletUiTokenIcon imageUrl={tokenImages.data?.[row.mint]} label={row.mint} />
              <View>
                <Text className="text-base font-bold text-neutral-900 dark:text-white">{ellipsify(row.mint)}</Text>
                <Text className="text-sm text-neutral-500 dark:text-neutral-400">{formatTokenAmount(row.amount)}</Text>
              </View>
            </View>
            <View className="flex-row items-center gap-4">
              <Text className="text-base text-neutral-900 dark:text-white">
                {row.value !== undefined ? formatUsd(row.value) : 'No price'}
              </Text>
              <ChangePill change={row.change} />
            </View>
          </View>
        ))}
        {tokenAccounts.data && tokenAccounts.data.length === 0 && solAmount === 0 ? (
          <Text className="text-sm text-neutral-500 dark:text-neutral-400">No assets found for this wallet yet.</Text>
        ) : null}
        {priceError ? (
          <WalletUiStatusAlert description={formatError(priceError)} status="danger" title="Price error" />
        ) : null}
      </View>
    </View>
  )
}

function StockTable({ rows, emptyText }: { emptyText: string; rows: TokenizedStock[] }) {
  if (rows.length === 0) {
    return <Text className="text-sm text-neutral-500 dark:text-neutral-400">{emptyText}</Text>
  }
  return (
    <>
      <TableHeader />
      {rows.map((stock) => (
        <View className="flex-row items-center justify-between" key={stock.id}>
          <View className="flex-row items-center gap-3">
            <WalletUiTokenIcon imageUrl={stock.imageUrl} label={stock.symbol} />
            <View>
              <Text className="text-base font-bold text-neutral-900 dark:text-white">{stock.symbol}</Text>
              <Text className="text-sm text-neutral-500 dark:text-neutral-400">{stock.name}</Text>
            </View>
          </View>
          <View className="flex-row items-center gap-4">
            <View className="items-end">
              <Text className="text-base text-neutral-900 dark:text-white">{formatUsd(stock.priceUsd)}</Text>
              <Text className="text-sm text-neutral-500 dark:text-neutral-400">
                {stock.marketCapUsd !== undefined ? formatCompactUsd(stock.marketCapUsd) : ''}
              </Text>
            </View>
            <ChangePill change={stock.change24h} />
          </View>
        </View>
      ))}
    </>
  )
}

export function MarketsFeatureEntry() {
  const { tintColor } = useTheme()
  const { t } = useLanguage()
  const router = useRouter()
  const [activeTab, setActiveTab] = useState<MarketTab>('asset')
  const [filter, setFilter] = useState<MarketFilter>('populer')
  const trending = useTrendingPools()
  const tokenizedStocks = useTokenizedStocks()
  const tokenizedCommodities = useTokenizedCommodities()
  const poolImages = useTokenImages(
    (trending.data ?? []).map((pool) => pool.baseMint).filter((mint): mint is string => Boolean(mint)),
  )
  const [draft, setDraft] = useState('')
  const [checkedAddress, setCheckedAddress] = useState<string | undefined>(undefined)

  const pools: TrendingPool[] = sortByFilter(trending.data ?? [], filter)
  const stocks = sortByFilter(tokenizedStocks.data ?? [], filter)
  const commodities = sortByFilter(tokenizedCommodities.data ?? [], filter)

  return (
    <ShellUiPage>
      <View className="w-full flex-row items-end gap-5 px-1">
        {TABS.map((tab) => {
          const active = tab.key === activeTab
          return (
            <Pressable accessibilityRole="tab" key={tab.key} onPress={() => setActiveTab(tab.key)}>
              <Text
                className={
                  active ? 'text-xl font-bold text-neutral-900 dark:text-white' : 'text-xl text-neutral-500 dark:text-neutral-400'
                }
              >
                {t(tab.labelKey)}
              </Text>
              <View
                className="mt-1 h-[3px] w-7 self-center rounded-full"
                style={{ backgroundColor: active ? tintColor : 'transparent' }}
              />
            </Pressable>
          )
        })}
      </View>

      {activeTab !== 'asset' ? (
        <View className="w-full flex-row flex-wrap gap-2 px-1">
          {FILTERS.map((item) => {
            const active = item.key === filter
            return (
              <Pressable
                accessibilityRole="button"
                className={
                  active
                    ? 'rounded-lg bg-neutral-800 px-3 py-1.5 dark:bg-neutral-200'
                    : 'rounded-lg px-3 py-1.5'
                }
                key={item.key}
                onPress={() => setFilter(item.key)}
              >
                <Text
                  className={
                    active
                      ? 'text-sm font-bold text-white dark:text-neutral-900'
                      : 'text-sm text-neutral-500 dark:text-neutral-400'
                  }
                >
                  {t(item.labelKey)}
                </Text>
              </Pressable>
            )
          })}
        </View>
      ) : null}

      {activeTab === 'asset' ? <AssetTab /> : null}

      {activeTab === 'crypto' ? (
        <>
          <View className="w-full gap-3 px-1">
              <View className="flex-row items-center gap-2">
                <Ionicons color={tintColor} name="shield-checkmark-outline" size={22} />
                <Text className="flex-1 text-xl font-bold text-neutral-900 dark:text-white">{t('markets.checkTitle')}</Text>
              </View>
              <Text className="leading-relaxed text-neutral-500 dark:text-neutral-400">{t('markets.checkDesc')}</Text>
              <TextInput
                autoCapitalize="none"
                autoCorrect={false}
                className="rounded-xl border border-neutral-300 px-3 py-3 text-base text-neutral-900 dark:border-neutral-700 dark:text-white"
                onChangeText={setDraft}
                placeholder="Token address, e.g. So11111111111111111111111111111111111111112"
                placeholderTextColor="#9CA3AF"
                value={draft}
              />
              <Button
                isDisabled={draft.trim().length === 0}
                onPress={() => setCheckedAddress(draft.trim())}
                variant="primary"
              >
                <Button.Label>{t('markets.checkButton')}</Button.Label>
              </Button>
              {checkedAddress ? <TokenCheckResult address={checkedAddress} /> : null}
            </View>

          <View className="w-full gap-3 px-1">
              <View className="flex-row items-center gap-2">
                <Ionicons color={tintColor} name="flame-outline" size={22} />
                <Text className="flex-1 text-xl font-bold text-neutral-900 dark:text-white">{t('markets.trendingTitle')}</Text>
              </View>
              {trending.isPending ? (
                <Text className="text-sm text-neutral-500 dark:text-neutral-400">{t('markets.loadingPools')}</Text>
              ) : trending.isError ? (
                <WalletUiStatusAlert description={formatError(trending.error)} status="danger" title="Could not load pools" />
              ) : (
                <>
                  <TableHeader />
                  {pools.slice(0, 10).map((pool) => (
                    <Pressable
                      accessibilityRole="button"
                      className="flex-row items-center justify-between"
                      key={pool.id}
                      onPress={() =>
                        pool.baseMint
                          ? router.push({ params: { mint: pool.baseMint, symbol: pool.baseSymbol ?? 'TOKEN' }, pathname: '/swap' })
                          : undefined
                      }
                    >
                      <View className="flex-row items-center gap-3">
                        <WalletUiTokenIcon
                          imageUrl={pool.baseMint ? poolImages.data?.[pool.baseMint] : undefined}
                          label={pool.baseSymbol ?? pool.name}
                        />
                        <View>
                          <Text className="text-base font-bold text-neutral-900 dark:text-white">
                            {pool.baseSymbol ?? pool.name}
                          </Text>
                          <Text className="text-sm text-neutral-500 dark:text-neutral-400">
                            {t('markets.liquidity')} {formatCompactUsd(pool.reserveUsd)} · Vol {formatCompactUsd(pool.volume24hUsd)}
                          </Text>
                        </View>
                      </View>
                      <View className="flex-row items-center gap-4">
                        <Text className="text-base text-neutral-900 dark:text-white">{formatUsd(pool.priceUsd, 6)}</Text>
                        <ChangePill change={pool.change24h} />
                      </View>
                    </Pressable>
                  ))}
                </>
              )}
            </View>
        </>
      ) : null}

      {activeTab === 'saham' ? (
        <View className="w-full gap-3 px-1">
            <View className="flex-row items-center gap-2">
              <Ionicons color={tintColor} name="briefcase-outline" size={22} />
              <Text className="flex-1 text-xl font-bold text-neutral-900 dark:text-white">{t('markets.stocksTitle')}</Text>
            </View>
            <Text className="leading-relaxed text-neutral-500 dark:text-neutral-400">{t('markets.stocksDesc')}</Text>
            {tokenizedStocks.isPending ? (
              <Text className="text-sm text-neutral-500 dark:text-neutral-400">{t('markets.loadingStocks')}</Text>
            ) : tokenizedStocks.isError ? (
              <WalletUiStatusAlert
                description={formatError(tokenizedStocks.error)}
                status="danger"
                title="Could not load tokenized stocks"
              />
            ) : (
              <StockTable emptyText={t('markets.noStocks')} rows={stocks} />
            )}
          </View>
      ) : null}

      {activeTab === 'komoditas' ? (
        <View className="w-full gap-3 px-1">
            <View className="flex-row items-center gap-2">
              <Ionicons color={tintColor} name="diamond-outline" size={22} />
              <Text className="flex-1 text-xl font-bold text-neutral-900 dark:text-white">{t('markets.commoditiesTitle')}</Text>
            </View>
            <Text className="leading-relaxed text-neutral-500 dark:text-neutral-400">{t('markets.commoditiesDesc')}</Text>
            {tokenizedCommodities.isPending ? (
              <Text className="text-sm text-neutral-500 dark:text-neutral-400">{t('markets.loadingCommodities')}</Text>
            ) : tokenizedCommodities.isError ? (
              <WalletUiStatusAlert
                description={formatError(tokenizedCommodities.error)}
                status="danger"
                title="Could not load tokenized commodities"
              />
            ) : (
              <StockTable emptyText={t('markets.noCommodities')} rows={commodities} />
            )}
          </View>
      ) : null}

      <Text className="w-full text-center text-xs text-neutral-500 dark:text-neutral-400">{t('markets.dataBy')}</Text>
    </ShellUiPage>
  )
}
