// Swap error classification (v1.3.7, finding N29).
//
// The swap catch used to render the raw SDK error text, so a failed
// swap on a real phone showed developer instructions in the banner:
// "Solana error #5663008; Decode this error by running `npx
// @solana/errors decode -- 5663008`". That code is
// SOLANA_ERROR__TRANSACTION__FAILED_TO_DECOMPILE_FEE_PAYER_MISSING —
// the fee payer could not be found, which in practice means the
// connected wallet holds no (or too little) SOL to pay for the swap
// plus the network fee. The user whose phone produced it had a 0 SOL
// balance and reasonably read the banner as a bug in the app.
//
// classifySwapError is the swap screen's name for the shared
// wallet/transaction mapping: a swap failure is either
// 'insufficientSol' (fee-payer-missing in any of its shapes, or an
// insufficient-funds / insufficient-lamports message) or 'generic'.
// The screen turns the kind into a localized plain sentence through
// the dictionaries; raw SDK text, decode instructions and URLs
// never reach the banner or the toast. Cancellation by the user is
// NOT classified here — that stays with classifyWalletError in
// wallet-feedback, unchanged.
//
// The mapping itself moved to the shared wallet util in finding
// N39, when Send, the account screen and the tools screens adopted
// the same classification; this wrapper keeps the swap screen and
// its suite speaking the name they already used, over the one
// shared implementation.

import { classifyWalletTxError, type WalletTxErrorKind } from '@/features/wallet/util/wallet-error-message'

export type SwapErrorKind = WalletTxErrorKind

export function classifySwapError(error: unknown): SwapErrorKind {
  return classifyWalletTxError(error)
}

// Pre-flight decision for the swap button (finding N29): when the
// input token is native SOL and the balance the screen already knows
// cannot cover the typed amount, the swap is refused with the same
// insufficient-SOL sentence instead of building a transaction that
// can only die inside the SDK. An unknown balance (undefined) never
// blocks — the old flow runs and the catch above classifies whatever
// comes back.
export function isSolAmountAboveBalance(amountBaseUnits: bigint, balanceLamports: bigint | undefined): boolean {
  return balanceLamports !== undefined && balanceLamports < amountBaseUnits
}
