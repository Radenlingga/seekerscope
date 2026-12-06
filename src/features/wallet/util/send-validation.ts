import { isAddress } from '@solana/kit'

import { normalizeAmountInput, parseAmountInputToBaseUnits } from '@/features/core/util/parse-amount'

// Pure helpers for the Send form: recipient validation and amount checks.
// Kept free of React and network code so they can be unit-checked offline
// (see the verification notes in the v1.3.4 changelog).

export function isValidRecipient(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed.length === 0) {
    return false
  }
  return isAddress(trimmed)
}

export type SendAmountCheck =
  | { ok: true; baseUnits: bigint }
  | { ok: false; reason: 'empty' | 'invalid' | 'zero' | 'exceeds-balance' | 'exceeds-spendable' }

// Parses a user-typed token amount into base units and validates it
// against the real balance. For SOL, `feeReserveLamports` is held back so
// a send can never leave the wallet unable to pay the network fee (or eat
// into the amount needed for the fee on a full-balance send).
export function checkSendAmount(params: {
  amountText: string
  balanceBaseUnits: bigint
  decimals: number
  feeReserveLamports?: bigint
  isSol: boolean
}): SendAmountCheck {
  const { amountText, balanceBaseUnits, decimals, isSol } = params
  const feeReserve = params.feeReserveLamports ?? 0n
  if (amountText.trim() === '') {
    return { ok: false, reason: 'empty' }
  }
  // Amount parsing goes through the one shared parser (also used by
  // Swap): thousands-grouped comma input such as "1,000" is refused as
  // invalid instead of being silently read as 1 (v1.3.7, finding B1).
  const parsed = parseAmountInputToBaseUnits(amountText, decimals)
  if (parsed === undefined) {
    // A zero amount also lands here (the shared parser refuses zero);
    // tell it apart so the form can show the right message.
    const normalized = normalizeAmountInput(amountText)
    if (normalized !== undefined) {
      const [wholePart, fractionPart = ''] = normalized.split('.')
      if (fractionPart.length <= decimals && /^0*$/.test(wholePart) && /^0*$/.test(fractionPart)) {
        return { ok: false, reason: 'zero' }
      }
    }
    return { ok: false, reason: 'invalid' }
  }
  const baseUnits = BigInt(parsed)
  if (baseUnits === 0n) {
    return { ok: false, reason: 'zero' }
  }
  if (baseUnits > balanceBaseUnits) {
    return { ok: false, reason: 'exceeds-balance' }
  }
  if (isSol && baseUnits + feeReserve > balanceBaseUnits) {
    return { ok: false, reason: 'exceeds-spendable' }
  }
  return { ok: true, baseUnits }
}

// The largest amount the MAX button may fill in: the full token balance,
// minus the fee reserve when sending SOL.
export function maxSendableBaseUnits(params: {
  balanceBaseUnits: bigint
  feeReserveLamports?: bigint
  isSol: boolean
}): bigint {
  const reserve = params.isSol ? (params.feeReserveLamports ?? 0n) : 0n
  const usable = params.balanceBaseUnits - reserve
  return usable > 0n ? usable : 0n
}
