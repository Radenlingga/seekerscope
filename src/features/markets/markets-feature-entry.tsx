import type { Address } from '@solana/kit'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'

import { TOKEN_CATALOG, catalogByMint, resolveTokenSymbol } from '@/features/catalog/token-catalog'
import { type TokenizedStock, type TrendingPool } from '@/features/markets/data-access/coingecko-client'
import {
  useCatalogMarkets,
  useSolanaPrice,
  useTokenImages,
  useTokenPrices,
  useTokenizedCommodities,
  useTokenizedStocks,
  useTrendingPools,
} from '@/features/markets/data-access/use-coingecko'
import { MarketsUiSparkline } from '@/features/markets/ui/markets-ui-sparkline'
import { formatChange, formatCompactUsd, formatTokenAmount, formatUsd } from '@/features/markets/util/format'
import { catalogMatchForStock, stockCompanyName, stockIssuer } from '@/features/markets/util/stock-identity'
import { listLoadState } from '@/features/markets/util/list-load-state'
import { useLanguage, type TranslationKey } from '@/features/shell/data-access/i18n'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { useGetBalance } from '@/features/wallet/data-access/use-get-balance'
import { useGetTokenAccounts } from '@/features/wallet/data-access/use-get-token-accounts'
import { CARD_CLASS, CHANGE_GREEN, CHANGE_RED } from '@/features/wallet/wallet-feature-portfolio'
import { WalletUiTokenIcon } from '@/features/wallet/ui/wallet-ui-token-icon'
import { WalletConnectCard } from '@/features/wallet/wallet-feature-disconnected'
import { ellipsify } from '@/features/wallet/util/ellipsify'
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
  const balance = useGetBalance(address)
  const tokenAccounts = useGetTokenAccounts(address)
  const solPrice = useSolanaPrice()
  const mints = (tokenAccounts.data ?? []).map((holding) => holding.mint)
  // The holdings ride along as the price cap's ranking input
  // (finding N48): with more stray mints than one round may price,
  // the largest balances are priced first.
  const tokenPrices = useTokenPrices(mints, tokenAccounts.data)
  const catalogMarkets = useCatalogMarkets()
  // Logos for holdings ride along with the one catalog-markets
  // request alone (finding N43): a non-catalog mint gets no provider
  // logo, exactly as it gets no provider symbol — it renders with
  // the neutral letter tile instead of a borrowed identity. (The
  // trending pools table keeps its provider images: a pool row is
  // provider data presented as provider data, not a wallet holding
  // wearing an identity.)
  const imageFor = (mint: string): string | undefined => catalogMarkets.data?.[mint]?.imageUrl
  // Symbols per holding mint, for the row labels only, resolved from
  // the catalog alone (finding N43): a provider-supplied symbol is
  // an unverified label and never renders as a token's identity, so
  // unknown mints fall back to their ellipsified address below. The
  // category split below does NOT read these symbols either (finding
  // N41): categories come from the catalog alone, and unknown mints
  // stay in crypto whatever they call themselves.
  const symbolOf = (mint: string): string | undefined => resolveTokenSymbol(mint)

  const solAmount = balance.data ? Number(balance.data.value) / Number(LAMPORTS_PER_SOL) : undefined
  const solValue = solAmount !== undefined && solPrice.data ? solAmount * solPrice.data.usd : undefined
  // Same rule as the Wallet portfolio (N28): a failed refetch over
  // kept data shows no banner; the error surfaces only with no data.
  const priceError = visiblePriceError([solPrice, tokenPrices])

  // The category of a holding is a catalog fact, never an inference
  // from a symbol (finding N41): this used to match the resolved
  // symbol — for unknown mints, whatever the provider's metadata
  // claimed — against the tokenized stock / commodity lists, so a
  // junk token calling itself AAPL or XAU landed in the stocks or
  // commodities bucket. Only catalog mints can be stocks or
  // commodities; every other mint is crypto, as the comment above
  // the symbol pass always promised.
  const categoryOf = (mint: string): 'crypto' | 'stocks' | 'commodities' => catalogByMint(mint)?.category ?? 'crypto'
  const categoryLabel = (category: 'crypto' | 'stocks' | 'commodities'): string =>
    category === 'stocks'
      ? t('markets.stocks')
      : category === 'commodities'
        ? t('markets.commodities')
        : t('markets.crypto')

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
    const price = tokenPrices.data?.prices[holding.mint]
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
  const totalValue =
    solValue !== undefined
      ? solValue + rows.reduce((sum, row) => sum + (row.key === 'sol' ? 0 : (row.value ?? 0)), 0)
      : undefined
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
              router.navigate({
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
          // Same rule as the Wallet banner (finding N44): friendly
          // localized keys only — the raw error text never renders.
          <WalletUiStatusAlert
            description={t('wallet.priceErrorHint')}
            status="danger"
            title={t('wallet.pricesUnavailable')}
          />
        ) : null}
        {tokenPrices.data?.partial ? (
          // A partial round (finding N48) resolved with prices, so
          // no error banner applies — but the totals above sum only
          // what was priced, and the screen marks them incomplete
          // in the same friendly shape.
          <WalletUiStatusAlert
            description={t('wallet.pricesPartialHint')}
            status="danger"
            title={t('wallet.pricesPartial')}
          />
        ) : null}
      </View>
    </View>
  )
}

