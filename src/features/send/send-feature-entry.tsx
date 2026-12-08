import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { address } from '@solana/kit'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Clipboard from 'expo-clipboard'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { TOKEN_CATALOG, type CatalogCategory } from '@/features/catalog/token-catalog'
import {
  formatBaseUnitsIdId,
  parseAmountInputToBaseUnits,
  thousandsSeparatorRisk,
} from '@/features/core/util/parse-amount'
import { useCatalogMarkets } from '@/features/markets/data-access/use-coingecko'
import { formatTokenAmount, formatUsd } from '@/features/markets/util/format'
import { useLanguage, type TranslationKey } from '@/features/shell/data-access/i18n'
import { ShellUiGradientButton } from '@/features/shell/ui/shell-ui-gradient-button'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { formatBaseUnits } from '@/features/swap/util/amount'
import { useGetBalance } from '@/features/wallet/data-access/use-get-balance'
import { useGetTokenAccounts } from '@/features/wallet/data-access/use-get-token-accounts'
import { useWalletFeedbackToasts } from '@/features/wallet/data-access/use-wallet-feedback-toasts'
import {
  $walletFeedbackState,
  beginTrackedWalletAttempt,
  isTrackedWalletAttemptCurrent,
  settleTrackedWalletAttempt,
} from '@/features/wallet/data-access/wallet-feedback-store'
import { useWalletSendTransfer } from '@/features/wallet/data-access/use-wallet-send-transfer'
import { CARD_CLASS } from '@/features/wallet/wallet-feature-portfolio'
import { WalletConnectCard } from '@/features/wallet/wallet-feature-disconnected'
import { WalletUiStatusAlert } from '@/features/wallet/ui/wallet-ui-status-alert'
import { WalletUiTokenIcon } from '@/features/wallet/ui/wallet-ui-token-icon'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { checkSendAmount, isValidRecipient, maxSendableBaseUnits } from '@/features/wallet/util/send-validation'
import { friendlyWalletErrorKey } from '@/features/wallet/util/wallet-error-message'
import { classifyWalletError } from '@/features/wallet/util/wallet-feedback'
import { LAMPORTS_PER_SOL } from '@/features/wallet/wallet-feature-balance'

const MUTED = 'text-neutral-500 dark:text-[#A1A1AB]'
const FAINT = 'text-neutral-400 dark:text-[#6D6D77]'
// Reserve held back on SOL sends and by the MAX button: one base
// signature fee (5,000 lamports) plus a safety margin, so a max send
// never lands the wallet on exactly 0 lamports and still covers fee
// variation between estimation and signing (v1.3.7).
const SOL_FEE_RESERVE_LAMPORTS = 15_000n
const SOL_MINT = 'So11111111111111111111111111111111111111112'

interface SendTokenOption {
  balance: number
  balanceBaseUnits: bigint
  category?: CatalogCategory
  decimals: number
  held: boolean
  mint: string | null
  name: string
  priceUsd?: number
  symbol: string
}

const CATEGORY_LABELS: Record<CatalogCategory, TranslationKey> = {
  commodities: 'markets.commodities',
  crypto: 'markets.crypto',
  stocks: 'markets.stocks',
}

function toBaseUnits(uiAmount: number, decimals: number): bigint {
  if (!Number.isFinite(uiAmount) || uiAmount <= 0) {
    return 0n
  }
  return BigInt(Math.round(uiAmount * 10 ** decimals))
}

