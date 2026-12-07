import Ionicons from '@expo/vector-icons/Ionicons'
import { Account } from '@wallet-ui/react-native-kit'
import * as Clipboard from 'expo-clipboard'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { catalogByMint, resolveTokenSymbol } from '@/features/catalog/token-catalog'
import { useCatalogMarkets, useSolanaPrice, useTokenPrices } from '@/features/markets/data-access/use-coingecko'
import { formatChange, formatTokenAmount, formatUsd } from '@/features/markets/util/format'
import { useLanguage } from '@/features/shell/data-access/i18n'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { useGetBalance } from '@/features/wallet/data-access/use-get-balance'
import { useGetTokenAccounts } from '@/features/wallet/data-access/use-get-token-accounts'
import { WalletUiTokenIcon } from '@/features/wallet/ui/wallet-ui-token-icon'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { visiblePriceError } from '@/features/wallet/util/price-error'
import { LAMPORTS_PER_SOL } from '@/features/wallet/wallet-feature-balance'
import { WalletUiStatusAlert } from '@/features/wallet/ui/wallet-ui-status-alert'

const WRAPPED_SOL_MINT = 'So11111111111111111111111111111111111111112'

export const CARD_CLASS =
  'w-full rounded-[26px] border border-neutral-200 bg-white dark:border-[#212D30] dark:bg-[#101D20]'
export const CHANGE_GREEN = '#34E3C0'
export const CHANGE_RED = '#FF7A7A'

export function changeTextColor(change: number | undefined): string | undefined {
  if (change === undefined) {
    return undefined
  }
  if (change > 0.005) {
    return CHANGE_GREEN
  }
  if (change < -0.005) {
    return CHANGE_RED
  }
  return undefined
}

function usePortfolioData(account: Account) {
  const { cluster } = useAppCluster()
  const balance = useGetBalance(account.address)
  const tokenAccounts = useGetTokenAccounts(account.address)
  const solPrice = useSolanaPrice()
  const mints = (tokenAccounts.data ?? []).map((holding) => holding.mint)
  // The holdings ride along as the price cap's ranking input
  // (finding N48): with more stray mints than one round may price,
  // the largest balances are priced first.
  const tokenPrices = useTokenPrices(mints, tokenAccounts.data)
  const catalogMarkets = useCatalogMarkets()
  // Logos come from the single catalog-markets request alone
  // (finding N43): a non-catalog mint gets no provider logo, exactly
  // as it gets no provider symbol — an unverified mint renders with
  // the neutral letter tile, never under a borrowed identity.
  const tokenImageMap: Record<string, string> = {}
  for (const mint of [...mints, WRAPPED_SOL_MINT]) {
    const url = catalogMarkets.data?.[mint]?.imageUrl
    if (url) {
      tokenImageMap[mint] = url
    }
  }
  // Display symbols, resolved exactly as the Markets asset list
  // resolves them: from the catalog alone (findings N42, N43).
  // Every SPL row used to print its ellipsified mint as the symbol —
  // USDC rendered as EPjFWd...TDt1v — even though the catalog knows
  // the identity and Markets showed USDC for the same holding; the
  // ellipsified mint is now the fallback for mints the catalog does
  // not know, whose provider-claimed symbols never render (N43).

  const solAmount = balance.data ? Number(balance.data.value) / Number(LAMPORTS_PER_SOL) : undefined
  const solValue = solAmount !== undefined && solPrice.data ? solAmount * solPrice.data.usd : undefined
  const rows = (tokenAccounts.data ?? []).map((holding) => {
    const price = tokenPrices.data?.prices[holding.mint]
    return {
      amount: holding.amount,
      change: price?.usd24hChange,
      mint: holding.mint,
      name: catalogByMint(holding.mint)?.name,
      symbol: resolveTokenSymbol(holding.mint),
      value: price ? holding.amount * price.usd : undefined,
    }
  })
  const tokenValue = rows.reduce((sum, row) => sum + (row.value ?? 0), 0)
  const totalValue = solValue !== undefined ? solValue + tokenValue : undefined
  // Weighted 24h change across everything priced, for the demo-style
  // "+$x (y%) today" line under the total.
  let changeValue = 0
  let hasChange = false
  if (solValue !== undefined && solPrice.data?.usd24hChange !== undefined) {
    changeValue += (solValue * solPrice.data.usd24hChange) / 100
    hasChange = true
  }
  for (const row of rows) {
    if (row.value !== undefined && row.change !== undefined) {
      changeValue += (row.value * row.change) / 100
      hasChange = true
    }
  }
  const changePct =
    hasChange && totalValue !== undefined && totalValue - changeValue !== 0
      ? (changeValue / (totalValue - changeValue)) * 100
      : undefined
  const isFetching = balance.isFetching || tokenAccounts.isFetching || solPrice.isFetching || tokenPrices.isFetching
  // A failed refetch over kept data shows no banner (N28): the error
  // only surfaces when the failed query never produced data.
  const priceError = visiblePriceError([solPrice, tokenPrices])
  // A partial price round (finding N48) is not an error — the query
  // resolved — but the total above sums only what was priced, so
  // the screen marks it as incomplete instead of letting it pose
  // as the whole balance.
  const pricesPartial = tokenPrices.data?.partial ?? false

  function handleRefresh() {
    void balance.refetch()
    void tokenAccounts.refetch()
    void solPrice.refetch()
    void tokenPrices.refetch()
  }

  return {
    changePct,
    changeValue: hasChange ? changeValue : undefined,
    handleRefresh,
    isFetching,
    isMainnet: cluster.id === 'solana:mainnet',
    priceError,
    pricesPartial,
    rows,
    solAmount,
    solPrice: solPrice.data,
    solValue,
    tokenAccounts: tokenAccounts.data,
    tokenImages: tokenImageMap,
    totalValue,
  }
}

