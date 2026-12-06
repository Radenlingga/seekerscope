import { isAddress } from '@solana/kit'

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
  const trimmed = amountText.trim().replace(',', '.')
  if (trimmed === '') {
    return { ok: false, reason: 'empty' }
  }
  if (!/^\d*(\.\d*)?$/.test(trimmed) || trimmed === '.') {
    return { ok: false, reason: 'invalid' }
  }
  const [wholePart, fractionPart = ''] = trimmed.split('.')
  if (fractionPart.length > decimals) {
    return { ok: false, reason: 'invalid' }
  }
  const paddedFraction = fractionPart.padEnd(decimals, '0')
  const combined = `${wholePart === '' ? '0' : wholePart}${paddedFraction}`.replace(/^0+(?=\d)/, '')
  const baseUnits = BigInt(combined === '' ? '0' : combined)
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