// Send screen: pick a token (wallet holdings first with real balances,
// then the full catalog with prices), enter a recipient and an amount,
// and send a real SOL or SPL transfer signed by the connected wallet.
// Validation runs against the live balances; catalog tokens with a zero
// balance are listed with the reason they cannot be sent.
export function SendFeatureEntry() {
  const { t } = useLanguage()
  const wallet = useMobileWallet()
  const { client } = useAppCluster()
  const { account, connect } = wallet

  const balance = useGetBalance(account?.address ?? address('11111111111111111111111111111111'))
  const tokenAccounts = useGetTokenAccounts(account?.address ?? address('11111111111111111111111111111111'))
  // Catalog prices and logos arrive in the single catalog-markets request;
  // the picker never fires per-mint calls for its 52 entries.
  const catalogMarkets = useCatalogMarkets()

  const [selectedKey, setSelectedKey] = useState<string>('SOL')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [recipient, setRecipient] = useState('')
  const [amountText, setAmountText] = useState('')
  const [result, setResult] = useState<string | undefined>(undefined)
  const [sendError, setSendError] = useState<string | undefined>(undefined)
  // Wallet-attempt feedback (v1.3.7): the send's signing outcome is
  // toasted exactly once, and if the wallet app swallows the result the
  // foreground watcher reports the attempt instead — sendInterrupted
  // then releases the button, which the still-pending mutation alone
  // would keep on "Waiting for wallet..." forever.
  const showWalletFeedback = useWalletFeedbackToasts()
  const feedbackState = useStore($walletFeedbackState)
  const sendAttemptRef = useRef<string | undefined>(undefined)
  const [sendInterrupted, setSendInterrupted] = useState(false)

  useEffect(() => {
    const attemptId = sendAttemptRef.current
    if (attemptId && !feedbackState.pending[attemptId]) {
      sendAttemptRef.current = undefined
      setSendInterrupted(true)
    }
  }, [feedbackState])

  // Whether the attempt a send continuation belongs to is still
  // the screen's live one (finding N65). The release above assumes
  // the swallowed promise is dead; it is not guaranteed to be, and
  // a late settle used to land its banner over a newer attempt and
  // clear the amount field over whatever the user had typed since.
  // A continuation whose attempt was released — or replaced —
  // drops its screen writes; its settle call still runs and
  // returns no second toast, so the one-report-per-attempt
  // guarantee holds.
  const isCurrentSendAttempt = (attemptId: string) => isTrackedWalletAttemptCurrent(attemptId, sendAttemptRef.current)

  const sendTransfer = useWalletSendTransfer({
    account: account ?? ({ address: address('11111111111111111111111111111111') } as never),
    client,
    getTransactionSigner: wallet.getTransactionSigner,
  })

  // Hoisted out of the memo (finding N46): the memo reads the
  // catalog prices through dynamic mint keys, for which the React
  // Compiler infers the whole query object as the dependency — a
  // manual `catalogMarkets.data` entry could not be preserved.
  // Closing over this plain value makes the inferred and declared
  // dependencies the same thing.
  const catalogData = catalogMarkets.data
  const options = useMemo<SendTokenOption[]>(() => {
    if (!account) {
      return []
    }
    const held: SendTokenOption[] = []
    const solAmount = balance.data ? Number(balance.data.value) / Number(LAMPORTS_PER_SOL) : 0
    held.push({
      balance: solAmount,
      balanceBaseUnits: balance.data ? BigInt(balance.data.value) : 0n,
      category: 'crypto',
      decimals: 9,
      held: true,
      mint: null,
      name: 'Solana',
      priceUsd: catalogData?.[SOL_MINT]?.priceUsd,
      symbol: 'SOL',
    })
    const heldMints = new Set<string>([SOL_MINT])
    for (const holding of tokenAccounts.data ?? []) {
      heldMints.add(holding.mint)
      const entry = TOKEN_CATALOG.find((item) => item.mint === holding.mint)
      held.push({
        balance: holding.amount,
        balanceBaseUnits: toBaseUnits(holding.amount, holding.decimals),
        category: entry?.category,
        decimals: holding.decimals,
        held: true,
        mint: holding.mint,
        name: entry?.name ?? ellipsify(holding.mint, 6),
        priceUsd: catalogData?.[holding.mint]?.priceUsd,
        symbol: entry?.symbol ?? ellipsify(holding.mint, 4),
      })
    }
    const catalogOnly = TOKEN_CATALOG.filter((entry) => !heldMints.has(entry.mint)).map<SendTokenOption>((entry) => ({
      balance: 0,
      balanceBaseUnits: 0n,
      category: entry.category,
      decimals: entry.decimals,
      held: false,
      mint: entry.mint,
      name: entry.name,
      priceUsd: catalogData?.[entry.mint]?.priceUsd,
      symbol: entry.symbol,
    }))
    return [...held, ...catalogOnly]
  }, [account, balance.data, tokenAccounts.data, catalogData])

  if (!account) {
    return (
      <ShellUiPage>
        <WalletConnectCard connect={connect} />
      </ShellUiPage>
    )
  }

  const selected = options.find((option) => (option.mint ?? 'SOL') === selectedKey) ?? options[0]
  const recipientValid = isValidRecipient(recipient)
  const amountCheck = selected
    ? checkSendAmount({
        amountText,
        balanceBaseUnits: selected.balanceBaseUnits,
        decimals: selected.decimals,
        feeReserveLamports: SOL_FEE_RESERVE_LAMPORTS,
        isSol: selected.mint === null,
      })
    : ({ ok: false, reason: 'empty' } as const)
  const amountErrorKey: TranslationKey | undefined =
    amountText.trim() === ''
      ? undefined
      : !amountCheck.ok
        ? amountCheck.reason === 'exceeds-balance' || amountCheck.reason === 'exceeds-spendable'
          ? 'send.errorExceeds'
          : amountCheck.reason === 'zero'
            ? 'send.errorZero'
            : 'send.errorInvalidAmount'
        : undefined
  const canSend =
    Boolean(selected?.held) && recipientValid && amountCheck.ok && (!sendTransfer.isPending || sendInterrupted)
  // Confirmation-layer mitigation (Accio re-review of v1.3.7): the
  // parsed amount is shown formatted id-ID next to the token symbol,
  // so the user judges the magnitude that will execute — not the raw
  // string typed. A raw "1.000" (dot + exactly three digits) also
  // raises a non-blocking warning, because an Indonesian reader may
  // have meant one thousand while the parser reads one.
  const parsedAmount = selected ? parseAmountInputToBaseUnits(amountText, selected.decimals) : undefined
  const thousandsRisk = parsedAmount !== undefined ? thousandsSeparatorRisk(amountText) : undefined
  const parsedAmountIdId =
    parsedAmount !== undefined && selected ? formatBaseUnitsIdId(BigInt(parsedAmount), selected.decimals) : undefined

  function handleMax() {
    if (!selected) {
      return
    }
    const max = maxSendableBaseUnits({
      balanceBaseUnits: selected.balanceBaseUnits,
      feeReserveLamports: SOL_FEE_RESERVE_LAMPORTS,
      isSol: selected.mint === null,
    })
    setAmountText(formatBaseUnits(max.toString(), selected.decimals, selected.decimals))
  }

  async function handlePaste() {
    const text = await Clipboard.getStringAsync()
    if (text) {
      setRecipient(text.trim())
    }
  }

  async function handleSend() {
    if (!selected || !amountCheck.ok || !recipientValid) {
      return
    }
    setResult(undefined)
    setSendError(undefined)
    setSendInterrupted(false)
    const attemptId = beginTrackedWalletAttempt('signTransaction')
    sendAttemptRef.current = attemptId
    // The amount text as it stood at press time (finding N65): a
    // success may clear the field only while it still holds this
    // exact text, never over an amount typed afterwards.
    const sentAmountText = amountText
    try {
      const signature = await sendTransfer.mutateAsync({
        amountBaseUnits: amountCheck.baseUnits,
        decimals: selected.decimals,
        mint: selected.mint,
        recipient: address(recipient.trim()),
      })
      if (isCurrentSendAttempt(attemptId)) {
        setResult(signature)
        setAmountText((current) => (current === sentAmountText ? '' : current))
      }
      void balance.refetch()
      void tokenAccounts.refetch()
      const plan = settleTrackedWalletAttempt(attemptId, { detail: signature, status: 'success' })
      if (plan) {
        showWalletFeedback(plan)
      }
    } catch (error) {
      // The shared friendly mapping (finding N39), the same shape as
      // the swap catch: a failed send speaks a plain localized
      // sentence on both surfaces, never the raw SDK text — a 0 SOL
      // sender used to get the fee-payer decode instructions here.
      const errorText = t(friendlyWalletErrorKey(error))
      if (isCurrentSendAttempt(attemptId)) {
        setSendError(errorText)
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
    }
  }

  function renderOption(option: SendTokenOption) {
    const key = option.mint ?? 'SOL'
    const isSelected = selected ? (selected.mint ?? 'SOL') === key : false
    const imageMint = option.mint ?? SOL_MINT
    return (
      <Pressable
        accessibilityRole="button"
        className="flex-row items-center gap-3 py-2"
        disabled={!option.held}
        key={key}
        onPress={() => {
          setSelectedKey(key)
          setPickerOpen(false)
          setResult(undefined)
          setSendError(undefined)
        }}
        style={{ opacity: option.held ? 1 : 0.55 }}
      >
        <WalletUiTokenIcon imageUrl={catalogMarkets.data?.[imageMint]?.imageUrl} label={option.symbol} size={36} />
        <View className="flex-1">
          <Text className="text-[15px] font-extrabold text-neutral-900 dark:text-white">{option.symbol}</Text>
          <Text className={`text-xs ${FAINT}`} numberOfLines={1}>
            {option.name}
            {option.priceUsd !== undefined ? ` · ${formatUsd(option.priceUsd, option.priceUsd < 0.01 ? 6 : 2)}` : ''}
          </Text>
        </View>
        <View className="items-end">
          <Text className="text-[13px] font-bold text-neutral-900 dark:text-white">
            {formatTokenAmount(option.balance)} {option.symbol}
          </Text>
          <Text className={`text-[11px] ${FAINT}`}>{option.held ? t('swap.balance') : t('send.noBalance')}</Text>
        </View>
        {isSelected ? <Ionicons color="#34E3C0" name="checkmark-circle" size={22} /> : null}
      </Pressable>
    )
  }

  const heldOptions = options.filter((option) => option.held)
  const catalogOptions = options.filter((option) => !option.held)
  const catalogGroups = (['crypto', 'stocks', 'commodities'] as CatalogCategory[])
    .map((category) => ({ category, rows: catalogOptions.filter((option) => option.category === category) }))
    .filter((group) => group.rows.length > 0)

  return (
    <ShellUiPage>
      <View className={`${CARD_CLASS} gap-4 p-5`}>
        <View className="gap-2">
          <Text className={`text-xs font-bold ${MUTED}`}>{t('send.token')}</Text>
          <Pressable
            accessibilityRole="button"
            className="flex-row items-center gap-3 rounded-[15px] bg-neutral-100 px-3.5 py-3 dark:bg-[#16262A]"
            onPress={() => setPickerOpen((open) => !open)}
          >
            {selected ? (
              <>
                <WalletUiTokenIcon
                  imageUrl={catalogMarkets.data?.[selected.mint ?? SOL_MINT]?.imageUrl}
                  label={selected.symbol}
                  size={34}
                />
                <View className="flex-1">
                  <Text className="text-[15px] font-extrabold text-neutral-900 dark:text-white">{selected.symbol}</Text>
                  <Text className={`text-xs ${FAINT}`}>
                    {t('swap.balance')} {formatTokenAmount(selected.balance)} {selected.symbol}
                  </Text>
                </View>
              </>
            ) : (
              <Text className={`flex-1 text-sm ${MUTED}`}>{t('send.loadingBalances')}</Text>
            )}
            <Ionicons color="#9CA3AF" name={pickerOpen ? 'chevron-up' : 'chevron-down'} size={18} />
          </Pressable>
          {pickerOpen ? (
            <View className="gap-1 rounded-[15px] bg-neutral-100 px-3.5 py-2 dark:bg-[#16262A]">
              <Text className={`pb-1 pt-2 text-[11px] font-bold uppercase ${FAINT}`}>{t('send.yourTokens')}</Text>
              {heldOptions.map(renderOption)}
              {catalogGroups.map((group) => (
                <View key={group.category}>
                  <Text className={`pb-1 pt-3 text-[11px] font-bold uppercase ${FAINT}`}>
                    {t(CATEGORY_LABELS[group.category])}
                  </Text>
                  {group.rows.map(renderOption)}
                </View>
              ))}
            </View>
          ) : null}
        </View>

        <View className="gap-2">
          <Text className={`text-xs font-bold ${MUTED}`}>{t('send.recipient')}</Text>
          <View className="flex-row gap-2">
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              className="min-h-[48px] flex-1 rounded-[15px] border border-neutral-300 bg-neutral-100 px-3.5 text-[13.5px] text-neutral-900 dark:border-[#2C393D] dark:bg-[#16262A] dark:text-white"
              onChangeText={setRecipient}
              placeholder={t('send.recipientPlaceholder')}
              placeholderTextColor="#6D6D77"
              value={recipient}
            />
            <Pressable
              accessibilityRole="button"
              className="min-h-[48px] items-center justify-center rounded-[15px] border border-neutral-300 px-4 dark:border-[#2C393D]"
              onPress={() => void handlePaste()}
            >
              <Text className="text-[13px] font-extrabold text-[#12B5C9] dark:text-[#8FE3F2]">{t('send.paste')}</Text>
            </Pressable>
          </View>
          {recipient.trim() !== '' && !recipientValid ? (
            <Text className="text-xs font-semibold text-[#FF7A7A]">{t('send.errorInvalidAddress')}</Text>
          ) : null}
        </View>

        <View className="gap-2">
          <View className="flex-row items-center justify-between">
            <Text className={`text-xs font-bold ${MUTED}`}>{t('send.amount')}</Text>
            {selected ? (
              <Pressable accessibilityRole="button" onPress={handleMax}>
                <Text className="text-xs font-extrabold text-[#12B5C9] dark:text-[#8FE3F2]">{t('swap.max')}</Text>
              </Pressable>
            ) : null}
          </View>
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            className="min-h-[52px] rounded-[15px] border border-neutral-300 bg-neutral-100 px-3.5 text-[19px] font-extrabold text-neutral-900 dark:border-[#2C393D] dark:bg-[#16262A] dark:text-white"
            keyboardType="decimal-pad"
            onChangeText={setAmountText}
            placeholder="0.0"
            placeholderTextColor="#52525B"
            value={amountText}
          />
          {amountErrorKey ? <Text className="text-xs font-semibold text-[#FF7A7A]">{t(amountErrorKey)}</Text> : null}
          {selected && parsedAmountIdId !== undefined ? (
            <Text className={`text-xs font-semibold ${MUTED}`}>
              = {parsedAmountIdId} {selected.symbol}
            </Text>
          ) : null}
          {selected && thousandsRisk !== undefined && parsedAmountIdId !== undefined ? (
            <Text className="text-xs font-semibold leading-relaxed text-amber-600 dark:text-[#F5C15C]">
              {t('amount.thousandsWarning')
                .replace('{exec}', `${parsedAmountIdId} ${selected.symbol}`)
                .replace('{plain}', thousandsRisk)}
            </Text>
          ) : null}
          {selected && selected.priceUsd !== undefined && amountCheck.ok ? (
            <Text className={`text-xs ${FAINT}`}>
              ≈{' '}
              {formatUsd(
                Number(formatBaseUnits(amountCheck.baseUnits.toString(), selected.decimals)) * selected.priceUsd,
              )}
            </Text>
          ) : null}
        </View>

        <Text className={`text-xs leading-relaxed ${FAINT}`}>{t('send.feeNote')}</Text>

        <ShellUiGradientButton disabled={!canSend} onPress={() => void handleSend()}>
          {sendTransfer.isPending && !sendInterrupted
            ? t('swap.waitingWallet')
            : `${t('wallet.send')} ${selected?.symbol ?? ''}`}
        </ShellUiGradientButton>

        {sendError ? <WalletUiStatusAlert description={sendError} status="danger" title={t('send.failed')} /> : null}
        {result ? (
          <WalletUiStatusAlert
            description={`${t('send.signature')}: ${ellipsify(result, 10)}`}
            status="success"
            title={t('send.sent')}
          />
        ) : null}
      </View>
    </ShellUiPage>
  )
}