// Portfolio card at the top of the Wallet tab, in the demo layout: small
// label, large total, green change line, then the address pill with a copy
// button — all inside one rounded card.
export function WalletPortfolioTotal({ account }: { account: Account }) {
  const { tintColor } = useTheme()
  const { t } = useLanguage()
  const data = usePortfolioData(account)
  const [copied, setCopied] = useState(false)
  const walletName = account.label ?? t('wallet.mainWallet')

  async function handleCopy() {
    await Clipboard.setStringAsync(String(account.address))
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  return (
    <View className={`${CARD_CLASS} gap-1 p-5`}>
      <View className="flex-row items-center justify-between">
        <Text className="text-[13px] font-semibold text-neutral-500 dark:text-[#A1A1AB]">
          {t('wallet.totalBalance')}
        </Text>
        <Pressable accessibilityLabel="Refresh portfolio" disabled={data.isFetching} onPress={data.handleRefresh}>
          <Ionicons color={tintColor} name={data.isFetching ? 'sync-outline' : 'refresh-outline'} size={18} />
        </Pressable>
      </View>
      <Text className="text-[34px] font-extrabold leading-[40px] text-neutral-900 dark:text-white">
        {data.totalValue !== undefined
          ? formatUsd(data.totalValue)
          : data.priceError
            ? t('wallet.pricesUnavailable')
            : 'Loading...'}
      </Text>
      {data.changePct !== undefined && data.changeValue !== undefined ? (
        <Text className="text-sm font-bold" style={{ color: data.changeValue >= 0 ? CHANGE_GREEN : CHANGE_RED }}>
          {`${data.changeValue >= 0 ? '+' : '-'}${formatUsd(Math.abs(data.changeValue))} (${data.changePct.toFixed(2)}%) `}
          <Text className="font-semibold text-neutral-500 dark:text-[#A1A1AB]">{t('wallet.today')}</Text>
        </Text>
      ) : null}
      <View className="mt-3 flex-row gap-2">
        <View className="min-h-[44px] flex-1 flex-row items-center gap-2 rounded-[14px] bg-neutral-100 px-3 dark:bg-[#16262A]">
          <View className="h-2 w-2 rounded-full bg-[#34E3C0]" />
          <Text className="text-[13px] text-neutral-700 dark:text-[#D8D8DE]">
            {ellipsify(String(account.address), 4)}
          </Text>
          <Text className="text-[13px] text-neutral-400 dark:text-[#6D6D77]">· {walletName}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          className="min-h-[44px] flex-row items-center gap-1.5 rounded-[14px] border border-neutral-200 bg-neutral-100 px-3.5 dark:border-[#212D30] dark:bg-[#16262A]"
          onPress={() => void handleCopy()}
        >
          <Ionicons color="#A1A1AB" name="copy-outline" size={14} />
          <Text className="text-[13px] font-bold text-neutral-900 dark:text-white">
            {copied ? t('wallet.copied') : t('wallet.copy')}
          </Text>
        </Pressable>
      </View>
      {data.priceError ? (
        // The banner speaks in the user's language, never in the raw
        // error's (finding N44): the underlying message can be a
        // developer sentence carrying a raw mint address, so it stays
        // in the data layer and only the friendly keys render here.
        <WalletUiStatusAlert
          description={t('wallet.priceErrorHint')}
          status="danger"
          title={t('wallet.pricesUnavailable')}
        />
      ) : null}
      {data.pricesPartial ? (
        // A partial round (finding N48) resolved with prices, so no
        // error banner applies — but the total is a lower bound, and
        // the screen says so in the same friendly shape.
        <WalletUiStatusAlert
          description={t('wallet.pricesPartialHint')}
          status="danger"
          title={t('wallet.pricesPartial')}
        />
      ) : null}
    </View>
  )
}

function TokenRow({
  amountText,
  change,
  imageUrl,
  isLast,
  name,
  symbol,
  valueText,
}: {
  amountText: string
  change?: number
  imageUrl?: string
  isLast: boolean
  name?: string
  symbol: string
  valueText: string
}) {
  const color = changeTextColor(change)
  return (
    <View
      className={`flex-row items-center gap-3 px-4 py-3.5 ${isLast ? '' : 'border-b border-neutral-100 dark:border-[#212D30]'}`}
    >
      <WalletUiTokenIcon imageUrl={imageUrl} label={symbol} size={42} />
      <View className="flex-1">
        <View className="flex-row items-baseline gap-1.5">
          <Text className="text-[15px] font-extrabold text-neutral-900 dark:text-white">{symbol}</Text>
          {name ? <Text className="text-xs font-semibold text-neutral-500 dark:text-[#A1A1AB]">{name}</Text> : null}
        </View>
        <Text className="mt-0.5 text-xs text-neutral-500 dark:text-[#A1A1AB]">{amountText}</Text>
      </View>
      <View className="items-end">
        <Text className="text-[15px] font-extrabold text-neutral-900 dark:text-white">{valueText}</Text>
        {change !== undefined ? (
          color ? (
            <Text className="mt-0.5 text-xs font-bold" style={{ color }}>
              {formatChange(change)}
            </Text>
          ) : (
            <Text className="mt-0.5 text-xs font-bold text-neutral-500 dark:text-[#A1A1AB]">
              {formatChange(change)}
            </Text>
          )
        ) : null}
      </View>
    </View>
  )
}

// Token list under the total, demo style: one card, hairline-separated
// rows with the logo, symbol and balance on the left and the value plus
// colored 24h change on the right.
export function WalletPortfolioTokens({ account }: { account: Account }) {
  const { t } = useLanguage()
  const data = usePortfolioData(account)
  const count = (data.solAmount !== undefined ? 1 : 0) + data.rows.length

  return (
    <View className="w-full gap-2.5">
      <View className="flex-row items-baseline justify-between px-0.5">
        <Text className="text-base font-extrabold text-neutral-900 dark:text-white">{t('wallet.tokens')}</Text>
        {count > 0 ? (
          <Text className="text-xs text-neutral-500 dark:text-[#A1A1AB]">
            {count} {t('wallet.assets')}
          </Text>
        ) : null}
      </View>
      <View className={`${CARD_CLASS} overflow-hidden p-0`}>
        {data.solAmount !== undefined ? (
          <TokenRow
            amountText={`${data.solAmount.toLocaleString('en-US', { maximumFractionDigits: 4 })} SOL`}
            change={data.solPrice?.usd24hChange}
            imageUrl={data.tokenImages?.[WRAPPED_SOL_MINT]}
            isLast={data.rows.length === 0}
            name="Solana"
            symbol="SOL"
            valueText={data.solValue !== undefined ? formatUsd(data.solValue) : '...'}
          />
        ) : null}
        {data.rows.map((row, index) => (
          <TokenRow
            amountText={formatTokenAmount(row.amount)}
            change={row.change}
            imageUrl={data.tokenImages?.[row.mint]}
            isLast={index === data.rows.length - 1}
            key={row.mint}
            name={row.name}
            symbol={row.symbol ?? ellipsify(row.mint, 6)}
            valueText={row.value !== undefined ? formatUsd(row.value) : t('wallet.noPrice')}
          />
        ))}
        {data.tokenAccounts && data.tokenAccounts.length === 0 && data.solAmount === undefined ? (
          <Text className="px-4 py-3.5 text-sm text-neutral-500 dark:text-[#A1A1AB]">{t('wallet.noTokens')}</Text>
        ) : null}
      </View>
      <Text className="px-0.5 text-xs leading-relaxed text-neutral-400 dark:text-[#6D6D77]">{t('wallet.footer')}</Text>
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
