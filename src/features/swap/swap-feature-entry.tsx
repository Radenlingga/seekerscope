import Ionicons from '@expo/vector-icons/Ionicons'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useLocalSearchParams } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiGradientButton } from '@/features/shell/ui/shell-ui-gradient-button'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { SOL_TOKEN, SWAP_TOKENS, type SwapToken } from '@/features/swap/data-access/jupiter-client'
import { useJupiterQuote } from '@/features/swap/data-access/use-jupiter-quote'
import { useMintDecimals } from '@/features/swap/data-access/use-mint-decimals'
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
                ? 'rounded-full bg-[#9945FF] px-3 py-1.5'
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
  const params = useLocalSearchParams<{ mint?: string; symbol?: string }>()

  const [inputToken, setInputToken] = useState<SwapToken>(SOL_TOKEN)
  const [outputToken, setOutputToken] = useState<SwapToken>(SWAP_TOKENS[1])
  const [customToken, setCustomToken] = useState<SwapToken | undefined>(undefined)
  const [pendingMint, setPendingMint] = useState<{ mint: string; symbol: string } | undefined>(undefined)
  const [mintDraft, setMintDraft] = useState('')
  const [amountText, setAmountText] = useState('')
  const [slippageBps, setSlippageBps] = useState<number>(50)
  const [isSwapping, setIsSwapping] = useState(false)
  const [result, setResult] = useState<{ signature: string } | undefined>(undefined)
  const [swapError, setSwapError] = useState<string | undefined>(undefined)

  const effectiveOutput = customToken ?? outputToken
  const isMainnet = cluster.id === 'solana:mainnet'

  // A trending pool (or a pasted mint) arrives as a pending mint; once its
  // decimals are read from the mint account it becomes the output token.
  const mintDecimals = useMintDecimals(client, pendingMint?.mint)
  useEffect(() => {
    if (params.mint) {
      setPendingMint({ mint: params.mint, symbol: params.symbol ?? 'TOKEN' })
    }
  }, [params.mint, params.symbol])
  useEffect(() => {
    if (pendingMint && mintDecimals.data !== undefined) {
      setCustomToken({ decimals: mintDecimals.data, mint: pendingMint.mint, name: pendingMint.symbol, symbol: pendingMint.symbol })
      setPendingMint(undefined)
    }
  }, [pendingMint, mintDecimals.data])

  const amount = useMemo(() => parseAmountToBaseUnits(amountText, inputToken.decimals), [amountText, inputToken])
  const quoteParams =
    amount && inputToken.mint !== effectiveOutput.mint
      ? { amount, inputMint: inputToken.mint, outputMint: effectiveOutput.mint, slippageBps }
      : undefined
  const quote = useJupiterQuote(quoteParams)

  const flip = () => {
    setInputToken(effectiveOutput)
    setOutputToken(inputToken)
    setCustomToken(undefined)
    setResult(undefined)
    setSwapError(undefined)
  }

  const selectOutput = (token: SwapToken) => {
    setCustomToken(undefined)
    setOutputToken(token)
    if (token.mint === inputToken.mint) {
      setInputToken(effectiveOutput.mint === token.mint ? SOL_TOKEN : effectiveOutput)
    }
  }

  const selectInput = (token: SwapToken) => {
    setInputToken(token)
    if (token.mint === effectiveOutput.mint) {
      setCustomToken(undefined)
      setOutputToken(inputToken)
    }
  }

  const useCustomMint = () => {
    const mint = mintDraft.trim()
    if (mint.length >= 32) {
      setPendingMint({ mint, symbol: ellipsify(mint, 4) })
      setMintDraft('')
    }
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
          <TokenChips onSelect={selectInput} selected={inputToken} />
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
          <TokenChips onSelect={selectOutput} selected={effectiveOutput} />
          {customToken ? (
            <View className="flex-row items-center gap-2">
              <View className="rounded-full bg-[#9945FF] px-3 py-1.5">
                <Text className="text-sm font-bold text-white">{customToken.symbol}</Text>
              </View>
              <Text className="flex-1 text-xs text-neutral-500 dark:text-neutral-400">{ellipsify(customToken.mint, 8)}</Text>
              <Pressable accessibilityRole="button" onPress={() => setCustomToken(undefined)}>
                <Ionicons color={tintColor} name="close-circle-outline" size={20} />
              </Pressable>
            </View>
          ) : null}
          {pendingMint ? (
            <Text className="text-sm text-neutral-500 dark:text-neutral-400">
              {mintDecimals.isError ? 'That mint could not be read on this cluster.' : 'Reading token decimals from the mint account...'}
            </Text>
          ) : null}
          <Text className="text-base text-neutral-900 dark:text-white">
            {quote.data
              ? `≈ ${formatBaseUnits(quote.data.outAmount, effectiveOutput.decimals)} ${effectiveOutput.symbol}`
              : `0 ${effectiveOutput.symbol}`}
          </Text>

          <Text className="text-sm font-semibold text-neutral-900 dark:text-white">Trade any other token</Text>
          <View className="flex-row gap-2">
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              className="flex-1 rounded-xl border border-neutral-300 px-3 py-3 text-base text-neutral-900 dark:border-neutral-700 dark:text-white"
              onChangeText={setMintDraft}
              placeholder="Paste a token mint address"
              placeholderTextColor="#9CA3AF"
              value={mintDraft}
            />
            <Button isDisabled={mintDraft.trim().length < 32} onPress={useCustomMint} variant="primary">
              <Button.Label>Use</Button.Label>
            </Button>
          </View>

          <Text className="text-sm font-semibold text-neutral-900 dark:text-white">Slippage tolerance</Text>
          <View className="flex-row gap-2">
            {SLIPPAGE_OPTIONS.map((option) => {
              const isSelected = option.bps === slippageBps
              return (
                <Pressable
                  accessibilityRole="button"
                  className={
                    isSelected
                      ? 'rounded-full bg-[#9945FF] px-3 py-1.5'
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
                  {formatBaseUnits(quote.data.otherAmountThreshold, effectiveOutput.decimals)} {effectiveOutput.symbol}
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
            <ShellUiGradientButton
              disabled={!quote.data || !isMainnet || isSwapping}
              onPress={onSwap}
            >
              {isSwapping ? 'Waiting for wallet...' : `Swap ${inputToken.symbol} to ${effectiveOutput.symbol}`}
            </ShellUiGradientButton>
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
