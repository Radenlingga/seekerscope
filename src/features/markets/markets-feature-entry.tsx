import Ionicons from '@expo/vector-icons/Ionicons'
import type { Address } from '@solana/kit'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'

import type { TokenInfo, TokenizedStock, TrendingPool } from '@/features/markets/data-access/coingecko-client'
import {
  useSolanaPrice,
  useTokenImages,
  useTokenInfo,
  useTokenPrices,
  useTokenizedCommodities,
  useTokenizedStocks,
  useTrendingPools,
} from '@/features/markets/data-access/use-coingecko'
import { formatChange, formatCompactUsd, formatTokenAmount, formatUsd } from '@/features/markets/util/format'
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

const TABS: { key: MarketTab; label: string }[] = [
  { key: 'asset', label: 'Asset' },
  { key: 'crypto', label: 'Crypto' },
  { key: 'saham', label: 'Saham' },
  { key: 'komoditas', label: 'Komoditas' },
]

const FILTERS: { key: MarketFilter; label: string }[] = [
  { key: 'populer', label: 'Populer' },
  { key: 'gainer', label: 'Gainer' },
  { key: 'loser', label: 'Loser' },
  { key: 'baru', label: 'Baru' },
  { key: 'volume', label: 'Volume' },
]

function ChangePill({ change }: { change?: number }) {
  if (change === undefined) {
    return <Text className="text-sm text-neutral-500 dark:text-neutral-400">-</Text>
  }
  const positive = change >= 0
  return (
    <View className="min-w-16 items-center rounded-md px-2 py-1" style={{ backgroundColor: positive ? '#0ECB81' : '#F6465D' }}>
      <Text className="text-sm font-bold text-white">{formatChange(change)}</Text>
    </View>
  )
}

function TableHeader() {
  return (
    <View className="flex-row items-center justify-between">
      <Text className="text-sm text-neutral-500 dark:text-neutral-400">Nama</Text>
      <View className="flex-row items-center gap-4">
        <Text className="text-sm text-neutral-500 dark:text-neutral-400">Harga</Text>
        <Text className="min-w-16 text-center text-sm text-neutral-500 dark:text-neutral-400">Perubahan</Text>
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
  if (!account) {
    return (
      <Card className="w-full gap-3 p-4">
        <Card.Body className="gap-3">
          <Card.Title className="text-xl font-bold">Your assets</Card.Title>
          <Card.Description className="leading-relaxed">
            Connect your wallet on the Wallet tab to see the combined value of everything you hold: crypto, tokenized
            stocks and commodities, in one total.
          </Card.Description>
        </Card.Body>
      </Card>
    )
  }
  return <AssetHoldings address={account.address} />
}

function AssetHoldings({ address }: { address: Address }) {
  const balance = useGetBalance(address)
  const tokenAccounts = useGetTokenAccounts(address)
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
  const priceError = solPrice.error ?? tokenPrices.error

  return (
    <Card className="w-full gap-3 p-4">
      <Card.Body className="gap-3">
        <Text className="text-sm text-neutral-500 dark:text-neutral-400">Total Asset</Text>
        <Text className="text-3xl font-bold text-neutral-900 dark:text-white">
          {totalValue !== undefined ? formatUsd(totalValue) : priceError ? 'Prices unavailable' : 'Loading...'}
        </Text>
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
      </Card.Body>
    </Card>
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
                {tab.label}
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
                  {item.label}
                </Text>
              </Pressable>
            )
          })}
        </View>
      ) : null}

      {activeTab === 'asset' ? <AssetTab /> : null}

      {activeTab === 'crypto' ? (
        <>
          <Card className="w-full gap-3 p-4">
            <Card.Body className="gap-3">
              <View className="flex-row items-center gap-2">
                <Ionicons color={tintColor} name="shield-checkmark-outline" size={22} />
                <Card.Title className="flex-1 text-xl font-bold">Check a token</Card.Title>
              </View>
              <Card.Description className="leading-relaxed">
                Paste any Solana token address to see its CoinGecko market data and a plain-language liquidity verdict
                before you trade.
              </Card.Description>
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
                <Button.Label>Check token</Button.Label>
              </Button>
              {checkedAddress ? <TokenCheckResult address={checkedAddress} /> : null}
            </Card.Body>
          </Card>

          <Card className="w-full gap-3 p-4">
            <Card.Body className="gap-3">
              <View className="flex-row items-center gap-2">
                <Ionicons color={tintColor} name="flame-outline" size={22} />
                <Card.Title className="flex-1 text-xl font-bold">Trending pools on Solana</Card.Title>
              </View>
              {trending.isPending ? (
                <Text className="text-sm text-neutral-500 dark:text-neutral-400">Loading trending pools...</Text>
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
                            Liquidity {formatCompactUsd(pool.reserveUsd)} · Vol {formatCompactUsd(pool.volume24hUsd)}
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
            </Card.Body>
          </Card>
        </>
      ) : null}

      {activeTab === 'saham' ? (
        <Card className="w-full gap-3 p-4">
          <Card.Body className="gap-3">
            <View className="flex-row items-center gap-2">
              <Ionicons color={tintColor} name="briefcase-outline" size={22} />
              <Card.Title className="flex-1 text-xl font-bold">Tokenized stocks and ETFs</Card.Title>
            </View>
            <Card.Description className="leading-relaxed">
              Real-world assets trading as tokens, priced live by CoinGecko. The long tail beyond crypto.
            </Card.Description>
            {tokenizedStocks.isPending ? (
              <Text className="text-sm text-neutral-500 dark:text-neutral-400">Loading tokenized stocks...</Text>
            ) : tokenizedStocks.isError ? (
              <WalletUiStatusAlert
                description={formatError(tokenizedStocks.error)}
                status="danger"
                title="Could not load tokenized stocks"
              />
            ) : (
              <StockTable emptyText="No tokenized stocks returned." rows={stocks} />
            )}
          </Card.Body>
        </Card>
      ) : null}

      {activeTab === 'komoditas' ? (
        <Card className="w-full gap-3 p-4">
          <Card.Body className="gap-3">
            <View className="flex-row items-center gap-2">
              <Ionicons color={tintColor} name="diamond-outline" size={22} />
              <Card.Title className="flex-1 text-xl font-bold">Tokenized commodities</Card.Title>
            </View>
            <Card.Description className="leading-relaxed">
              Gold and silver that trade as tokens, priced live by CoinGecko.
            </Card.Description>
            {tokenizedCommodities.isPending ? (
              <Text className="text-sm text-neutral-500 dark:text-neutral-400">Loading tokenized commodities...</Text>
            ) : tokenizedCommodities.isError ? (
              <WalletUiStatusAlert
                description={formatError(tokenizedCommodities.error)}
                status="danger"
                title="Could not load tokenized commodities"
              />
            ) : (
              <StockTable emptyText="No tokenized commodities returned." rows={commodities} />
            )}
          </Card.Body>
        </Card>
      ) : null}

      <Text className="w-full text-center text-xs text-neutral-500 dark:text-neutral-400">
        Market data by CoinGecko.
      </Text>
    </ShellUiPage>
  )
}