function StockTable({
  contextKey,
  emptyText,
  onRowPress,
  rows,
}: {
  contextKey: string
  emptyText: string
  onRowPress: (stock: TokenizedStock) => void
  rows: TokenizedStock[]
}) {
  const { t } = useLanguage()
  // Every row answers a tap. A row with no catalog match has no
  // honest swap destination — its CoinGecko data carries no
  // verified Solana mint — but leaving it unpressable rendered it
  // silently dead next to its tappable neighbours (user report
  // from the 1.3.8 APK). Tapping one now names that state with the
  // same status alert the screen's other explanations use, instead
  // of pretending a destination exists. The alert renders at the
  // TOP of the table (finding N68, user report from the 1.3.9 APK):
  // in 1.3.8 it sat under the last row, and a category list runs to
  // a hundred rows, so a tap near the top raised an explanation a
  // full list away — the row still read as dead.
  const [unmatchedTapped, setUnmatchedTapped] = useState(false)
  // The explanation belongs to the list it was tapped in: when
  // the row set changes — the sibling tab, another sort filter,
  // refreshed data — the note must not follow the table into its
  // new context (Accio's observation on the row-press fix: the
  // state was never reset, so the alert outlived the list that
  // earned it for as long as the table stayed mounted). The
  // reset adjusts state during render, keyed on the row set —
  // the pattern the swap screen uses for state that follows
  // props (finding N46) — not an effect.
  //
  // Since finding N75 the stocks and commodities fetches return
  // only catalog-matched rows, so this unmatched branch no longer
  // fires from either list — the user ordered the unswappable
  // rows deleted from the lists entirely, as bStocks was in N70.
  // The mechanism stays: it is the honest answer for any row that
  // ever reaches this table without a match, and its lifecycle
  // rules below are unchanged.
  //
  // The rest of the note's lifecycle (finding N72, user report
  // from the 1.3.10 APK — once shown, the note never went away):
  // the reset key also carries the caller's context (the active
  // sort filter), because a filter switch that happens to sort
  // to the same row order left the row-set key unchanged and the
  // note stuck; the note itself is a Pressable, so tapping it
  // dismisses it; and a matched row's press clears it before
  // navigating to Swap, so coming back to Markets never meets
  // the stale note again. A category-tab switch needs no rule
  // here: the tabs render conditionally, so leaving the tab
  // unmounts the table and the note dies with it.
  const rowsKey = `${contextKey}|${rows.map((row) => row.id).join(',')}`
  const [seenRowsKey, setSeenRowsKey] = useState(rowsKey)
  if (seenRowsKey !== rowsKey) {
    setSeenRowsKey(rowsKey)
    setUnmatchedTapped(false)
  }
  if (rows.length === 0) {
    return <Text className={`text-sm ${MUTED}`}>{emptyText}</Text>
  }
  return (
    <View>
      {unmatchedTapped ? (
        <Pressable accessibilityRole="button" className="pb-2" onPress={() => setUnmatchedTapped(false)}>
          <WalletUiStatusAlert
            description={t('markets.notTradableHint')}
            status="danger"
            title={t('markets.notTradable')}
          />
        </Pressable>
      ) : null}
      <TableHeader />
      {rows.map((stock, index) => {
        // The row's identity (finding N69): the company as the
        // title and the symbol with its issuer as the sub-line, so
        // the variants of one company that the category lists side
        // by side read as what they are — the issuer used to sit
        // inside the name's parenthetical, truncated away at the
        // row's one line, leaving the same company repeated with
        // no visible difference.
        const issuer = stockIssuer(stock.name)
        return (
          <MarketRow
            change={stock.change24h}
            imageUrl={stock.imageUrl}
            isLast={index === rows.length - 1}
            key={stock.id}
            name={stockCompanyName(stock.name)}
            onPress={
              catalogMatchForStock(stock)
                ? () => {
                    setUnmatchedTapped(false)
                    onRowPress(stock)
                  }
                : () => setUnmatchedTapped(true)
            }
            priceBig={formatUsd(stock.priceUsd)}
            priceSub={`${formatPlain(stock.priceUsd)} USD`}
            sparkline={stock.sparkline7d}
            sub={issuer ? `${stock.symbol} · ${issuer}` : stock.symbol}
            symbol={stock.symbol}
          />
        )
      })}
    </View>
  )
}

