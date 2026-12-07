import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { address } from '@solana/kit'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useLocalSearchParams } from 'expo-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'

import { TOKEN_CATALOG, catalogByMint } from '@/features/catalog/token-catalog'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { formatBaseUnitsIdId, thousandsSeparatorRisk } from '@/features/core/util/parse-amount'
import { useCatalogMarkets, useTokenPrices } from '@/features/markets/data-access/use-coingecko'
import { MarketsUiPriceChart } from '@/features/markets/ui/markets-ui-price-chart'
import { formatTokenAmount, formatUsd } from '@/features/markets/util/format'
import { useLanguage } from '@/features/shell/data-access/i18n'
import { ShellUiGradientButton } from '@/features/shell/ui/shell-ui-gradient-button'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { SOL_TOKEN, SWAP_TOKENS, type SwapToken } from '@/features/swap/data-access/jupiter-client'
import { useJupiterQuote } from '@/features/swap/data-access/use-jupiter-quote'
import { useMintDecimals } from '@/features/swap/data-access/use-mint-decimals'
import { formatBaseUnits, parseAmountToBaseUnits } from '@/features/swap/util/amount'
import { decimalsGuardStatus, hasDecimalsMismatch } from '@/features/swap/util/decimals-guard'
import { executeJupiterSwap } from '@/features/swap/util/execute-jupiter-swap'
import { isHighPriceImpact, priceImpactPercent } from '@/features/swap/util/price-impact'
import { formatQuoteAmount, formatQuoteRate, quoteRateValue } from '@/features/swap/util/quote-rate'
import { compareQuoteToReferencePrices } from '@/features/swap/util/quote-value-check'
import { classifySwapError, isSolAmountAboveBalance } from '@/features/swap/util/swap-error-message'
import { enforcedMinimumOut } from '@/features/swap/util/swap-expectation'
import { resolveTokenIdentity } from '@/features/swap/util/resolve-token-identity'
import { useGetBalance } from '@/features/wallet/data-access/use-get-balance'
import { useGetTokenAccounts } from '@/features/wallet/data-access/use-get-token-accounts'
import { useWalletFeedbackToasts } from '@/features/wallet/data-access/use-wallet-feedback-toasts'
import {
  $walletFeedbackState,
  beginTrackedWalletAttempt,
  isTrackedWalletAttemptCurrent,
  settleTrackedWalletAttempt,
} from '@/features/wallet/data-access/wallet-feedback-store'
import { CARD_CLASS } from '@/features/wallet/wallet-feature-portfolio'
import { WalletUiGradientConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { WalletUiStatusAlert } from '@/features/wallet/ui/wallet-ui-status-alert'
import { WalletUiTokenIcon } from '@/features/wallet/ui/wallet-ui-token-icon'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { classifyWalletError } from '@/features/wallet/util/wallet-feedback'
import { LAMPORTS_PER_SOL } from '@/features/wallet/wallet-feature-balance'

const SLIPPAGE_OPTIONS = [
  { bps: 50, label: '0.5%' },
  { bps: 100, label: '1%' },
  { bps: 300, label: '3%' },
] as const

// Inner box inside the single swap card, demo style: a step lighter than
// the card itself, 20px radius.
const BOX_CLASS = 'gap-2.5 rounded-[20px] bg-neutral-100 p-[15px] dark:bg-[#16262A]'

// Placeholder address so the balance hooks can run before a wallet is
// connected; their results are only shown once an account exists.
const NO_ACCOUNT_ADDRESS = address('11111111111111111111111111111111')

function TokenPill({ imageUrl, onPress, token }: { imageUrl?: string; onPress: () => void; token: SwapToken }) {
  return (
    <Pressable
      accessibilityRole="button"
      className="flex-row items-center gap-2 self-start rounded-full bg-neutral-200 py-[5px] pl-[5px] pr-[13px] dark:bg-[#1B2E33]"
      onPress={onPress}
    >
      <WalletUiTokenIcon imageUrl={imageUrl} label={token.symbol} size={34} />
      <Text className="text-[15px] font-extrabold text-neutral-900 dark:text-white">{token.symbol}</Text>
      <Ionicons color="#9CA3AF" name="chevron-down" size={16} />
    </Pressable>
  )
}

function GradientChip({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress}>
      <View className="overflow-hidden rounded-full">
        <Svg height="100%" width="100%" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
          <Defs>
            <LinearGradient id="slippageGradient" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#12B5C9" />
              <Stop offset="0.42" stopColor="#12B5C9" />
              <Stop offset="1" stopColor="#34E3C0" />
            </LinearGradient>
          </Defs>
          <Rect fill="url(#slippageGradient)" height="100%" width="100%" x="0" y="0" />
        </Svg>
        <Text className="px-4 py-[11px] text-[13.5px] font-extrabold text-[#0A0F0C]">{label}</Text>
      </View>
    </Pressable>
  )
}

function DetailRow({ label, value, valueClassName }: { label: string; value: string; valueClassName?: string }) {
  return (
    <View className="flex-row items-center justify-between py-[5px]">
      <Text className="text-[13.5px] text-neutral-500 dark:text-[#A1A1AB]">{label}</Text>
      <Text className={valueClassName ?? 'text-[13.5px] font-bold text-neutral-900 dark:text-white'}>{value}</Text>
    </View>
  )
}

type PickerTarget = 'input' | 'output'

