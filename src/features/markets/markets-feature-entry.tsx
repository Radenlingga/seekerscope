import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'

import type { TokenInfo } from '@/features/markets/data-access/coingecko-client'
import { useTokenImages, useTokenInfo, useTokenizedStocks, useTrendingPools } from '@/features/markets/data-access/use-coingecko'
import { formatChange, formatCompactUsd, formatUsd } from '@/features/markets/util/format'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { WalletUiTokenIcon } from '@/features/wallet/ui/wallet-ui-token-icon'
import { formatError } from '@/features/wallet/util/format-error'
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

export function MarketsFeatureEntry() {
  const { tintColor } = useTheme()
  const router = useRouter()
  const trending = useTrendingPools()
  const tokenizedStocks = useTokenizedStocks()
  const poolImages = useTokenImages(
    (trending.data ?? []).map((pool) => pool.baseMint).filter((mint): mint is string => Boolean(mint)),
  )
  const [draft, setDraft] = useState('')
  const [checkedAddress, setCheckedAddress] = useState<string | undefined>(undefined)

  return (
    <ShellUiPage>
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
            (trending.data ?? []).slice(0, 10).map((pool) => (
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
                <WalletUiTokenIcon
                  imageUrl={pool.baseMint ? poolImages.data?.[pool.baseMint] : undefined}
                  label={pool.baseSymbol ?? pool.name}
                />
                <View className="flex-1 pr-3 pl-3">
                  <Text className="text-base text-neutral-900 dark:text-white">{pool.name}</Text>
                  <Text className="text-sm text-neutral-500 dark:text-neutral-400">
                    Liquidity {formatCompactUsd(pool.reserveUsd)} · 24h volume {formatCompactUsd(pool.volume24hUsd)}
                  </Text>
                </View>
                <View className="items-end">
                  <Text className="text-base text-neutral-900 dark:text-white">{formatUsd(pool.priceUsd, 6)}</Text>
                  <Text className="text-sm text-neutral-500 dark:text-neutral-400">{formatChange(pool.change24h)}</Text>
                </View>
                <Ionicons color={tintColor} name="swap-horizontal-outline" size={18} style={{ marginLeft: 8 }} />
              </Pressable>
            ))
          )}
        </Card.Body>
      </Card>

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
            (tokenizedStocks.data ?? []).map((stock) => (
              <View className="flex-row items-center justify-between" key={stock.id}>
                <WalletUiTokenIcon imageUrl={stock.imageUrl} label={stock.symbol} />
                <View className="flex-1 pr-3 pl-3">
                  <Text className="text-base text-neutral-900 dark:text-white">{stock.name}</Text>
                  <Text className="text-sm text-neutral-500 dark:text-neutral-400">
                    {stock.symbol}
                    {stock.marketCapUsd !== undefined ? ` · Market cap ${formatCompactUsd(stock.marketCapUsd)}` : ''}
                  </Text>
                </View>
                <View className="items-end">
                  <Text className="text-base text-neutral-900 dark:text-white">{formatUsd(stock.priceUsd)}</Text>
                  <Text className="text-sm text-neutral-500 dark:text-neutral-400">{formatChange(stock.change24h)}</Text>
                </View>
              </View>
            ))
          )}
        </Card.Body>
      </Card>

      <Text className="w-full text-center text-xs text-neutral-500 dark:text-neutral-400">
        Market data by CoinGecko.
      </Text>
    </ShellUiPage>
  )
}
