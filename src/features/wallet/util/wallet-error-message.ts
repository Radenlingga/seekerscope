// Shared wallet/transaction error classification (v1.3.8,
// finding N39).
//
// The friendly error mapping used to live only in the swap screen
// (finding N29): its catch classified the failure and rendered a
// plain localized sentence, while Send — the other money path — the
// account screen and the tools screens still rendered the raw SDK
// error text through formatError. A 0 SOL user trying to SEND a
// token therefore still saw "Solana error #5663008; Decode this
// error by running `npx @solana/errors decode -- 5663008`",
// developer instructions no user can act on — the exact complaint
// that triggered N29, one screen over.
//
// classifyWalletTxError is now the single mapping point for every
// transaction/wallet failure: 'insufficientSol' or 'generic'.
// Screens turn the kind into a plain localized sentence through
// friendlyWalletErrorKey and the dictionaries; raw SDK text, error
// codes and decode instructions never reach a banner, toast or
// inline note. Cancellation by the user is NOT classified here —
// that stays with classifyWalletError in wallet-feedback, and every
// call site keeps asking it first, unchanged.
//
// The matching is PRECISE, not a loose net (finding N39, second
// half): the N29 original matched any message containing the word
// "insufficient", which was wrong in both directions. It accused
// the user of lacking SOL for "insufficient liquidity" and
// "insufficient output amount" — slippage / thin-pool failures
// whose fix is a different amount or pool, not more SOL — and it
// missed the classic Solana runtime message for a lamport debit
// with no funds behind it, "Attempt to debit an account but found
// no record of a prior credit", which never says "insufficient" at
// all. The insufficient-SOL class is therefore exactly: the
// fee-payer-missing family (code 5663008 in any carrier shape, or
// a fee payer named as missing / insufficient / not found), the
// phrases "insufficient lamports", "insufficient funds for fee"
// and "insufficient balance", and the prior-credit runtime phrase.
// "Insufficient" alone is not enough: liquidity and output-amount
// shortfalls and the custom program errors for slippage (0x1771)
// and token balance (0x1) stay 'generic', because telling the user
// to add SOL for those would send them fixing the wrong thing.

export type WalletTxErrorKind = 'generic' | 'insufficientSol'

// SOLANA_ERROR__TRANSACTION__FAILED_TO_DECOMPILE_FEE_PAYER_MISSING.
const FEE_PAYER_MISSING_CODE = '5663008'

function errorCode(error: unknown): string {
  if (error !== null && typeof error === 'object') {
    if ('code' in error) {
      return String((error as { code: unknown }).code)
    }
    // @solana/errors errors carry the numeric code in context.__code.
    const context = (error as { context?: unknown }).context
    if (context !== null && typeof context === 'object' && '__code' in context) {
      return String((context as { __code: unknown }).__code)
    }
  }
  return ''
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }
  if (error !== null && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message)
  }
  return typeof error === 'string' ? error : ''
}

export function classifyWalletTxError(error: unknown): WalletTxErrorKind {
  const message = errorMessage(error)
  const lower = message.toLowerCase()
  const namesFeePayer = lower.includes('fee payer') || lower.includes('fee_payer')
  const feePayerShort =
    namesFeePayer && (lower.includes('missing') || lower.includes('insufficient') || lower.includes('not found'))
  if (
    errorCode(error) === FEE_PAYER_MISSING_CODE ||
    message.includes(FEE_PAYER_MISSING_CODE) ||
    lower.includes('insufficient lamports') ||
    lower.includes('insufficient funds for fee') ||
    lower.includes('insufficient balance') ||
    lower.includes('attempt to debit an account but found no record of a prior credit') ||
    feePayerShort
  ) {
    return 'insufficientSol'
  }
  return 'generic'
}

// The dictionary key a screen renders for a wallet/transaction
// failure: the shared action-neutral pair (the swap screen keeps
// its own swap-worded pair for the same kinds). Kept as a key, not
// a translated string, so each screen speaks through its own
// useLanguage like the rest of the app.
export type FriendlyWalletErrorKey = 'wallet.failedGeneric' | 'wallet.insufficientSol'

export function friendlyWalletErrorKey(error: unknown): FriendlyWalletErrorKey {
  return classifyWalletTxError(error) === 'insufficientSol' ? 'wallet.insufficientSol' : 'wallet.failedGeneric'
}