export function SwapFeatureEntry() {
  const { t } = useLanguage()
  const wallet = useMobileWallet()
  const { client, cluster } = useAppCluster()
  const { account, connect } = wallet
  // A deep link may carry a symbol parameter, but it is deliberately
  // not read: the URL is attacker-controlled, so the display identity
  // of a linked mint is resolved from the app's own catalog instead
  // (see resolve-token-identity). Reading it here once let a link pair
  // any foreign mint with symbol=USDC and have the app render "USDC".
  const params = useLocalSearchParams<{ mint?: string; side?: string }>()

  const [inputToken, setInputToken] = useState<SwapToken>(SOL_TOKEN)
  const [outputToken, setOutputToken] = useState<SwapToken>(SWAP_TOKENS[1])
  const [customToken, setCustomToken] = useState<SwapToken | undefined>(undefined)
  const [pendingMint, setPendingMint] = useState<{ mint: string; side: 'in' | 'out' } | undefined>(undefined)
  // A deep-linked mint whose decimals could not be read leaves
  // this note behind when its pending state settles (see the
  // error adjustment below); it renders in the pending mint's
  // place and clears with the next selection change, like the
  // swap outcome it sits next to.
  const [linkMintError, setLinkMintError] = useState(false)
  const [amountText, setAmountText] = useState('')
  const [slippageBps, setSlippageBps] = useState<number>(50)
  const [isSwapping, setIsSwapping] = useState(false)
  const [result, setResult] = useState<{ signature: string } | undefined>(undefined)
  const [swapError, setSwapError] = useState<string | undefined>(undefined)
  // Wallet-attempt feedback (v1.3.7): the swap's signing outcome is
  // toasted exactly once; if the wallet app swallows the result, the
  // foreground watcher reports the attempt and this subscription
  // releases the swap button again.
  const showWalletFeedback = useWalletFeedbackToasts()
  const feedbackState = useStore($walletFeedbackState)
  const swapAttemptRef = useRef<string | undefined>(undefined)

  useEffect(() => {
    const attemptId = swapAttemptRef.current
    if (attemptId && !feedbackState.pending[attemptId]) {
      swapAttemptRef.current = undefined
      setIsSwapping(false)
    }
  }, [feedbackState])

  // Whether the attempt a swap continuation belongs to is still
  // the screen's live one (finding N65). The release above assumes
  // the swallowed promise is dead; it is not guaranteed to be, and
  // a late settle used to write its banner over a newer attempt
  // and re-enable the button mid-flight through the finally below.
  // A continuation whose attempt was released — or replaced — drops
  // its screen writes; its settle call still runs and returns no
  // second toast, so the one-report-per-attempt guarantee holds.
  const isCurrentSwapAttempt = (attemptId: string) => isTrackedWalletAttemptCurrent(attemptId, swapAttemptRef.current)
  const [pickerTarget, setPickerTarget] = useState<PickerTarget | undefined>(undefined)

  const effectiveOutput = customToken ?? outputToken
  const isMainnet = cluster.id === 'solana:mainnet'

  // Balances and prices for the two cards. Balance hooks always run (with a
  // placeholder address while disconnected); values render only with an
  // account connected.
  const solBalance = useGetBalance(account?.address ?? NO_ACCOUNT_ADDRESS)
  const tokenAccounts = useGetTokenAccounts(account?.address ?? NO_ACCOUNT_ADDRESS)
  const prices = useTokenPrices([inputToken.mint, effectiveOutput.mint])
  const tokenImages = useCatalogMarkets()

  const balanceOf = (token: SwapToken): number | undefined => {
    if (!account) {
      return undefined
    }
    if (token.mint === SOL_TOKEN.mint) {
      return solBalance.data ? Number(solBalance.data.value) / Number(LAMPORTS_PER_SOL) : undefined
    }
    if (!tokenAccounts.data) {
      return undefined
    }
    return tokenAccounts.data.find((holding) => holding.mint === token.mint)?.amount ?? 0
  }

  const inputBalance = balanceOf(inputToken)
  const outputBalance = balanceOf(effectiveOutput)
  const inputPrice = prices.data?.prices[inputToken.mint]?.usd
  const outputPrice = prices.data?.prices[effectiveOutput.mint]?.usd
  const amountNumber = amountText.trim() === '' ? 0 : Number(amountText)
  const inputFiat = inputPrice !== undefined && Number.isFinite(amountNumber) ? amountNumber * inputPrice : undefined

  // The token picker offers the whole shared catalog, not just the six
  // quick tokens: both token chips (pay and receive) open it, picking a
  // token replaces that side of the pair and the quote recalculates, and
  // picking the token that already sits on the other side flips the pair
  // (handled in selectInput/selectOutput below).
  const pickerOptions = useMemo(() => {
    const seen = new Set<string>()
    const list: SwapToken[] = []
    const push = (token: SwapToken) => {
      if (!seen.has(token.mint)) {
        seen.add(token.mint)
        list.push(token)
      }
    }
    for (const token of SWAP_TOKENS) {
      push(token)
    }
    for (const entry of TOKEN_CATALOG) {
      push({ decimals: entry.decimals, mint: entry.mint, name: entry.name, symbol: entry.symbol })
    }
    if (customToken) {
      push(customToken)
    }
    return list
  }, [customToken])

  // A token arriving from a Markets row starts as a pending mint; once
  // its decimals are read from the mint account it becomes a swap token.
  // Rows from the catalog, stocks, commodities and trending lists target
  // the receive side (side 'out', the default: buy this token). Rows from
  // the Asset holdings list target the pay side (side 'in': sell this
  // asset), with the receive side defaulting to USDC — or to SOL when the
  // asset being sold is USDC itself.
  const mintDecimals = useMintDecimals(client, pendingMint?.mint)
  // On-chain decimals of the SELECTED input token (finding N17). The
  // amount below is parsed with inputToken.decimals, which for picker
  // tokens come from the catalog — data that has already been wrong
  // once (AMDX: 18 in the catalog, 8 on-chain, a 10^10 scaling of the
  // debit that no downstream anchor could see, because every figure
  // on this screen derives from the same number). When the mint
  // account's own decimals are known and disagree, the swap stops:
  // no quote is requested (the gate on quoteParams below), the Swap
  // button stays disabled for lack of a quote, onSwap refuses, and a
  // visible alert explains — the screen never silently re-scales the
  // user's typed amount to the on-chain value either.
  const inputMintDecimals = useMintDecimals(client, inputToken.mint)
  const inputDecimalsMismatch = hasDecimalsMismatch(inputToken.decimals, inputMintDecimals.data)
  // The same guard on the receive side (finding N19): Estimated
  // received and Minimum received below are formatted with
  // effectiveOutput.decimals — the same catalog-sourced class of
  // value that was wrong for AMDX — so a wrong output entry would
  // mis-scale what the user reads as arriving while the debit side
  // stayed exact. The output mint's on-chain decimals are read too,
  // and a disagreement gates the quote, disables the button and
  // raises the same alert, naming the receive side.
  const outputMintDecimals = useMintDecimals(client, effectiveOutput.mint)
  const outputDecimalsMismatch = hasDecimalsMismatch(effectiveOutput.decimals, outputMintDecimals.data)
  // A FAILED decimals read is a stop of its own (finding N58): the
  // mismatch rule only fires on a successful disagreeing read, so an
  // errored query (data stuck at undefined) used to switch this
  // guard off invisibly — the quote flowed, the button lit, and no
  // banner admitted the on-chain check was not running. A failed
  // check now gates the quote, disables the button, refuses at
  // press time and raises its own alert, distinct from both the
  // mismatch stop and the still-loading state (which proceeds, as
  // before).
  const decimalsCheckFailed =
    decimalsGuardStatus({
      isError: inputMintDecimals.isError,
      onChainDecimals: inputMintDecimals.data,
      usedDecimals: inputToken.decimals,
    }) === 'failed' ||
    decimalsGuardStatus({
      isError: outputMintDecimals.isError,
      onChainDecimals: outputMintDecimals.data,
      usedDecimals: effectiveOutput.decimals,
    }) === 'failed'
  // The mismatch warning (title and per-side message) comes from the
  // dictionaries like every other label on this screen; the
  // templates carry {used} / {symbol} / {onChain} placeholders.
  const decimalsMismatchText = (side: 'pay' | 'receive', token: SwapToken, onChainDecimals: number): string =>
    t(side === 'pay' ? 'swap.decimalsMismatchPay' : 'swap.decimalsMismatchReceive')
      .replace('{used}', String(token.decimals))
      .replace('{symbol}', token.symbol)
      .replace('{onChain}', String(onChainDecimals))
  // The deep-link params become a pending mint by adjusting state
  // during render — the React pattern for state that follows props —
  // not in an effect (finding N46): the effect copy ran only after
  // commit, so the screen painted one frame with the previous pair,
  // and setState in an effect is a cascading-render hazard besides.
  // The previous params are remembered in state so the same link
  // does not re-arm the pending mint on every render.
  const [seenLink, setSeenLink] = useState<{ mint?: string; side?: string }>({ mint: undefined, side: undefined })
  if (params.mint !== seenLink.mint || params.side !== seenLink.side) {
    setSeenLink({ mint: params.mint, side: params.side })
    setLinkMintError(false)
    if (params.mint) {
      setPendingMint({ mint: params.mint, side: params.side === 'in' ? 'in' : 'out' })
    }
  }
  // Once the pending mint's decimals land, the token is applied by
  // the same render-phase adjustment: the pending mint clears in
  // the same pass, so the adjustment runs exactly once per mint.
  if (pendingMint && mintDecimals.data !== undefined) {
    // The name and symbol come from the resolved identity (catalog
    // entry, or the neutral truncated-address label for an unknown
    // mint) — never from the link that brought the mint here. The
    // quote below is requested by mint, so the identity the user
    // reads and the asset the quote is about cannot diverge.
    const identity = resolveTokenIdentity(pendingMint.mint)
    const token: SwapToken = {
      decimals: mintDecimals.data,
      mint: pendingMint.mint,
      name: identity.name,
      symbol: identity.symbol,
    }
    if (pendingMint.side === 'in') {
      setInputToken(token)
      setCustomToken(undefined)
      setOutputToken(token.mint === SWAP_TOKENS[1].mint ? SOL_TOKEN : SWAP_TOKENS[1])
    } else {
      setCustomToken(token)
    }
    setPendingMint(undefined)
  }
  // The error twin of that adjustment (Accio's deep-link probe):
  // a doubled ?mint=a&mint=b parameter arrives as an array, the
  // decimals query's address() throws on it, and the pending mint
  // used to stay armed forever under a hardcoded English sentence.
  // The rejection itself does not change — no token is applied and
  // the identity stays Unknown — but the pending state now settles
  // in the same render pass: it clears, and a localized note takes
  // its place until the next selection change retires it.
  if (pendingMint && mintDecimals.isError) {
    setPendingMint(undefined)
    setLinkMintError(true)
  }

  const amount = useMemo(() => parseAmountToBaseUnits(amountText, inputToken.decimals), [amountText, inputToken])
  // Confirmation-layer mitigation (Accio re-review of v1.3.7), same as
  // on Send: the parsed pay amount is shown formatted id-ID next to
  // the token symbol, and the dot-plus-three-digits shape ("1.000")
  // raises a non-blocking warning — the parser reads it as 1, an
  // Indonesian reader may have meant one thousand.
  const parsedAmountIdId = amount !== undefined ? formatBaseUnitsIdId(BigInt(amount), inputToken.decimals) : undefined
  const thousandsRisk = amount !== undefined ? thousandsSeparatorRisk(amountText) : undefined
  const quoteParams =
    amount &&
    !inputDecimalsMismatch &&
    !outputDecimalsMismatch &&
    !decimalsCheckFailed &&
    inputToken.mint !== effectiveOutput.mint
      ? { amount, inputMint: inputToken.mint, outputMint: effectiveOutput.mint, slippageBps }
      : undefined
  const quote = useJupiterQuote(quoteParams)
  // The same token on both sides (finding N49): the pickers can
  // never produce this pair — picking the other side's token flips
  // the pair instead — but a deep link can (a link naming the
  // current input mint with side=out lands it on both sides at
  // once). quoteParams above rightly refuses the pair, so no quote
  // is ever requested and the swap can only fail verification
  // downstream; but every banner below is gated on quoteParams, so
  // without an explanation of its own the state rendered as a
  // silent dead screen: two identical tokens, an empty output, a
  // disabled button, and no word about why. The alert under the
  // quote banners names the state instead.
  const sameTokenPair = inputToken.mint === effectiveOutput.mint

  // Any change to what is being swapped — the token selection or
  // the typed amount — retires the previous attempt's outcome
  // (finding N30): a stale "Swap failed" banner, or a stale success,
  // must not sit under a selection it does not describe. flip() has
  // always cleared both; every other change path now goes through
  // the same helper. The deep-link mint note clears here too, for
  // the same reason: it describes a mint the user has moved on
  // from.
  const clearSwapOutcome = () => {
    setResult(undefined)
    setSwapError(undefined)
    setLinkMintError(false)
  }

  // A manual selection also retires a pending deep-link mint
  // (finding N64): while the linked mint's decimals are still
  // loading, the settle adjustment above would otherwise apply
  // the linked token unconditionally the moment the read lands,
  // silently discarding whatever the user picked in the meantime.
  // Every selection path disarms it, so a pick made during the
  // read is the pair the screen keeps; a pending mint nobody
  // interfered with still applies exactly as before. Typing an
  // amount does NOT disarm it — preparing an amount for the
  // linked token is not a change of mind about the token.
  const disarmPendingMint = () => {
    setPendingMint(undefined)
  }

  const flip = () => {
    setInputToken(effectiveOutput)
    setOutputToken(inputToken)
    setCustomToken(undefined)
    disarmPendingMint()
    clearSwapOutcome()
  }

  const selectOutput = (token: SwapToken) => {
    clearSwapOutcome()
    disarmPendingMint()
    setCustomToken(undefined)
    setOutputToken(token)
    if (token.mint === inputToken.mint) {
      setInputToken(effectiveOutput.mint === token.mint ? SOL_TOKEN : effectiveOutput)
    }
  }

  const selectInput = (token: SwapToken) => {
    clearSwapOutcome()
    disarmPendingMint()
    setInputToken(token)
    if (token.mint === effectiveOutput.mint) {
      setCustomToken(undefined)
      setOutputToken(inputToken)
    }
  }

  const onPickToken = (token: SwapToken) => {
    // Cleared here as well as in selectInput/selectOutput: the
    // custom-token paths below set tokens directly (or, for the
    // already-selected custom output, change nothing at all), and a
    // pick in the picker is a selection change either way (N30).
    clearSwapOutcome()
    disarmPendingMint()
    if (pickerTarget === 'input') {
      if (customToken && token.mint === customToken.mint) {
        setInputToken(token)
        setCustomToken(undefined)
        setOutputToken(SWAP_TOKENS[1].mint === token.mint ? SOL_TOKEN : SWAP_TOKENS[1])
      } else {
        selectInput(token)
      }
    } else if (pickerTarget === 'output') {
      if (customToken && token.mint === customToken.mint) {
        // Already the custom output token; nothing to change.
      } else {
        selectOutput(token)
      }
    }
    setPickerTarget(undefined)
  }

  // Every keystroke in the amount field is a change to what is
  // being swapped, so it retires the previous outcome too (N30) —
  // the field no longer binds setAmountText directly.
  const onAmountTextChange = (text: string) => {
    setAmountText(text)
    clearSwapOutcome()
  }

  const onMax = () => {
    if (inputBalance === undefined) {
      return
    }
    // Leave a small SOL reserve behind for the network fee.
    const reserve = inputToken.mint === SOL_TOKEN.mint ? 0.005 : 0
    const usable = Math.max(0, inputBalance - reserve)
    onAmountTextChange(
      usable.toLocaleString('en-US', { maximumFractionDigits: inputToken.decimals, useGrouping: false }),
    )
  }

  const onSwap = async () => {
    // The decimals guard re-checks at press time (findings N17 +
    // N19, both sides): the quote gate above already withholds the
    // quote while a mismatch stands, and these refusals cover any
    // state in which a stale quote is still on screen when the
    // on-chain decimals land.
    if (inputDecimalsMismatch && inputMintDecimals.data !== undefined) {
      setSwapError(decimalsMismatchText('pay', inputToken, inputMintDecimals.data))
      return
    }
    if (outputDecimalsMismatch && outputMintDecimals.data !== undefined) {
      setSwapError(decimalsMismatchText('receive', effectiveOutput, outputMintDecimals.data))
      return
    }
    // The failed-read stop re-checks at press time too (finding
    // N58): a quote still on screen from before the read failed
    // must not carry the swap past a check that is not running.
    if (decimalsCheckFailed) {
      setSwapError(t('swap.decimalsCheckFailed'))
      return
    }
    // Pre-flight balance refusal (finding N29): when the input is
    // native SOL and the balance this screen already knows cannot
    // cover the typed amount, building the transaction can only die
    // inside the SDK with the fee-payer-missing error — refuse here
    // with the plain insufficient-SOL sentence instead. An unknown
    // balance never blocks; the old flow runs.
    if (
      account &&
      amount &&
      inputToken.mint === SOL_TOKEN.mint &&
      isSolAmountAboveBalance(BigInt(amount), solBalance.data?.value)
    ) {
      setSwapError(t('swap.insufficientSol'))
      return
    }
    if (!account || !quote.data || !amount) {
      return
    }
    setIsSwapping(true)
    setSwapError(undefined)
    setResult(undefined)
    const attemptId = beginTrackedWalletAttempt('signTransaction')
    swapAttemptRef.current = attemptId
    try {
      const signature = await executeJupiterSwap({
        account,
        client,
        // The amount parsed from the user's own typing is the
        // authoritative anchor for the pre-signing verification
        // (finding N9), together with the slippage picked here and
        // the mints of the tokens selected on this screen (finding
        // N13) — a quote for any other amount or pair is rejected
        // before the swap transaction is fetched.
        expectedInAmount: BigInt(amount),
        expectedInputMint: inputToken.mint,
        expectedOutputMint: effectiveOutput.mint,
        quote: quote.data,
        signAndSendTransactions: wallet.signAndSendTransactions,
        slippageBps,
      })
      if (isCurrentSwapAttempt(attemptId)) {
        setResult({ signature })
      }
      const plan = settleTrackedWalletAttempt(attemptId, { detail: signature, status: 'success' })
      if (plan) {
        showWalletFeedback(plan)
      }
    } catch (error) {
      // The banner and the toast speak the same plain, localized
      // sentence (finding N29): the raw SDK error text — error codes,
      // npx decode instructions — never reaches the user. Whether the
      // user canceled stays with classifyWalletError, unchanged.
      const errorText = t(
        classifySwapError(error) === 'insufficientSol' ? 'swap.insufficientSol' : 'swap.failedGeneric',
      )
      if (isCurrentSwapAttempt(attemptId)) {
        setSwapError(errorText)
      }
      const plan = settleTrackedWalletAttempt(
        attemptId,
        classifyWalletError(error) === 'canceled'
          ? { status: 'canceled' }
          : { errorMessage: errorText, status: 'error' },
      )
      if (plan) {
        showWalletFeedback(plan)
      }
    } finally {
      // Only the live attempt releases the button (finding N65):
      // a released attempt's late finally must not re-enable it
      // while a newer attempt is still waiting on the wallet. The
      // check is the ref alone — by the time this runs, the
      // handler's own settle has already taken the attempt out of
      // pending either way.
      if (swapAttemptRef.current === attemptId) {
        setIsSwapping(false)
      }
    }
  }

  // Reference-value witness (finding N22): value both sides of the
  // quote at the independent CoinGecko prices the screen already
  // holds. A gross shortfall raises a visible warning naming both
  // values — the swap is NOT blocked; feeds lag and thin tokens
  // spread wide, so the decision stays with the user, informed.
  const quoteValueCheck = quote.data
    ? compareQuoteToReferencePrices({
        inAmount: quote.data.inAmount,
        inputDecimals: inputToken.decimals,
        inputPriceUsd: inputPrice,
        outAmount: quote.data.outAmount,
        outputDecimals: effectiveOutput.decimals,
        outputPriceUsd: outputPrice,
      })
    : undefined
  // priceImpactPct is a FRACTION (finding N23): convert once, here,
  // through the pure helper — the raw value printed as a percent
  // understated a 70.1% impact as "0.701%" and the > 3 warning could
  // only fire above 300%.
  const priceImpact = quote.data ? priceImpactPercent(quote.data.priceImpactPct) : undefined
  // The Route row names only the pair the user picked (finding
  // N59): it used to append the route steps' labels straight from
  // the quote response — unbounded, unfiltered server text (a
  // 3,044-character label, RTL-override characters, even a
  // non-string rendering as [object Object]) printed on the
  // confirmation panel, the one screen whose text must be the
  // app's own. No provider name takes their place either: the
  // user's rule keeps provider names out of the UI entirely.
  const routeText = `${inputToken.symbol} → ${effectiveOutput.symbol}`
  // The rate, the fiat caption and the receive figure all derive
  // from the quote's RAW base units (finding N35): the rate used to
  // divide two formatBaseUnits display strings, and that formatter
  // truncates at 6 fraction digits, so a sub-millionth input made
  // the divisor "0" and the panel printed an infinite rate over a
  // valid quote. See util/quote-rate for the pinned behaviour.
  const outputAmountText = quote.data ? formatQuoteAmount(quote.data.outAmount, effectiveOutput.decimals) : '0'
  const outputFiat =
    outputPrice !== undefined && quote.data
      ? (Number(quote.data.outAmount) / 10 ** effectiveOutput.decimals) * outputPrice
      : undefined
  const rateValue = quote.data
    ? quoteRateValue({
        inAmount: quote.data.inAmount,
        inputDecimals: inputToken.decimals,
        outAmount: quote.data.outAmount,
        outputDecimals: effectiveOutput.decimals,
      })
    : undefined
  const rateText =
    rateValue !== undefined
      ? `1 ${inputToken.symbol} = ${formatQuoteRate(rateValue)} ${effectiveOutput.symbol}`
      : undefined
  // A quote that pays nothing is not actionable (finding N57): the
  // swap button stays disabled for a zero (or unreadable) output
  // amount, so the dead quote is visible as a dead button instead of
  // a path into a swap that can only credit nothing.
  const hasUsableQuote = quote.data !== undefined && Number(quote.data.outAmount) > 0

  const balanceText = (balance: number | undefined, token: SwapToken) =>
    `${t('swap.balance')} ${balance !== undefined ? `${formatTokenAmount(balance)} ${token.symbol}` : '—'}`

  return (
    <ShellUiPage safeTop>
      <View className="w-full px-0.5">
        <Text className="text-[22px] font-extrabold text-neutral-900 dark:text-white">{t('swap.title')}</Text>
      </View>

      {pickerTarget ? (
        <View className={`w-full gap-3 p-5 ${CARD_CLASS}`}>
          <View className="flex-row items-center justify-between">
            <Text className="text-base font-extrabold text-neutral-900 dark:text-white">{t('swap.selectToken')}</Text>
            <Pressable accessibilityRole="button" onPress={() => setPickerTarget(undefined)}>
              <Ionicons color="#9CA3AF" name="close" size={22} />
            </Pressable>
          </View>
          {pickerOptions.map((token) => {
            const isSelected =
              pickerTarget === 'input' ? token.mint === inputToken.mint : token.mint === effectiveOutput.mint
            return (
              <Pressable
                accessibilityRole="button"
                className="flex-row items-center gap-3"
                key={token.mint}
                onPress={() => onPickToken(token)}
              >
                <WalletUiTokenIcon imageUrl={tokenImages.data?.[token.mint]?.imageUrl} label={token.symbol} size={32} />
                <View className="flex-1">
                  <Text className="text-base font-extrabold text-neutral-900 dark:text-white">{token.symbol}</Text>
                  <Text className="text-sm text-neutral-500 dark:text-[#A1A1AB]">{token.name}</Text>
                </View>
                {isSelected ? <Ionicons color="#34E3C0" name="checkmark-circle" size={22} /> : null}
              </Pressable>
            )
          })}
        </View>
      ) : null}

      <View className={`w-full p-[18px] ${CARD_CLASS}`}>
        <View className="relative w-full">
          <View className={`w-full ${BOX_CLASS}`}>
            <View className="flex-row items-center justify-between">
              <Text className="text-xs font-bold text-neutral-500 dark:text-[#A1A1AB]">{t('swap.youPay')}</Text>
              <View className="flex-row items-center gap-2">
                <Text className="text-xs text-neutral-500 dark:text-[#A1A1AB]">
                  {balanceText(inputBalance, inputToken)}
                </Text>
                {account ? (
                  <Pressable accessibilityRole="button" onPress={onMax}>
                    <Text className="text-xs font-extrabold text-[#12B5C9]">{t('swap.max')}</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
            <View className="flex-row items-center gap-3">
              <TokenPill
                imageUrl={tokenImages.data?.[inputToken.mint]?.imageUrl}
                onPress={() => setPickerTarget('input')}
                token={inputToken}
              />
              <TextInput
                autoCapitalize="none"
                autoCorrect={false}
                className="flex-1 py-1 text-right text-[27px] font-extrabold text-neutral-900 dark:text-white"
                keyboardType="decimal-pad"
                onChangeText={onAmountTextChange}
                placeholder="0.0"
                placeholderTextColor="#52525B"
                value={amountText}
              />
            </View>
            {inputPrice !== undefined ? (
              <Text className="text-right text-xs text-neutral-500 dark:text-[#A1A1AB]">
                ≈ {formatUsd(inputFiat ?? 0)}
              </Text>
            ) : null}
            {parsedAmountIdId !== undefined ? (
              <Text className="text-right text-xs font-semibold text-neutral-500 dark:text-[#A1A1AB]">
                = {parsedAmountIdId} {inputToken.symbol}
              </Text>
            ) : null}
            {thousandsRisk !== undefined && parsedAmountIdId !== undefined ? (
              <Text className="text-right text-xs font-semibold leading-relaxed text-amber-600 dark:text-[#F5C15C]">
                {t('amount.thousandsWarning')
                  .replace('{exec}', `${parsedAmountIdId} ${inputToken.symbol}`)
                  .replace('{plain}', thousandsRisk)}
              </Text>
            ) : null}
          </View>

          <View className={`mt-3.5 w-full ${BOX_CLASS}`}>
            <View className="flex-row items-center justify-between">
              <Text className="text-xs font-bold text-neutral-500 dark:text-[#A1A1AB]">
                {t('swap.youReceiveEstimated')}
              </Text>
              <Text className="text-xs text-neutral-500 dark:text-[#A1A1AB]">
                {balanceText(outputBalance, effectiveOutput)}
              </Text>
            </View>
            <View className="flex-row items-center gap-3">
              <TokenPill
                imageUrl={tokenImages.data?.[effectiveOutput.mint]?.imageUrl}
                onPress={() => setPickerTarget('output')}
                token={effectiveOutput}
              />
              <Text className="flex-1 py-1 text-right text-[27px] font-extrabold text-neutral-900 dark:text-white">
                {outputAmountText}
              </Text>
            </View>
            {customToken ? (
              <View className="flex-row items-center gap-2">
                <Text className="flex-1 text-xs text-neutral-500 dark:text-[#A1A1AB]">
                  {ellipsify(customToken.mint, 8)}
                </Text>
                <Pressable accessibilityRole="button" onPress={() => setCustomToken(undefined)}>
                  <Ionicons color="#9CA3AF" name="close-circle-outline" size={20} />
                </Pressable>
              </View>
            ) : null}
            {pendingMint ? (
              <Text className="text-sm text-neutral-500 dark:text-[#A1A1AB]">{t('swap.readingMintDecimals')}</Text>
            ) : linkMintError ? (
              <Text className="text-sm text-neutral-500 dark:text-[#A1A1AB]">{t('swap.mintUnreadable')}</Text>
            ) : null}
            {outputPrice !== undefined ? (
              <Text className="text-right text-xs text-neutral-500 dark:text-[#A1A1AB]">
                ≈ {formatUsd(outputFiat ?? 0)}
              </Text>
            ) : null}
          </View>

          <View
            className="absolute left-0 right-0 top-1/2 z-10 items-center"
            pointerEvents="box-none"
            style={{ transform: [{ translateY: -22 }] }}
          >
            <Pressable
              accessibilityRole="button"
              className="h-11 w-11 items-center justify-center rounded-[15px] border border-neutral-300 bg-neutral-100 dark:border-[#2C393D] dark:bg-[#1B2E33]"
              onPress={flip}
              style={{ elevation: 5 }}
            >
              <Ionicons color="#34E3C0" name="swap-vertical" size={19} />
            </Pressable>
          </View>
        </View>

        <View className="mt-3.5 w-full flex-row items-center gap-2">
          <Text className="mr-1 text-[13px] font-bold text-neutral-500 dark:text-[#A1A1AB]">{t('swap.slippage')}</Text>
          {SLIPPAGE_OPTIONS.map((option) =>
            option.bps === slippageBps ? (
              <GradientChip key={option.bps} label={option.label} onPress={() => setSlippageBps(option.bps)} />
            ) : (
              <Pressable
                accessibilityRole="button"
                className="min-h-[42px] items-center justify-center rounded-full border border-neutral-300 bg-neutral-100 px-4 dark:border-[rgba(255,255,255,0.12)] dark:bg-[#16262A]"
                key={option.bps}
                onPress={() => setSlippageBps(option.bps)}
              >
                <Text className="text-[13.5px] font-bold text-neutral-900 dark:text-white">{option.label}</Text>
              </Pressable>
            ),
          )}
        </View>

        {quoteParams && quote.isPending ? (
          <Text className="mt-3.5 w-full text-sm text-neutral-500 dark:text-[#A1A1AB]">{t('swap.fetchingRoute')}</Text>
        ) : null}
        {/* The no-route banner only earns its place when there is no
            usable quote at all (finding N34). The quote query refreshes
            every 20 seconds; one failed refresh leaves quote.data in
            place with the error set, and this banner used to render
            anyway — "no route" directly above the route panel and an
            active swap button executing that very quote. With data,
            the screen follows the stale idiom instead: the panel and
            the button keep working on the last quote (its minOut stays
            the floor, by design) and a small muted note says the
            refresh failed. */}
        {quoteParams && quote.isError && !quote.data ? (
          <View className="mt-3.5">
            <WalletUiStatusAlert
              description={t(
                classifySwapError(quote.error) === 'insufficientSol' ? 'swap.insufficientSol' : 'swap.failedGeneric',
              )}
              status="danger"
              title={t('swap.noRoute')}
            />
          </View>
        ) : null}
        {quoteParams && quote.isError && quote.data ? (
          <Text className="mt-3.5 w-full text-sm text-neutral-500 dark:text-[#A1A1AB]">{t('swap.quoteStale')}</Text>
        ) : null}
        {sameTokenPair ? (
          // Not gated on quoteParams (finding N49): that gate is
          // exactly what made this state silent — the pair it
          // refuses is the pair this alert explains.
          <View className="mt-3.5">
            <WalletUiStatusAlert description={t('swap.sameTokenHint')} status="danger" title={t('swap.sameToken')} />
          </View>
        ) : null}
        {inputDecimalsMismatch && inputMintDecimals.data !== undefined ? (
          <View className="mt-3.5">
            <WalletUiStatusAlert
              description={decimalsMismatchText('pay', inputToken, inputMintDecimals.data)}
              status="danger"
              title={t('swap.decimalsMismatchTitle')}
            />
          </View>
        ) : null}
        {outputDecimalsMismatch && outputMintDecimals.data !== undefined ? (
          <View className="mt-3.5">
            <WalletUiStatusAlert
              description={decimalsMismatchText('receive', effectiveOutput, outputMintDecimals.data)}
              status="danger"
              title={t('swap.decimalsMismatchTitle')}
            />
          </View>
        ) : null}
        {decimalsCheckFailed ? (
          <View className="mt-3.5">
            <WalletUiStatusAlert
              description={t('swap.decimalsCheckFailed')}
              status="danger"
              title={t('swap.decimalsCheckFailedTitle')}
            />
          </View>
        ) : null}
        {quote.data ? (
          <View className={`mt-3.5 w-full ${BOX_CLASS}`}>
            {rateText ? <DetailRow label={t('swap.rate')} value={rateText} /> : null}
            {/* You pay sits next to you receive in the confirmation
                details (finding N9): before this round the panel only
                showed what arrives, never the parsed amount leaving —
                the same amount the verification is anchored to. */}
            {amount ? (
              <DetailRow
                label={t('swap.youPay')}
                value={`${formatBaseUnits(amount, inputToken.decimals)} ${inputToken.symbol}`}
              />
            ) : null}
            <DetailRow
              label={t('swap.estimatedReceived')}
              value={`${formatQuoteAmount(quote.data.outAmount, effectiveOutput.decimals)} ${effectiveOutput.symbol}`}
            />
            {/* Minimum received prints the bound the verification
                actually enforces (enforcedMinimumOut: the stricter of
                the server threshold and the user's own slippage bound
                — the very value buildSwapExpectation stores), not the
                raw server threshold, which understated the enforced
                minimum whenever the user's bound was stricter. The
                panel cannot call buildSwapExpectation itself: it
                throws on an anchor mismatch, and that throw belongs
                to the execute path, so the row derives the same value
                through the shared pure function instead. */}
            <DetailRow
              label={t('swap.minimumReceived')}
              value={`${formatQuoteAmount(enforcedMinimumOut(quote.data, slippageBps).toString(), effectiveOutput.decimals)} ${effectiveOutput.symbol}`}
            />
            <DetailRow
              label={t('swap.priceImpact')}
              value={priceImpact !== undefined ? `${priceImpact.toFixed(3)}%` : t('swap.priceImpactUnknown')}
              valueClassName={isHighPriceImpact(priceImpact) ? 'text-[13.5px] font-bold text-[#F59E0B]' : undefined}
            />
            <DetailRow label={t('swap.route')} value={routeText} />
            {/* No fee figure is printed (finding N59 rider): the row
                used to carry a fixed fee constant, but the built
                transaction sets its own compute budget and priority
                fee (dynamicComputeUnitLimit), so the real fee is
                only known once the transaction exists — after this
                panel. A constant here understated it and pretended
                a precision the screen does not have; the row states
                the honest fact instead. */}
            <DetailRow label={t('swap.networkFee')} value={t('swap.networkFeeValue')} />
            {isHighPriceImpact(priceImpact) ? (
              <WalletUiStatusAlert
                description={t('swap.highImpactDesc')}
                status="danger"
                title={t('swap.highImpactTitle')}
              />
            ) : null}
            {quoteValueCheck?.warns ? (
              <WalletUiStatusAlert
                description={t('swap.quoteValueWarning')
                  .replace('{quoteValue}', formatUsd(quoteValueCheck.outputValueUsd))
                  .replace('{referenceValue}', formatUsd(quoteValueCheck.inputValueUsd))}
                status="danger"
                title={t('swap.quoteValueWarningTitle')}
              />
            ) : null}
          </View>
        ) : null}

        <View className="mt-4">
          {account ? (
            <ShellUiGradientButton
              disabled={!hasUsableQuote || decimalsCheckFailed || !isMainnet || isSwapping}
              onPress={onSwap}
            >
              {isSwapping
                ? t('swap.waitingWallet')
                : t('swap.swapButton')
                    .replace('{input}', inputToken.symbol)
                    .replace('{output}', effectiveOutput.symbol)}
            </ShellUiGradientButton>
          ) : (
            <WalletUiGradientConnectButton connect={connect}>{t('swap.connectWallet')}</WalletUiGradientConnectButton>
          )}
        </View>

        {swapError ? (
          <View className="mt-3">
            <WalletUiStatusAlert description={swapError} status="danger" title={t('swap.failedTitle')} />
          </View>
        ) : null}
        {result ? (
          <View className="mt-3">
            <WalletUiStatusAlert
              description={t('swap.sentDesc').replace('{sig}', ellipsify(result.signature, 10))}
              status="success"
              title={t('swap.sentTitle')}
            />
          </View>
        ) : null}
      </View>

      {tokenImages.data?.[effectiveOutput.mint]?.sparkline7d ? (
        <View className={`w-full p-[18px] ${CARD_CLASS}`}>
          <MarketsUiPriceChart
            coinId={catalogByMint(effectiveOutput.mint)?.coingeckoId}
            height={72}
            priceLabel={outputPrice !== undefined ? formatUsd(outputPrice) : undefined}
            sparkline7d={tokenImages.data[effectiveOutput.mint]?.sparkline7d}
            symbol={effectiveOutput.symbol}
          />
        </View>
      ) : null}

      <Text className="w-full px-0.5 text-xs leading-relaxed text-neutral-400 dark:text-[#6D6D77]">
        {t('swap.neverCustody')}
      </Text>
    </ShellUiPage>
  )
}
