// Offline checks for the Send screen's pure logic. Run with:
//   node scripts/check-send-logic.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — these checks import the project's
// dependencies (@solana/kit, @solana-program/token, ...) and fail with
// a module-not-found error until node_modules exists.
import assert from 'node:assert/strict'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const { formatBaseUnits, parseAmountToBaseUnits } = await import('../src/features/swap/util/amount.ts')
const { checkSendAmount, isValidRecipient, maxSendableBaseUnits } =
  await import('../src/features/wallet/util/send-validation.ts')
const { buildTokenTransferInstructions, selectTransferSources } =
  await import('../src/features/wallet/util/plan-token-transfer.ts')
const { address, generateKeyPairSigner } = await import('@solana/kit')
const { ASSOCIATED_TOKEN_PROGRAM_ADDRESS } = await import('@solana-program/token')

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

// --- Address validation (real base58 Solana addresses) ---
check('accepts the wrapped SOL mint address', () => {
  assert.equal(isValidRecipient('So11111111111111111111111111111111111111112'), true)
})
check('accepts the USDC mint address, trims whitespace', () => {
  assert.equal(isValidRecipient('  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v '), true)
})
check('rejects empty and garbage input', () => {
  assert.equal(isValidRecipient(''), false)
  assert.equal(isValidRecipient('not an address'), false)
  assert.equal(isValidRecipient('0OIl'), false)
})
check('rejects over-long and non-base58 input', () => {
  // Note: a merely shortened base58 string can still decode to some
  // 32-byte address, so it cannot be told apart from a real one; that is
  // inherent to the encoding and true in every Solana wallet.
  assert.equal(isValidRecipient('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1vZZ'), false)
  assert.equal(isValidRecipient('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt0v'), false)
})

// --- Amount parsing and formatting round trips ---
check('parses whole and fractional amounts', () => {
  // parseAmountToBaseUnits returns base units as a decimal string.
  assert.equal(parseAmountToBaseUnits('1.5', 9), '1500000000')
  assert.equal(parseAmountToBaseUnits('0.000001', 6), '1')
  assert.equal(parseAmountToBaseUnits('12', 6), '12000000')
  assert.equal(parseAmountToBaseUnits('1,5', 9), '1500000000') // comma decimal separator
})
check('rejects malformed amounts', () => {
  assert.equal(parseAmountToBaseUnits('abc', 9), undefined)
  assert.equal(parseAmountToBaseUnits('1.2.3', 9), undefined)
  assert.equal(parseAmountToBaseUnits('-1', 9), undefined)
  assert.equal(parseAmountToBaseUnits('0.0000001', 6), undefined) // below one base unit
})
check('formats base units back', () => {
  assert.equal(formatBaseUnits('1500000000', 9), '1.5')
  assert.equal(formatBaseUnits('1000000', 6), '1')
  assert.equal(formatBaseUnits('1', 6), '0.000001')
})

// --- Send amount validation against balances ---
const SOL_BALANCE = 2_000_000_000n // 2 SOL
const FEE = 5_000n
check('SOL send within balance passes', () => {
  const result = checkSendAmount({
    amountText: '1.25',
    balanceBaseUnits: SOL_BALANCE,
    decimals: 9,
    feeReserveLamports: FEE,
    isSol: true,
  })
  assert.equal(result.ok, true)
  assert.equal(result.ok && result.baseUnits, 1_250_000_000n)
})
check('SOL send that would eat the fee reserve is refused', () => {
  const result = checkSendAmount({
    amountText: '2',
    balanceBaseUnits: SOL_BALANCE,
    decimals: 9,
    feeReserveLamports: FEE,
    isSol: true,
  })
  assert.equal(result.ok, false)
  assert.equal(!result.ok && result.reason, 'exceeds-spendable')
})
check('SPL send may use the full token balance', () => {
  const result = checkSendAmount({
    amountText: '10',
    balanceBaseUnits: 10_000_000n,
    decimals: 6,
    feeReserveLamports: FEE,
    isSol: false,
  })
  assert.equal(result.ok, true)
})
check('SPL send above balance is refused', () => {
  const result = checkSendAmount({
    amountText: '10.000001',
    balanceBaseUnits: 10_000_000n,
    decimals: 6,
    feeReserveLamports: FEE,
    isSol: false,
  })
  assert.equal(result.ok, false)
  assert.equal(!result.ok && result.reason, 'exceeds-balance')
})
check('zero and empty amounts are refused with reasons', () => {
  const zero = checkSendAmount({
    amountText: '0',
    balanceBaseUnits: SOL_BALANCE,
    decimals: 9,
    feeReserveLamports: FEE,
    isSol: true,
  })
  assert.equal(!zero.ok && zero.reason, 'zero')
  const empty = checkSendAmount({
    amountText: '',
    balanceBaseUnits: SOL_BALANCE,
    decimals: 9,
    feeReserveLamports: FEE,
    isSol: true,
  })
  assert.equal(!empty.ok && empty.reason, 'empty')
})
check('MAX leaves the fee reserve behind for SOL only', () => {
  assert.equal(
    maxSendableBaseUnits({ balanceBaseUnits: SOL_BALANCE, feeReserveLamports: FEE, isSol: true }),
    SOL_BALANCE - FEE,
  )
  assert.equal(
    maxSendableBaseUnits({ balanceBaseUnits: 10_000_000n, feeReserveLamports: FEE, isSol: false }),
    10_000_000n,
  )
  assert.equal(maxSendableBaseUnits({ balanceBaseUnits: 1_000n, feeReserveLamports: FEE, isSol: true }), 0n)
})