// Trending pool rows, with the StockTable rule (finding N68): every
// row answers a tap. A pool whose base token the provider did not
// identify as a Solana mint has no honest swap destination, and it
// used to render with no press handler at all — silently dead, in
// the same table where its neighbours opened Swap (user report from
// the 1.3.9 APK). Tapping one now raises the same not-tradable
// explanation as the stock tables, at the top of the table where
// the tap happened, and the explanation follows the StockTable
// lifecycle (findings N68/N72): it clears when the row set or the
// filter context changes, it dismisses when tapped itself, and a
// pool press that navigates to Swap clears it on the way out.
// Since N77 the pools fetch itself drops unidentified pools
// (onlyIdentifiedPools, the N75 rule extended to Crypto), so the
// explanation remains only as the press rule for a pool that
// ever reaches this table unidentified by another path — no
// pool the fetch returns can raise it.
function PoolTable({
  contextKey,
  imageFor,
  pools,
}: {
  contextKey: string
  imageFor: (mint: string) => string | undefined
  pools: TrendingPool[]
}) {
  const { t } = useLanguage()
  const router = useRouter()
  const [unresolvableTapped, setUnresolvableTapped] = useState(false)
  const rowsKey = `${contextKey}|${pools.map((pool) => pool.id).join(',')}`
  const [seenRowsKey, setSeenRowsKey] = useState(rowsKey)
  if (seenRowsKey !== rowsKey) {
    setSeenRowsKey(rowsKey)
    setUnresolvableTapped(false)
  }
  return (
    <View>
      {unresolvableTapped ? (
        <Pressable accessibilityRole="button" className="pb-2" onPress={() => setUnresolvableTapped(false)}>
          <WalletUiStatusAlert
            description={t('markets.notTradableHint')}
            status="danger"
            title={t('markets.notTradable')}
          />
        </Pressable>
      ) : null}
      <TableHeader />
      {pools.slice(0, 10).map((pool, index, list) => (
        <MarketRow
          change={pool.change24h}
          imageUrl={pool.baseMint ? imageFor(pool.baseMint) : undefined}
          isLast={index === list.length - 1}
          key={pool.id}
          name={pool.name}
          onPress={
            pool.baseMint
              ? () => {
                  setUnresolvableTapped(false)
                  router.navigate({
                    params: { mint: pool.baseMint, symbol: pool.baseSymbol ?? 'TOKEN' },
                    pathname: '/swap',
                  })
                }
              : () => setUnresolvableTapped(true)
          }
          priceBig={pool.priceUsd !== undefined ? formatPlain(pool.priceUsd) : '—'}
          priceSub={pool.priceUsd !== undefined ? `$${formatPlain(pool.priceUsd)} USD` : undefined}
          sub={`Vol ${pool.volume24hUsd !== undefined ? formatCompactUsd(pool.volume24hUsd) : '—'} · ${t('markets.liquidity')} ${pool.reserveUsd !== undefined ? formatCompactUsd(pool.reserveUsd) : '—'}`}
          symbol={pool.baseSymbol ?? pool.name}
        />
      ))}
    </View>
  )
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
  // A Markets list row whose token is in the catalog opens Swap
  // with that token preselected. Rows without a known Solana mint
  // have nowhere honest to go — they used to open the token check
  // for their CoinGecko id, and with that feature removed (the
  // user's call) the table answers their tap with an explanation
  // instead (see StockTable). Swap is a sibling tab, so the row
  // presses navigate rather than push (finding N68 — the same verb
  // split as the Wallet quick actions: push is for stack screens,
  // navigate is for tabs).
  function handleStockPress(stock: TokenizedStock) {
    const entry = catalogMatchForStock(stock)
    if (entry) {
      router.navigate({ params: { mint: entry.mint, symbol: entry.symbol }, pathname: '/swap' })
    }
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
          <View>
            <View className="flex-row items-baseline justify-between px-0.5">
              <Text className="text-base font-extrabold text-neutral-900 dark:text-white">
                {t('markets.catalogTitle')}
              </Text>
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
                      router.navigate({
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
              <Text className="text-base font-extrabold text-neutral-900 dark:text-white">
                {t('markets.trendingTitle')}
              </Text>
              <Text className={`text-xs ${MUTED}`}>{t('markets.tapPool')}</Text>
            </View>
            {trending.isPending ? (
              <Text className={`py-3 text-sm ${MUTED}`}>{t('markets.loadingPools')}</Text>
            ) : trendingState === 'error' ? (
              <WalletUiStatusAlert
                description={t('markets.loadFailedHint')}
                status="danger"
                title={t('markets.poolsLoadFailed')}
              />
            ) : (
              <View>
                {trendingState === 'stale' ? (
                  <Text className={`pb-2 text-sm ${MUTED}`}>{t('markets.poolsStale')}</Text>
                ) : null}
                <PoolTable contextKey={filter} imageFor={poolImageFor} pools={pools} />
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
              description={t('markets.loadFailedHint')}
              status="danger"
              title={t('markets.stocksLoadFailed')}
            />
          ) : (
            <>
              {stocksState === 'stale' ? <Text className={`text-sm ${MUTED}`}>{t('markets.stocksStale')}</Text> : null}
              <StockTable
                contextKey={filter}
                emptyText={t('markets.noStocks')}
                onRowPress={handleStockPress}
                rows={stocks}
              />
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
              description={t('markets.loadFailedHint')}
              status="danger"
              title={t('markets.commoditiesLoadFailed')}
            />
          ) : (
            <>
              {commoditiesState === 'stale' ? (
                <Text className={`text-sm ${MUTED}`}>{t('markets.commoditiesStale')}</Text>
              ) : null}
              <StockTable
                contextKey={filter}
                emptyText={t('markets.noCommodities')}
                onRowPress={handleStockPress}
                rows={commodities}
              />
            </>
          )}
        </View>
      ) : null}

      <Text className={`w-full px-0.5 text-xs leading-relaxed ${FAINT}`}>{t('markets.dataBy')}</Text>
    </ShellUiPage>
  )
}
