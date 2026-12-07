import Ionicons from '@expo/vector-icons/Ionicons'
import type { Address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { TOKEN_CATALOG, catalogByCoinId, catalogByMint, type CatalogToken } from '@/features/catalog/token-catalog'
import {
  fetchTokenInfo,
  type TokenInfo,
  type TokenizedStock,
  type TrendingPool,
} from '@/features/markets/data-access/coingecko-client'
import {
  useCatalogMarkets,
  useCoingeckoBaseUrl,
  useSolanaPrice,
  useTokenImages,
  useTokenInfo,
  useTokenInfoById,
  useTokenPrices,
  useTokenizedCommodities,
  useTokenizedStocks,
  useTrendingPools,
} from '@/features/markets/data-access/use-coingecko'
import { useMintChecks } from '@/features/markets/data-access/use-mint-checks'
import { MarketsUiPriceChart } from '@/features/markets/ui/markets-ui-price-chart'
import { MarketsUiSparkline } from '@/features/markets/ui/markets-ui-sparkline'
import { formatChange, formatCompactUsd, formatTokenAmount, formatUsd } from '@/features/markets/util/format'
import { listLoadState } from '@/features/markets/util/list-load-state'
import {
  authorityCheckStatus,
  liquidityCheckStatus,
  topHolderCheckStatus,
  type TokenCheckStatus,
} from '@/features/markets/util/token-check-status'
import { useLanguage, type TranslationKey } from '@/features/shell/data-access/i18n'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { useGetBalance } from '@/features/wallet/data-access/use-get-balance'
import { useGetTokenAccounts } from '@/features/wallet/data-access/use-get-token-accounts'
import { CARD_CLASS, CHANGE_GREEN, CHANGE_RED } from '@/features/wallet/wallet-feature-portfolio'
import { WalletUiTokenIcon } from '@/features/wallet/ui/wallet-ui-token-icon'
import { WalletConnectCard } from '@/features/wallet/wallet-feature-disconnected'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'
import { visiblePriceError } from '@/features/wallet/util/price-error'
import { LAMPORTS_PER_SOL } from '@/features/wallet/wallet-feature-balance'
import { WalletUiStatusAlert } from '@/features/wallet/ui/wallet-ui-status-alert'

const WRAPPED_SOL_MINT = 'So11111111111111111111111111111111111111112'
const FAINT = 'text-neutral-400 dark:text-[#6D6D77]'
const MUTED = 'text-neutral-500 dark:text-[#A1A1AB]'

// Plain number without a currency sign, the way the demo prints unit
// prices ("214.36", "0.00002184").
function formatPlain(value: number): string {
  const digits = value !== 0 && Math.abs(value) < 0.01 ? 8 : 2
  return value.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 2 })
}

function liquidityVerdict(info: TokenInfo): { label: string; detail: string; status: TokenCheckStatus } {
  const reserve = info.totalReserveUsd
  if (reserve !== undefined) {
    if (reserve >= 100_000) {
      return {
        detail: 'Deep pool reserves. Normal trade sizes should execute close to the quoted price.',
        label: 'Deep liquidity',
        status: liquidityCheckStatus('deep'),
      }
    }
    if (reserve >= 10_000) {
      return {
        detail: 'Moderate pool reserves. Larger trades can move the price, so size positions carefully.',
        label: 'Moderate liquidity',
        status: liquidityCheckStatus('moderate'),
      }
    }
    if (reserve >= 1_000) {
      return {
        detail: 'Thin pool reserves. Expect slippage even on small trades.',
        label: 'Thin liquidity',
        status: liquidityCheckStatus('thin'),
      }
    }
    return {
      detail: 'Almost no pool reserves. Most buy or sell orders will fail or execute at extreme prices.',
      label: 'Almost no liquidity',
      status: liquidityCheckStatus('almost-none'),
    }
  }
  // Keyless fallback data has no pool reserves, so judge by market size and
  // trading activity instead, and say so in the verdict.
  const marketCap = info.marketCapUsd ?? 0
  const volume = info.volume24hUsd ?? 0
  const basis = 'CoinGecko pool reserves need the Analyst proxy for this token, so this verdict is based on market cap and 24h trading volume instead.'
  if (marketCap >= 10_000_000 && volume >= 100_000) {
    return { detail: `Large, actively traded market. ${basis}`, label: 'Deep liquidity', status: liquidityCheckStatus('deep') }
  }
  if (marketCap >= 1_000_000 && volume >= 10_000) {
    return {
      detail: `Mid-sized market with steady trading. ${basis}`,
      label: 'Moderate liquidity',
      status: liquidityCheckStatus('moderate'),
    }
  }
  if (marketCap >= 100_000) {
    return { detail: `Small market. Expect slippage and wide spreads. ${basis}`, label: 'Thin liquidity', status: liquidityCheckStatus('thin') }
  }
  return {
    detail: `Tiny or inactive market. Most orders will struggle to execute fairly. ${basis}`,
    label: 'Almost no liquidity',
    status: liquidityCheckStatus('almost-none'),
  }
}

// Amber for the 'warn' status, matching the amber accent the swap
// and send screens already use for caution text (#F5C15C on dark).
const CHECK_WARN_COLOR = '#F59E0B'