// --- Multi-source transfer planning (v1.3.7, Accio re-review) ---
// The planner picks the funding accounts and builds the instruction
// list; these checks pin the three invariants the review asked for:
// (a) the ATA creation instruction precedes every transferChecked,
// (b) the splits sum to exactly the requested amount, (c) no split
// exceeds its source account's balance.
const ACCT_A = address('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')
const ACCT_B = address('So11111111111111111111111111111111111111112')
const ACCT_C = address('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN')
const MINT = address('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263')
const DEST_ATA = address('Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB')
const TOKEN_2022 = address('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb')
const BALANCES = [
  { amount: 500n, pubkey: ACCT_A },
  { amount: 300n, pubkey: ACCT_B },
  { amount: 0n, pubkey: ACCT_C },
]
const balanceOfAccount = (pubkey: string) => BALANCES.find((entry) => entry.pubkey === pubkey)?.amount ?? 0n

check('source selection covers a split balance greedily and exactly', () => {
  const sources = selectTransferSources(BALANCES, 650n)
  assert.ok(sources)
  assert.deepEqual(
    sources.map((source) => [source.pubkey, source.amount]),
    [
      [ACCT_A, 500n],
      [ACCT_B, 150n],
    ],
  )
  assert.equal(
    sources.reduce((sum, source) => sum + source.amount, 0n),
    650n,
  )
  for (const source of sources) {
    assert.ok(source.amount <= balanceOfAccount(source.pubkey))
  }
  assert.deepEqual(selectTransferSources(BALANCES, 500n), [{ amount: 500n, pubkey: ACCT_A }])
  assert.equal(selectTransferSources(BALANCES, 900n), undefined)
  assert.equal(selectTransferSources([], 1n), undefined)
})

const authority = await generateKeyPairSigner()
const plannedSources = selectTransferSources(BALANCES, 650n)!

check('ATA creation precedes every transferChecked and amounts decode exactly', () => {
  const instructions = buildTokenTransferInstructions({
    authority,
    decimals: 6,
    destinationAta: DEST_ATA,
    mint: MINT,
    needsAtaCreate: true,
    recipient: ACCT_B,
    sources: plannedSources,
    tokenProgram: TOKEN_2022,
  })
  assert.equal(instructions.length, 1 + plannedSources.length)
  const createIndex = instructions.findIndex(
    (instruction) => instruction.programAddress === ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
  )
  assert.equal(createIndex, 0)
  assert.equal(instructions[0].data?.[0], 1) // CreateAssociatedTokenAccountIdempotent
  const transfers = instructions.filter((instruction) => instruction.programAddress === TOKEN_2022)
  assert.equal(transfers.length, plannedSources.length)
  for (const transfer of transfers) {
    assert.ok(instructions.indexOf(transfer) > createIndex)
    assert.equal(transfer.data?.[0], 12) // TransferChecked
  }
  // (b) the decoded transfer amounts sum to exactly the request, and
  // (c) each one is drawn from its planned source within its balance.
  let decodedTotal = 0n
  transfers.forEach((transfer, index) => {
    const view = new DataView(transfer.data!.buffer, transfer.data!.byteOffset, transfer.data!.byteLength)
    const amount = view.getBigUint64(1, true)
    decodedTotal += amount
    const sourceAccount = transfer.accounts?.[0]?.address
    assert.equal(sourceAccount, plannedSources[index].pubkey)
    assert.equal(amount, plannedSources[index].amount)
    assert.ok(amount <= balanceOfAccount(plannedSources[index].pubkey))
  })
  assert.equal(decodedTotal, 650n)
})

check('no ATA instruction is built when the destination account exists', () => {
  const instructions = buildTokenTransferInstructions({
    authority,
    decimals: 6,
    destinationAta: DEST_ATA,
    mint: MINT,
    needsAtaCreate: false,
    recipient: ACCT_B,
    sources: plannedSources,
    tokenProgram: TOKEN_2022,
  })
  assert.equal(instructions.length, plannedSources.length)
  assert.ok(instructions.every((instruction) => instruction.programAddress === TOKEN_2022))
})

console.log(`\n${passed} checks passed`)
