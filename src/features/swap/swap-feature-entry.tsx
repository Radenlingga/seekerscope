import Ionicons from '@expo/vector-icons/Ionicons'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useMemo, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { SOL_TOKEN, SWAP_TOKENS, type SwapToken } from '@/features/swap/data-access/jupiter-client'
import { useJupiterQuote } from '@/features/swap/data-access/use-jupiter-quote'
import { formatBaseUnits, parseAmountToBaseUnits } from '@/features/swap/util/amount'
import { executeJupiterSwap } from '@/features/swap/util/execute-jupiter-swap'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { WalletUiStatusAlert } from '@/features/wallet/ui/wallet-ui-status-alert'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'

const SLIPPAGE_OPTIONS = [
  { bps: 50, label: '0.5%' },
  { bps: 100, label: '1%' },
  { bps: 300, label: '3%' },
] as const

function TokenChips({
  onSelect,
  selected,
}: {
  onSelect: (token: SwapToken) => void
  selected: SwapToken
}) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {SWAP_TOKENS.map((token) => {
        const isSelected = token.mint === selected.mint
        return (
          <Pressable
            accessibilityRole="button"
            className={
              isSelected
                ? 'rounded-full bg-emerald-600 px-3 py-1.5'
                : 'rounded-full border border-neutral-300 px-3 py-1.5 dark:border-neutral-700'
            }
            key={token.mint}
            onPress={() => onSelect(token)}
          >
            <Text className={isSelected ? 'text-sm font-bold text-white' : 'text-sm text-neutral-900 dark:text-white'}>
              {token.symbol}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

export function SwapFeatureEntry() {
  const { tintColor } = useTheme()
  const wallet = useMobileWallet()
  const { client, cluster } = useAppCluster()
  const { account, connect } = wallet

  const [inputToken, setInputToken] = useState<SwapToken>(SOL_TOKEN)
  const [outputToken, setOutputToken] = useState<SwapToken>(SWAP_TOKENS[1])
  const [amountText, setAmountText] = useState('')
  const [slippageBps, setSlippageBps] = useState<number>(50)
  const [isSwapping, setIsSwapping] = useState(false)
  const [result, setResult] = useState<{ signature: string } | undefined>(undefined)
  const [swapError, setSwapError] = useState<string | undefined>(undefined)

  const isMainnet = cluster.id === 'solana:mainnet'
  const amount = useMemo(() => parseAmountToBaseUnits(amountText, inputToken.decimals), [amountText, inputToken])
  const quoteParams =
    amount && inputToken.mint !== outputToken.mint
      ? { amount, inputMint: inputToken.mint, outputMint: outputToken.mint, slippageBps }
      : undefined
  const quote = useJupiterQuote(quoteParams)

  const flip = () => {
    setInputToken(outputToken)
    setOutputToken(inputToken)
    setResult(undefined)
    setSwapError(undefined)
  }

  const onSwap = async () => {
    if (!account || !quote.data) {
      return
    }
    setIsSwapping(true)
    setSwapError(undefined)
    setResult(undefined)
    try {
      const signature = await executeJupiterSwap({
        account,
        client,
        quote: quote.data,
        signAndSendTransactions: wallet.signAndSendTransactions,
      })
      setResult({ signature })
    } catch (error) {
      setSwapError(formatError(error))
    } finally {
      setIsSwapping(false)
    }
  }

  const priceImpact = quote.data ? Number(quote.data.priceImpactPct) : undefined
  const routeLabels = quote.data
    ? [...new Set(quote.data.routePlan.map((step) => step.swapInfo.label).filter(Boolean))].join(', ')
    : ''

  return (
    <ShellUiPage>
      <Card className="w-full gap-3 p-4">
        <Card.Body className="gap-3">
          <View className="flex-row items-center gap-2">
            <Ionicons color={tintColor} name="swap-horizontal-outline" size={22} />
            <Card.Title className="flex-1 text-xl font-bold">Swap</Card.Title>
          </View>
          <Card.Description className="leading-relaxed">
            Trade tokens at the best route Jupiter finds across Solana DEXes. Quotes refresh automatically and the
            swap is signed and sent by your wallet through Mobile Wallet Adapter.
          </Card.Description>

          {!isMainnet ? (
            <WalletUiStatusAlert
              description="Jupiter routes swaps on mainnet only. Switch the cluster to Mainnet to trade."
              status="danger"
              title="Mainnet required"
            />
          ) : null}

          <Text className="text-sm font-semibold text-neutral-900 dark:text-white">You pay</Text>
          <TokenChips
            onSelect={(token) => {
              setInputToken(token)
              if (token.mint === outputToken.mint) {
                setOutputToken(inputToken)
              }
            }}
            selected={inputToken}
          />
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            className="rounded-xl border border-neutral-300 px-3 py-3 text-base text-neutral-900 dark:border-neutral-700 dark:text-white"
            keyboardType="decimal-pad"
            onChangeText={setAmountText}
            placeholder={`Amount in ${inputToken.symbol}`}
            placeholderTextColor="#9CA3AF"
            value={amountText}
          />

          <View className="items-center">
            <Pressable accessibilityRole="button" className="rounded-full border border-neutral-300 p-2 dark:border-neutral-700" onPress={flip}>
              <Ionicons color={tintColor} name="swap-vertical" size={20} />
            </Pressable>
          </View>

          <Text className="text-sm font-semibold text-neutral-900 dark:text-white">You receive</Text>
          <TokenChips
            onSelect={(token) => {
              setOutputToken(token)
              if (token.mint === inputToken.mint) {
                setInputToken(outputToken)
              }
            }}
            selected={outputToken}
          />
          <Text className="text-base text-neutral-900 dark:text-white">
            {quote.data
              ? `≈ ${formatBaseUnits(quote.data.outAmount, outputToken.decimals)} ${outputToken.symbol}`
              : `0 ${outputToken.symbol}`}
          </Text>

          <Text className="text-sm font-semibold text-neutral-900 dark:text-white">Slippage tolerance</Text>
          <View className="flex-row gap-2">
            {SLIPPAGE_OPTIONS.map((option) => {
              const isSelected = option.bps === slippageBps
              return (
                <Pressable
                  accessibilityRole="button"
                  className={
                    isSelected
                      ? 'rounded-full bg-emerald-600 px-3 py-1.5'
                      : 'rounded-full border border-neutral-300 px-3 py-1.5 dark:border-neutral-700'
                  }
                  key={option.bps}
                  onPress={() => setSlippageBps(option.bps)}
                >
                  <Text className={isSelected ? 'text-sm font-bold text-white' : 'text-sm text-neutral-900 dark:text-white'}>
                    {option.label}
                  </Text>
                </Pressable>
              )
            })}
          </View>

          {quoteParams && quote.isPending ? (
            <Text className="text-sm text-neutral-500 dark:text-neutral-400">Fetching the best route from Jupiter...</Text>
          ) : null}
          {quoteParams && quote.isError ? (
            <WalletUiStatusAlert description={formatError(quote.error)} status="danger" title="No route found" />
          ) : null}
          {quote.data ? (
            <View className="gap-1">
              <View className="flex-row items-center justify-between">
                <Text className="text-sm text-neutral-500 dark:text-neutral-400">Minimum received</Text>
                <Text className="text-base text-neutral-900 dark:text-white">
                  {formatBaseUnits(quote.data.otherAmountThreshold, outputToken.decimals)} {outputToken.symbol}
                </Text>
              </View>
              <View className="flex-row items-center justify-between">
                <Text className="text-sm text-neutral-500 dark:text-neutral-400">Price impact</Text>
                <Text className="text-base text-neutral-900 dark:text-white">
                  {priceImpact !== undefined ? `${priceImpact.toFixed(3)}%` : 'Unknown'}
                </Text>
              </View>
              {routeLabels ? (
                <View className="flex-row items-center justify-between">
                  <Text className="text-sm text-neutral-500 dark:text-neutral-400">Route</Text>
                  <Text className="text-base text-neutral-900 dark:text-white">{routeLabels}</Text>
                </View>
              ) : null}
              {priceImpact !== undefined && priceImpact > 3 ? (
                <WalletUiStatusAlert
                  description="This trade moves the pool price a lot. Consider a smaller amount."
                  status="danger"
                  title="High price impact"
                />
              ) : null}
            </View>
          ) : null}

          {account ? (
            <Button
              isDisabled={!quote.data || !isMainnet || isSwapping}
              onPress={onSwap}
              variant="primary"
            >
              <Button.Label>{isSwapping ? 'Waiting for wallet...' : `Swap ${inputToken.symbol} to ${outputToken.symbol}`}</Button.Label>
            </Button>
          ) : (
            <WalletUiConnectButton connect={connect} size="lg">
              Connect Wallet
            </WalletUiConnectButton>
          )}

          {swapError ? <WalletUiStatusAlert description={swapError} status="danger" title="Swap failed" /> : null}
          {result ? (
            <WalletUiStatusAlert
              description={`Signature: ${ellipsify(result.signature, 10)}. The swap is submitted; balances update once the network confirms it.`}
              status="success"
              title="Swap sent"
            />
          ) : null}
        </Card.Body>
      </Card>

      <Text className="w-full text-center text-xs text-neutral-500 dark:text-neutral-400">
        Routes and quotes by Jupiter. SeekerScope never takes custody of your funds.
      </Text>
    </ShellUiPage>
  )
}