// One check row of the token check card. The status is REQUIRED and
// explicit (finding N15): before v1.3.7 it was an optional boolean
// and anything not explicitly false rendered as a green checkmark,
// so the top-holder and liquidity rows showed green next to any
// verdict at all — "Almost no liquidity" included. Callers compute
// the status from the value via util/token-check-status; there is
// no default to fall back to.
function CheckRow({ label, status, value }: { label: string; status: TokenCheckStatus; value: string }) {
  const color = status === 'ok' ? CHANGE_GREEN : status === 'warn' ? CHECK_WARN_COLOR : CHANGE_RED
  return (
    <View className="flex-row items-center gap-2">
      <Ionicons color={color} name={status === 'ok' ? 'checkmark-circle' : 'alert-circle'} size={16} />
      <Text className="flex-1 text-[13px] text-neutral-700 dark:text-[#D8D8DE]">{label}</Text>
      <Text className={`text-xs ${MUTED}`}>{value}</Text>
    </View>
  )
}

// A Solana mint address is base58, 32–44 chars. CoinGecko ids are not, so
// this gate keeps the on-chain checks off for results looked up by id.
function isMintAddress(value: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)
}

function TokenCheckCard({ data }: { data: TokenInfo }) {
  const { t } = useLanguage()
  const { client } = useAppCluster()
  const checksMint = isMintAddress(data.address) ? data.address : undefined
  const checks = useMintChecks(client, checksMint)
  const verdict = liquidityVerdict(data)
  const marketCap = data.marketCapUsd ?? data.fdvUsd
  // Big price chart for checked tokens that are in the catalog: the
  // series rides along with the one catalog-markets request, and the
  // catalog entry's CoinGecko id is what the chart's 1M range fetches
  // with. Tokens outside the catalog simply show no chart.
  const catalogMarkets = useCatalogMarkets()
  const chartMint = checksMint ?? catalogByCoinId(data.address)?.mint
  const sparkline = chartMint ? catalogMarkets.data?.[chartMint]?.sparkline7d : undefined
  const chartCoinId = chartMint ? catalogByMint(chartMint)?.coingeckoId : undefined
  return (
    <View className="gap-3.5 rounded-[20px] bg-neutral-100 p-4 dark:bg-[#16262A]">
      <View className="flex-row items-center gap-3">
        <WalletUiTokenIcon imageUrl={data.imageUrl} label={data.symbol} size={42} />
        <View className="flex-1">
          <Text className="text-base font-extrabold text-neutral-900 dark:text-white">{data.symbol}</Text>
          <Text className={`text-[11.5px] ${FAINT}`}>{ellipsify(data.address, 6)}</Text>
        </View>
        <View className="rounded-full px-2.5 py-1.5" style={{ backgroundColor: 'rgba(52,227,192,0.12)' }}>
          <Text className="text-[11px] font-extrabold text-[#34E3C0]">{verdict.label}</Text>
        </View>
      </View>
      {sparkline ? (
        <MarketsUiPriceChart coinId={chartCoinId} sparkline7d={sparkline} symbol={data.symbol} />
      ) : null}
      <View className="flex-row flex-wrap">
        <View className="w-1/2 gap-0.5 pb-2.5">
          <Text className={`text-[11.5px] font-semibold ${FAINT}`}>{t('markets.price')}</Text>
          <Text className="text-[14.5px] font-extrabold text-neutral-900 dark:text-white">
            {data.priceUsd !== undefined ? formatUsd(data.priceUsd, 6) : '—'}
          </Text>
        </View>
        <View className="w-1/2 gap-0.5 pb-2.5">
          <Text className={`text-[11.5px] font-semibold ${FAINT}`}>{t('markets.volume24h')}</Text>
          <Text className="text-[14.5px] font-extrabold text-neutral-900 dark:text-white">
            {data.volume24hUsd !== undefined ? formatCompactUsd(data.volume24hUsd) : '—'}
          </Text>
        </View>
        <View className="w-1/2 gap-0.5">
          <Text className={`text-[11.5px] font-semibold ${FAINT}`}>{t('markets.marketCap')}</Text>
          <Text className="text-[14.5px] font-extrabold text-neutral-900 dark:text-white">
            {marketCap !== undefined ? formatCompactUsd(marketCap) : '—'}
          </Text>
        </View>
        <View className="w-1/2 gap-0.5">
          <Text className={`text-[11.5px] font-semibold ${FAINT}`}>{t('markets.liquidity')}</Text>
          <Text className="text-[14.5px] font-extrabold text-neutral-900 dark:text-white">
            {data.totalReserveUsd !== undefined ? formatCompactUsd(data.totalReserveUsd) : 'Via proxy only'}
          </Text>
        </View>
      </View>
      <View className="gap-2 border-t border-neutral-200 pt-3 dark:border-[#212D30]">
        {checksMint ? (
          checks.data ? (
            <>
              <CheckRow
                label={t('markets.mintAuthority')}
                status={authorityCheckStatus(checks.data.mintAuthorityDisabled === true)}
                value={checks.data.mintAuthorityDisabled ? t('markets.disabled') : t('markets.enabled')}
              />
              <CheckRow
                label={t('markets.freezeAuthority')}
                status={authorityCheckStatus(checks.data.freezeAuthorityDisabled === true)}
                value={checks.data.freezeAuthorityDisabled ? t('markets.disabled') : t('markets.enabled')}
              />
              {checks.data.topHolderPct !== undefined ? (
                <CheckRow
                  label={t('markets.topHolder')}
                  status={topHolderCheckStatus(checks.data.topHolderPct)}
                  value={`${checks.data.topHolderPct.toFixed(1)}%`}
                />
              ) : null}
            </>
          ) : (
            <Text className={`text-xs ${MUTED}`}>{checks.isError ? formatError(checks.error) : 'Reading on-chain checks...'}</Text>
          )
        ) : null}
        <CheckRow label={t('markets.liquidity')} status={verdict.status} value={verdict.label} />
      </View>
      <Text className={`text-xs leading-relaxed ${MUTED}`}>{verdict.detail}</Text>
    </View>
  )
}

function TokenCheckResult({ address }: { address: string }) {
  const info = useTokenInfo(address)
  if (info.isPending) {
    return <Text className={`text-sm ${MUTED}`}>Checking token with CoinGecko...</Text>
  }
  // Same rule as the Markets lists (finding N32, extended here): an
  // error only earns the banner when the query has no data at all.
  // This branch used to key off the error flag alone, so a failed
  // background refetch threw away the card the user was reading even
  // though React Query still held its data. With data the card stays,
  // marked stale; the !info.data guard remains only as the narrowing
  // the card needs.
  const state = listLoadState(info)
  if (state === 'error' || !info.data) {
    return (
      <WalletUiStatusAlert
        description={info.error ? formatError(info.error) : 'No data returned.'}
        status="danger"
        title="CoinGecko has no data for this address"
      />
    )
  }
  return (
    <>
      {state === 'stale' ? <Text className={`text-sm ${MUTED}`}>Last known token data; refresh failed</Text> : null}
      <TokenCheckCard data={info.data} />
    </>
  )
}

// Same check card for a coin reached from a Markets list row that has no
// catalogued Solana mint: the lookup runs on its CoinGecko id instead.
function TokenCheckByIdResult({ coinId }: { coinId: string }) {
  const info = useTokenInfoById(coinId)
  if (info.isPending) {
    return <Text className={`text-sm ${MUTED}`}>Checking token with CoinGecko...</Text>
  }
  // Same listLoadState rule as TokenCheckResult above (finding N32,
  // extended): the banner only when the query has no data at all; a
  // failed refetch over kept data leaves the card on screen, marked
  // stale.
  const state = listLoadState(info)
  if (state === 'error' || !info.data) {
    return (
      <WalletUiStatusAlert
        description={info.error ? formatError(info.error) : 'No data returned.'}
        status="danger"
        title="CoinGecko has no data for this token"
      />
    )
  }
  return (
    <>
      {state === 'stale' ? <Text className={`text-sm ${MUTED}`}>Last known token data; refresh failed</Text> : null}
      <TokenCheckCard data={info.data} />
    </>
  )
}

// Gradient check button from the demo token check card.
function GradientCheckButton({ disabled, label, onPress }: { disabled: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: disabled ? 0.45 : pressed ? 0.85 : 1 })}
    >
      <View className="min-h-[48px] overflow-hidden rounded-[15px]">
        <Svg height="100%" width="100%" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
          <Defs>
            <LinearGradient id="checkGradient" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#12B5C9" />
              <Stop offset="0.42" stopColor="#12B5C9" />
              <Stop offset="1" stopColor="#34E3C0" />
            </LinearGradient>
          </Defs>
          <Rect fill="url(#checkGradient)" height="100%" width="100%" x="0" y="0" />
        </Svg>
        <Text className="px-[18px] py-3.5 text-center text-sm font-extrabold text-[#0A0F0C]">{label}</Text>
      </View>
    </Pressable>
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

// Demo change pill: solid teal when up, solid pink when down, white bold
// text, 9px radius, filling its 82px column.
function ChangePill({ change }: { change?: number }) {
  if (change === undefined) {
    return (
      <View className="w-[82px] items-center rounded-[9px] py-[9px]">
        <Text className={`text-[13px] font-extrabold ${FAINT}`}>-</Text>
      </View>
    )
  }
  const positive = change >= 0
  return (
    <View
      className="w-[82px] items-center rounded-[9px] py-[9px]"
      style={{ backgroundColor: positive ? '#34E3C0' : '#FF6B6B' }}
    >
      <Text className="text-[13px] font-extrabold text-white">{formatChange(change)}</Text>
    </View>
  )
}

function TableHeader() {
  const { t } = useLanguage()
  return (
    <View className="flex-row items-center gap-2.5 px-0.5 pb-1 pt-2.5">
      <Text className={`flex-1 text-[13.5px] font-semibold ${FAINT}`}>{t('markets.name')}</Text>
      <Text className={`w-[46px] text-[13.5px] font-semibold ${FAINT}`}>{t('markets.chart')}</Text>
      <Text className={`w-24 text-right text-[13.5px] font-semibold ${FAINT}`}>{t('markets.price')}</Text>
      <Text className={`w-[82px] text-right text-[13.5px] font-semibold ${FAINT}`}>{t('markets.change')}</Text>
    </View>
  )
}

// One demo table row: logo and name on the left, big price with the unit
// price under it in the middle column, change pill on the right, and a
// hairline under every row but the last.
function MarketRow({
  change,
  imageUrl,
  isLast,
  name,
  onPress,
  priceBig,
  priceSub,
  sparkline,
  sub,
  symbol,
}: {
  change?: number
  imageUrl?: string
  isLast: boolean
  name: string
  onPress?: () => void
  priceBig: string
  priceSub?: string
  sparkline?: number[]
  sub: string
  symbol: string
}) {
  const content = (
    <>
      <View className="flex-1 flex-row items-center gap-[11px]">
        <WalletUiTokenIcon imageUrl={imageUrl} label={symbol} size={38} />
        <View className="flex-1">
          <Text className="text-[15px] font-extrabold text-neutral-900 dark:text-white" numberOfLines={1}>
            {name}
          </Text>
          <Text className={`mt-0.5 text-[11.5px] ${FAINT}`} numberOfLines={1}>
            {sub}
          </Text>
        </View>
      </View>
      <View className="w-[46px] items-center overflow-hidden">
        <MarketsUiSparkline data={sparkline} mini />
      </View>
      <View className="w-24 items-end">
        <Text className="text-[15px] font-extrabold text-neutral-900 dark:text-white">{priceBig}</Text>
        {priceSub ? <Text className={`mt-0.5 text-[11.5px] ${FAINT}`}>{priceSub}</Text> : null}
      </View>
      <ChangePill change={change} />
    </>
  )
  const className = `flex-row items-center gap-2.5 px-0.5 py-[13px] ${isLast ? '' : 'border-b border-neutral-100 dark:border-[#212D30]'}`
  if (onPress) {
    return (
      <Pressable accessibilityRole="button" className={className} onPress={onPress}>
        {content}
      </Pressable>
    )
  }
  return <View className={className}>{content}</View>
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

function AssetTab({ filter }: { filter: MarketFilter }) {
  const { account, connect } = useMobileWallet()
  const { t } = useLanguage()
  if (!account) {
    // Same layout as the connected Asset tab: the total card with its
    // category breakdown in empty state, the note, then a wallet card
    // carrying the invitation and a connect button inside the card.
    const categories = [t('markets.crypto'), t('markets.stocks'), t('markets.commodities')]
    return (
      <View className="w-full gap-3">
        <View className={`${CARD_CLASS} gap-1 p-5`}>
          <Text className={`text-[13px] font-semibold ${MUTED}`}>{t('markets.totalAsset')}</Text>
          <Text className="text-[32px] font-extrabold leading-[38px] text-neutral-900 dark:text-white">—</Text>
          <View className="mt-3.5 gap-1.5 border-t border-neutral-100 pt-3 dark:border-[#212D30]">
            {categories.map((label) => (
              <View className="flex-row items-center justify-between" key={label}>
                <Text className={`text-[13px] ${MUTED}`}>{label}</Text>
                <Text className="text-[13px] font-bold text-neutral-900 dark:text-white">—</Text>
              </View>
            ))}
          </View>
        </View>
        <Text className={`px-0.5 text-[13px] leading-relaxed ${MUTED}`}>{t('markets.assetNote')}</Text>
        <WalletConnectCard connect={connect} description={t('markets.connectHint')} title={t('markets.yourAssets')} />
      </View>
    )
  }
  return <AssetHoldings address={account.address} filter={filter} />
}

function AssetHoldings({ address, filter }: { address: Address; filter: MarketFilter }) {
  const { t } = useLanguage()
  const router = useRouter()
  const baseUrl = useCoingeckoBaseUrl()
  const balance = useGetBalance(address)
  const tokenAccounts = useGetTokenAccounts(address)
  const solPrice = useSolanaPrice()
  const mints = (tokenAccounts.data ?? []).map((holding) => holding.mint)
  const tokenPrices = useTokenPrices(mints)
  const catalogMarkets = useCatalogMarkets()
  // Logos for catalog holdings ride along with the one catalog-markets
  // request; only non-catalog mints still go through the image endpoint.
  const nonCatalogMints = mints.filter((mint) => !catalogByMint(mint))
  const tokenImages = useTokenImages(nonCatalogMints)
  const imageFor = (mint: string): string | undefined =>
    catalogMarkets.data?.[mint]?.imageUrl ?? tokenImages.data?.[mint]
  const stocksList = useTokenizedStocks()
  const commoditiesList = useTokenizedCommodities()
  // Symbols per holding mint, used only to split the Asset total into
  // crypto / stocks / commodities. Catalog mints resolve locally; only
  // unknown mints cost a request. Unknown mints stay in crypto.
  const unknownMints = mints.filter((mint) => !catalogByMint(mint))
  const symbols = useQuery({
    enabled: unknownMints.length > 0,
    queryFn: async () => {
      const map: Record<string, string> = {}
      for (const mint of unknownMints) {
        try {
          const info = await fetchTokenInfo(baseUrl, mint)
          map[mint] = info.symbol.toUpperCase()
        } catch {
          // No symbol for this mint; it counts as crypto below.
        }
      }
      return map
    },
    queryKey: ['coingecko', 'token-symbols', baseUrl, unknownMints.join(',')],
    staleTime: 3_600_000,
  })
  const symbolOf = (mint: string): string | undefined =>
    catalogByMint(mint)?.symbol.toUpperCase() ?? symbols.data?.[mint]

  const solAmount = balance.data ? Number(balance.data.value) / Number(LAMPORTS_PER_SOL) : undefined
  const solValue = solAmount !== undefined && solPrice.data ? solAmount * solPrice.data.usd : undefined
  // Same rule as the Wallet portfolio (N28): a failed refetch over
  // kept data shows no banner; the error surfaces only with no data.
  const priceError = visiblePriceError([solPrice, tokenPrices])

  const stockSymbols = new Set((stocksList.data ?? []).map((stock) => stock.symbol.toUpperCase()))
  const commoditySymbols = new Set((commoditiesList.data ?? []).map((item) => item.symbol.toUpperCase()))
  const categoryOf = (mint: string): 'crypto' | 'stocks' | 'commodities' => {
    const symbol = symbolOf(mint)
    if (symbol && commoditySymbols.has(symbol)) {
      return 'commodities'
    }
    if (symbol && stockSymbols.has(symbol)) {
      return 'stocks'
    }
    return 'crypto'
  }
  const categoryLabel = (category: 'crypto' | 'stocks' | 'commodities'): string =>
    category === 'stocks' ? t('markets.stocks') : category === 'commodities' ? t('markets.commodities') : t('markets.crypto')

  let cryptoValue = solValue ?? 0
  let stocksValue = 0
  let commoditiesValue = 0
  let changeValue = 0
  let hasChange = false
  if (solValue !== undefined && solPrice.data?.usd24hChange !== undefined) {
    changeValue += (solValue * solPrice.data.usd24hChange) / 100
    hasChange = true
  }

  type AssetRowData = {
    change?: number
    imageUrl?: string
    key: string
    mint: string
    name: string
    sparkline?: number[]
    sub: string
    symbol: string
    unitPrice?: number
    value?: number
    volume24hUsd?: number
  }
  const rows: AssetRowData[] = []
  if (solAmount !== undefined) {
    rows.push({
      change: solPrice.data?.usd24hChange,
      imageUrl: imageFor(WRAPPED_SOL_MINT),
      key: 'sol',
      mint: WRAPPED_SOL_MINT,
      name: 'SOL',
      sparkline: catalogMarkets.data?.[WRAPPED_SOL_MINT]?.sparkline7d,
      sub: `${solAmount.toLocaleString('en-US', { maximumFractionDigits: 4 })} SOL · ${t('markets.crypto')}`,
      symbol: 'SOL',
      unitPrice: solPrice.data?.usd,
      value: solValue,
      volume24hUsd: catalogMarkets.data?.[WRAPPED_SOL_MINT]?.volume24hUsd,
    })
  }
  for (const holding of tokenAccounts.data ?? []) {
    const price = tokenPrices.data?.[holding.mint]
    const value = price ? holding.amount * price.usd : undefined
    const category = categoryOf(holding.mint)
    if (value !== undefined) {
      if (category === 'stocks') {
        stocksValue += value
      } else if (category === 'commodities') {
        commoditiesValue += value
      } else {
        cryptoValue += value
      }
      if (price?.usd24hChange !== undefined) {
        changeValue += (value * price.usd24hChange) / 100
        hasChange = true
      }
    }
    const symbol = symbolOf(holding.mint)
    rows.push({
      change: price?.usd24hChange,
      imageUrl: imageFor(holding.mint),
      key: holding.mint,
      mint: holding.mint,
      name: symbol ?? ellipsify(holding.mint, 6),
      sparkline: catalogMarkets.data?.[holding.mint]?.sparkline7d,
      sub: `${formatTokenAmount(holding.amount)}${symbol ? ` ${symbol}` : ''} · ${categoryLabel(category)}`,
      symbol: symbol ?? holding.mint,
      unitPrice: price?.usd,
      value,
      volume24hUsd: catalogMarkets.data?.[holding.mint]?.volume24hUsd,
    })
  }
  const totalValue = solValue !== undefined ? solValue + rows.reduce((sum, row) => sum + (row.key === 'sol' ? 0 : (row.value ?? 0)), 0) : undefined
  const changePct =
    hasChange && totalValue !== undefined && totalValue - changeValue !== 0
      ? (changeValue / (totalValue - changeValue)) * 100
      : undefined

  const sortedRows = [...rows]
  if (filter === 'gainer') {
    sortedRows.sort((a, b) => (b.change ?? 0) - (a.change ?? 0))
  } else if (filter === 'loser') {
    sortedRows.sort((a, b) => (a.change ?? 0) - (b.change ?? 0))
  } else if (filter === 'volume') {
    sortedRows.sort((a, b) => (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0))
  }

  const categoryRows: { label: string; value: number }[] = [
    { label: t('markets.crypto'), value: cryptoValue },
    { label: t('markets.stocks'), value: stocksValue },
    { label: t('markets.commodities'), value: commoditiesValue },
  ]

  return (
    <View className="w-full gap-3">
      <View className={`${CARD_CLASS} gap-1 p-5`}>
        <Text className={`text-[13px] font-semibold ${MUTED}`}>{t('markets.totalAsset')}</Text>
        <Text className="text-[32px] font-extrabold leading-[38px] text-neutral-900 dark:text-white">
          {totalValue !== undefined ? formatUsd(totalValue) : priceError ? t('wallet.pricesUnavailable') : 'Loading...'}
        </Text>
        {changePct !== undefined ? (
          <Text className="text-sm font-bold" style={{ color: changeValue >= 0 ? CHANGE_GREEN : CHANGE_RED }}>
            {`${changeValue >= 0 ? '+' : '-'}${formatUsd(Math.abs(changeValue))} (${changePct.toFixed(2)}%) `}
            <Text className={`font-semibold ${MUTED}`}>{t('wallet.today')}</Text>
          </Text>
        ) : null}
        <View className="mt-3.5 gap-1.5 border-t border-neutral-100 pt-3 dark:border-[#212D30]">
          {categoryRows.map((row) => (
            <View className="flex-row items-center justify-between" key={row.label}>
              <Text className={`text-[13px] ${MUTED}`}>{row.label}</Text>
              <Text className="text-[13px] font-bold text-neutral-900 dark:text-white">
                {totalValue !== undefined ? formatUsd(row.value) : '...'}
              </Text>
            </View>
          ))}
        </View>
      </View>
      <Text className={`px-0.5 text-[13px] leading-relaxed ${MUTED}`}>{t('markets.assetNote')}</Text>
      <View>
        <TableHeader />
        {sortedRows.map((row, index) => (
          <MarketRow
            change={row.change}
            imageUrl={row.imageUrl}
            isLast={index === sortedRows.length - 1}
            key={row.key}
            name={row.name}
            onPress={() =>
              router.push({
                params: { mint: row.mint, side: 'in', symbol: row.symbol },
                pathname: '/swap',
              })
            }
            priceBig={row.value !== undefined ? formatUsd(row.value) : '...'}
            priceSub={row.unitPrice !== undefined ? `${formatPlain(row.unitPrice)} USD` : undefined}
            sparkline={row.sparkline}
            sub={row.sub}
            symbol={row.symbol}
          />
        ))}
        {tokenAccounts.data && tokenAccounts.data.length === 0 && solAmount === 0 ? (
          <Text className={`py-3 text-sm ${MUTED}`}>No assets found for this wallet yet.</Text>
        ) : null}
        {priceError ? (
          <WalletUiStatusAlert description={formatError(priceError)} status="danger" title="Price error" />
        ) : null}
      </View>
    </View>
  )
}

function StockTable({
  emptyText,
  onRowPress,
  rows,
}: {
  emptyText: string
  onRowPress: (stock: TokenizedStock) => void
  rows: TokenizedStock[]
}) {
  if (rows.length === 0) {
    return <Text className={`text-sm ${MUTED}`}>{emptyText}</Text>
  }
  return (
    <View>
      <TableHeader />
      {rows.map((stock, index) => (
        <MarketRow
          change={stock.change24h}
          imageUrl={stock.imageUrl}
          isLast={index === rows.length - 1}
          key={stock.id}
          name={stock.symbol}
          onPress={() => onRowPress(stock)}
          priceBig={formatUsd(stock.priceUsd)}
          priceSub={`${formatPlain(stock.priceUsd)} USD`}
          sparkline={stock.sparkline7d}
          sub={stock.name}
          symbol={stock.symbol}
        />
      ))}
    </View>
  )
}

// Match a Markets list row (tokenized stock or commodity from a CoinGecko
// category list) back to a catalog token with a known Solana mint: first by
// CoinGecko id, then by symbol with the issuer suffix (X for xStocks, B for
// bStocks) stripped, so e.g. a "NVDAB" row still finds the NVDAX mint.
function catalogMatchForStock(stock: TokenizedStock): CatalogToken | undefined {
  const byId = catalogByCoinId(stock.id)
  if (byId) {
    return byId
  }
  const base = (symbol: string) => symbol.toUpperCase().replace(/[XB]$/, '')
  const target = base(stock.symbol)
  return TOKEN_CATALOG.find((entry) => base(entry.symbol) === target)
}

export function MarketsFeatureEntry() {
  const { t } = useLanguage()
  const router = useRouter()
  const [activeTab, setActiveTab] = useState<MarketTab>('asset')
  const [filter, setFilter] = useState<MarketFilter>('populer')
  const trending = useTrendingPools()
  const tokenizedStocks = useTokenizedStocks()
  const tokenizedCommodities = useTokenizedCommodities()
  const catalogCrypto = TOKEN_CATALOG.filter((entry) => entry.category === 'crypto')
  const catalogMarkets = useCatalogMarkets()
  const poolMints = (trending.data ?? []).map((pool) => pool.baseMint).filter((mint): mint is string => Boolean(mint))
  const poolImages = useTokenImages(poolMints.filter((mint) => !catalogByMint(mint)))
  const poolImageFor = (mint: string): string | undefined =>
    catalogMarkets.data?.[mint]?.imageUrl ?? poolImages.data?.[mint]
  const [draft, setDraft] = useState('')
  const [checkedAddress, setCheckedAddress] = useState<string | undefined>(undefined)
  const [checkedCoinId, setCheckedCoinId] = useState<string | undefined>(undefined)

  // Every Markets list row must answer a tap: a row whose token is in the
  // catalog opens Swap with that token preselected; a row without a known
  // Solana mint opens the token check for its CoinGecko id instead. No
  // dead rows.
  function handleStockPress(stock: TokenizedStock) {
    const entry = catalogMatchForStock(stock)
    if (entry) {
      router.push({ params: { mint: entry.mint, symbol: entry.symbol }, pathname: '/swap' })
      return
    }
    setCheckedAddress(undefined)
    setCheckedCoinId(stock.id)
    setActiveTab('crypto')
  }

  const pools: TrendingPool[] = sortByFilter(trending.data ?? [], filter)
  const stocks = sortByFilter(tokenizedStocks.data ?? [], filter)
  const commodities = sortByFilter(tokenizedCommodities.data ?? [], filter)
  // A failed refetch must not hide a list that is already on screen
  // (finding N32): each section branches on its load state, not on
  // the raw error flag.
  const trendingState = listLoadState(trending)
  const stocksState = listLoadState(tokenizedStocks)
  const commoditiesState = listLoadState(tokenizedCommodities)
  const catalogRows = sortByFilter(
    catalogCrypto.map((entry) => ({
      ...entry,
      change24h: catalogMarkets.data?.[entry.mint]?.change24h,
      priceUsd: catalogMarkets.data?.[entry.mint]?.priceUsd,
      volume24hUsd: catalogMarkets.data?.[entry.mint]?.volume24hUsd,
    })),
    filter,
  )

  return (
    <ShellUiPage safeTop>
      <View className="px-0.5">
        <Text className="text-[22px] font-extrabold text-neutral-900 dark:text-white">{t('tab.markets')}</Text>
        <Text className={`mt-0.5 text-[13px] ${MUTED}`}>{t('markets.subtitle')}</Text>
      </View>

      <View className="w-full flex-row gap-6 px-0.5">
        {TABS.map((tab) => {
          const active = tab.key === activeTab
          return (
            <Pressable accessibilityRole="tab" key={tab.key} onPress={() => setActiveTab(tab.key)}>
              <Text
                className={
                  active
                    ? 'text-[19px] font-extrabold text-neutral-900 dark:text-white'
                    : `text-[19px] font-semibold ${FAINT}`
                }
              >
                {t(tab.labelKey)}
              </Text>
              <View
                className={`mt-1 h-1 w-[26px] self-center rounded-full ${active ? 'bg-neutral-900 dark:bg-white' : 'bg-transparent'}`}
              />
            </Pressable>
          )
        })}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View className="flex-row gap-1.5 px-0.5">
          {FILTERS.map((item) => {
            const active = item.key === filter
            return (
              <Pressable
                accessibilityRole="button"
                className={`min-h-[38px] items-center justify-center rounded-[10px] px-[15px] ${active ? 'bg-neutral-200 dark:bg-[#1B2E33]' : ''}`}
                key={item.key}
                onPress={() => setFilter(item.key)}
              >
                <Text
                  className={
                    active ? 'text-sm font-bold text-neutral-900 dark:text-white' : `text-sm font-bold ${MUTED}`
                  }
                >
                  {t(item.labelKey)}
                </Text>
              </Pressable>
            )
          })}
        </View>
      </ScrollView>

      {activeTab === 'asset' ? <AssetTab filter={filter} /> : null}

      {activeTab === 'crypto' ? (
        <View className="w-full gap-4">
          <View className={`${CARD_CLASS} gap-3 p-5`}>
            <Text className={`text-[13px] font-bold ${MUTED}`}>{t('markets.checkTitle')}</Text>
            <View className="flex-row gap-2">
              <TextInput
                autoCapitalize="none"
                autoCorrect={false}
                className="min-h-[48px] flex-1 rounded-[15px] border border-neutral-300 bg-neutral-100 px-3.5 text-[13.5px] text-neutral-900 dark:border-[#2C393D] dark:bg-[#16262A] dark:text-white"
                onChangeText={setDraft}
                placeholder="Token address, e.g. So11111111111111111111111111111111111111112"
                placeholderTextColor="#6D6D77"
                value={draft}
              />
              <GradientCheckButton
                disabled={draft.trim().length === 0}
                label={t('markets.checkButton')}
                onPress={() => {
                  setCheckedCoinId(undefined)
                  setCheckedAddress(draft.trim())
                }}
              />
            </View>
            {checkedAddress ? <TokenCheckResult address={checkedAddress} /> : null}
            {checkedCoinId ? <TokenCheckByIdResult coinId={checkedCoinId} /> : null}
          </View>

          <View>
            <View className="flex-row items-baseline justify-between px-0.5">
              <Text className="text-base font-extrabold text-neutral-900 dark:text-white">{t('markets.catalogTitle')}</Text>
            </View>
            <Text className={`px-0.5 pt-1 text-[13px] leading-relaxed ${MUTED}`}>{t('markets.catalogNote')}</Text>
            {catalogMarkets.isPending ? (
              <Text className={`py-3 text-sm ${MUTED}`}>Loading token prices...</Text>
            ) : (
              <View>
                <TableHeader />
                {catalogRows.map((entry, index, list) => (
                  <MarketRow
                    change={entry.change24h}
                    imageUrl={catalogMarkets.data?.[entry.mint]?.imageUrl}
                    isLast={index === list.length - 1}
                    key={entry.mint}
                    name={entry.symbol}
                    onPress={() =>
                      router.push({
                        params: { mint: entry.mint, symbol: entry.symbol },
                        pathname: '/swap',
                      })
                    }
                    priceBig={entry.priceUsd !== undefined ? formatPlain(entry.priceUsd) : '—'}
                    priceSub={entry.priceUsd !== undefined ? `$${formatPlain(entry.priceUsd)} USD` : undefined}
                    sparkline={catalogMarkets.data?.[entry.mint]?.sparkline7d}
                    sub={entry.name}
                    symbol={entry.symbol}
                  />
                ))}
              </View>
            )}
          </View>

          <View>
            <View className="flex-row items-baseline justify-between px-0.5">
              <Text className="text-base font-extrabold text-neutral-900 dark:text-white">{t('markets.trendingTitle')}</Text>
              <Text className={`text-xs ${MUTED}`}>{t('markets.tapPool')}</Text>
            </View>
            {trending.isPending ? (
              <Text className={`py-3 text-sm ${MUTED}`}>{t('markets.loadingPools')}</Text>
            ) : trendingState === 'error' ? (
              <WalletUiStatusAlert description={formatError(trending.error)} status="danger" title="Could not load pools" />
            ) : (
              <View>
                {trendingState === 'stale' ? (
                  <Text className={`pb-2 text-sm ${MUTED}`}>Last known pools; refresh failed</Text>
                ) : null}
                <TableHeader />
                {pools.slice(0, 10).map((pool, index, list) => (
                  <MarketRow
                    change={pool.change24h}
                    imageUrl={pool.baseMint ? poolImageFor(pool.baseMint) : undefined}
                    isLast={index === list.length - 1}
                    key={pool.id}
                    name={pool.name}
                    onPress={
                      pool.baseMint
                        ? () =>
                            router.push({
                              params: { mint: pool.baseMint, symbol: pool.baseSymbol ?? 'TOKEN' },
                              pathname: '/swap',
                            })
                        : undefined
                    }
                    priceBig={pool.priceUsd !== undefined ? formatPlain(pool.priceUsd) : '—'}
                    priceSub={pool.priceUsd !== undefined ? `$${formatPlain(pool.priceUsd)} USD` : undefined}
                    sub={`Vol ${pool.volume24hUsd !== undefined ? formatCompactUsd(pool.volume24hUsd) : '—'} · ${t('markets.liquidity')} ${pool.reserveUsd !== undefined ? formatCompactUsd(pool.reserveUsd) : '—'}`}
                    symbol={pool.baseSymbol ?? pool.name}
                  />
                ))}
              </View>
            )}
          </View>
        </View>
      ) : null}

      {activeTab === 'saham' ? (
        <View className="w-full gap-2">
          <Text className={`px-0.5 text-[13px] leading-relaxed ${MUTED}`}>{t('markets.stocksDesc')}</Text>
          {tokenizedStocks.isPending ? (
            <Text className={`text-sm ${MUTED}`}>{t('markets.loadingStocks')}</Text>
          ) : stocksState === 'error' ? (
            <WalletUiStatusAlert
              description={formatError(tokenizedStocks.error)}
              status="danger"
              title="Could not load tokenized stocks"
            />
          ) : (
            <>
              {stocksState === 'stale' ? (
                <Text className={`text-sm ${MUTED}`}>Last known stocks; refresh failed</Text>
              ) : null}
              <StockTable emptyText={t('markets.noStocks')} onRowPress={handleStockPress} rows={stocks} />
            </>
          )}
        </View>
      ) : null}

      {activeTab === 'komoditas' ? (
        <View className="w-full gap-2">
          <Text className={`px-0.5 text-[13px] leading-relaxed ${MUTED}`}>{t('markets.commoditiesDesc')}</Text>
          {tokenizedCommodities.isPending ? (
            <Text className={`text-sm ${MUTED}`}>{t('markets.loadingCommodities')}</Text>
          ) : commoditiesState === 'error' ? (
            <WalletUiStatusAlert
              description={formatError(tokenizedCommodities.error)}
              status="danger"
              title="Could not load tokenized commodities"
            />
          ) : (
            <>
              {commoditiesState === 'stale' ? (
                <Text className={`text-sm ${MUTED}`}>Last known commodities; refresh failed</Text>
              ) : null}
              <StockTable emptyText={t('markets.noCommodities')} onRowPress={handleStockPress} rows={commodities} />
            </>
          )}
        </View>
      ) : null}

      <Text className={`w-full px-0.5 text-xs leading-relaxed ${FAINT}`}>{t('markets.dataBy')}</Text>
    </ShellUiPage>
  )
}
