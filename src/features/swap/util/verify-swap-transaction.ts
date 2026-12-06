import { AccountRole, address, type Address, type Instruction, type ReadonlyUint8Array } from '@solana/kit'
import { SYSTEM_PROGRAM_ADDRESS } from '@solana-program/system'
import { ASSOCIATED_TOKEN_PROGRAM_ADDRESS, TOKEN_PROGRAM_ADDRESS, findAssociatedTokenPda } from '@solana-program/token'

// Pre-signing structural verification for server-built swap transactions
// (v1.3.7, finding N8). The swap transaction is DECODED FROM A SERVER
// RESPONSE (Jupiter /swap/v1/swap) and was previously handed to the
// wallet with no inspection at all: whoever controls that response —
// the API, its CDN, or a TLS interceptor with a trusted CA — could
// have substituted a transaction that drains the wallet, and the app
// would have asked the user to sign it. This module is the structural
// layer of the defense: a pure check (no RPC) of the decoded
// transaction against what the user actually agreed to swap. The
// second layer (verify-swap-simulation.ts) simulates the transaction
// and compares balance deltas; the structural layer stays primary
// because it does not trust the RPC for anything.
//
// The check FAILS CLOSED: anything not explicitly accounted for below
// rejects the transaction, and executeJupiterSwap cancels the swap
// with the reason as the user-facing message.
//
// The verifier consumes a decompiled transaction message (fee payer +
// instructions with resolved account addresses). The execute path
// produces that view with the kit's decompiler, which resolves
// address-lookup-table accounts through the cluster RPC — the one
// place this layer touches RPC-supplied data. The load-bearing
// checks do not depend on it: lookup-table accounts can never be
// signers, so the fee payer and every instruction authority are
// always static accounts read straight from the transaction bytes,
// and the simulation layer independently bounds the outcome using
// the wire transaction itself.

// Program addresses. Jupiter v6 is the only swap program this app
// routes through (the quote/swap client talks to /swap/v1).
export const JUPITER_V6_PROGRAM_ADDRESS = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4' as Address
// @solana-program/token-2022 is not bundled by this project (see the
// rent note in execute-wallet-send-transfer.ts), so its program
// address is a literal here.
export const TOKEN_2022_PROGRAM_ADDRESS = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' as Address
export const COMPUTE_BUDGET_PROGRAM_ADDRESS = 'ComputeBudget111111111111111111111111111111' as Address
export const MEMO_PROGRAM_ADDRESS = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr' as Address
export const MEMO_V1_PROGRAM_ADDRESS = 'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo' as Address
export const ADDRESS_LOOKUP_TABLE_PROGRAM_ADDRESS = 'AddressLookupTab1e1111111111111111111111111' as Address
export const WRAPPED_SOL_MINT = 'So11111111111111111111111111111111111111112'

// Bounded allowance for SOL spent on top of the swap amount itself
// (network fee including priority fees, plus rent for token accounts
// the swap creates for the user). Typical swaps cost well under
// 0.005 SOL; 0.02 SOL is generous but bounded. This is the single
// definition both verification layers share: the simulation layer
// enforces it on measured balance deltas, and the structural layer
// enforces it on the priority fee implied by the transaction's
// Compute Budget instructions (finding N10).
export const MAX_SWAP_SOL_OVERHEAD_LAMPORTS = 20_000_000n

// The protocol allows at most 1.4 million compute units in a single
// transaction; a SetComputeUnitLimit above that can never execute.
export const MAX_COMPUTE_UNITS_PER_TRANSACTION = 1_400_000

// The top-level program allowlist. This list is sufficient for a
// Jupiter v6 swap transaction because every DEX the route crosses runs
// as a CPI INSIDE the Jupiter instruction — routed programs never
// appear as top-level instructions. A legitimate swap transaction
// therefore only needs, at top level: the Jupiter instruction itself,
// token plumbing (Token / Token-2022 / Associated Token), SOL wrapping
// (System), and inert helpers (Compute Budget, Memo, Address Lookup
// Table). Adding a program to this list is a code change that must be
// reviewed like any other signing-path change — never configuration,
// so a server response can never widen it.
const ALLOWED_PROGRAMS: ReadonlySet<string> = new Set([
  JUPITER_V6_PROGRAM_ADDRESS,
  TOKEN_PROGRAM_ADDRESS,
  TOKEN_2022_PROGRAM_ADDRESS,
  ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
  SYSTEM_PROGRAM_ADDRESS,
  COMPUTE_BUDGET_PROGRAM_ADDRESS,
  MEMO_PROGRAM_ADDRESS,
  MEMO_V1_PROGRAM_ADDRESS,
  ADDRESS_LOOKUP_TABLE_PROGRAM_ADDRESS,
])

// SPL Token instruction discriminators (verified against the bundled
// @solana-program/token generated instruction types).
const TOKEN_IX = {
  initializeMint: 0,
  initializeAccount: 1,
  initializeMultisig: 2,
  transfer: 3,
  approve: 4,
  revoke: 5,
  setAuthority: 6,
  mintTo: 7,
  burn: 8,
  closeAccount: 9,
  freezeAccount: 10,
  thawAccount: 11,
  transferChecked: 12,
  approveChecked: 13,
  mintToChecked: 14,
  burnChecked: 15,
  initializeAccount2: 16,
  syncNative: 17,
  initializeAccount3: 18,
  initializeMultisig2: 19,
  initializeMint2: 20,
} as const

// System instruction discriminators (u32 little-endian).
const SYSTEM_IX = { createAccount: 0, assign: 1, transfer: 2, assignWithSeed: 10, transferWithSeed: 11 } as const

// Compute Budget instruction tags (u8). Only the two fee-shaping
// variants are decoded and bounded (finding N10); the remaining tags
// (RequestUnitsDeprecated, RequestHeapFrame,
// SetLoadedAccountsDataSizeLimit) shape no fee this layer prices —
// and any SOL they could still cost is bounded by the simulation
// layer's overhead check on measured deltas.
const COMPUTE_BUDGET_IX = { setComputeUnitLimit: 2, setComputeUnitPrice: 3 } as const

export interface SwapStructureExpectation {
  // Destinations a top-level System transfer OUT of the user's account
  // may legitimately pay: the user themself, plus — when the swap
  // input is SOL — the user's own wrapped-SOL ATAs (the wrap transfer).
  // Derived by deriveSwapAllowedSystemDestinations.
  allowedSystemDestinations: ReadonlySet<string>
  inAmount: bigint
  inputMint: string
  outputMint: string
  userAddress: string
}

export type SwapStructureResult = { ok: true } | { ok: false; reason: string }

// The slice of a decompiled transaction message this layer inspects.
export interface SwapTransactionView {
  feePayer: string
  instructions: readonly Instruction[]
}

function reject(reason: string): { ok: false; reason: string } {
  return { ok: false, reason }
}

function readU64LE(data: ReadonlyUint8Array, offset: number): bigint | undefined {
  if (data.length < offset + 8) {
    return undefined
  }
  let value = 0n
  for (let i = 7; i >= 0; i--) {
    value = (value << 8n) | BigInt(data[offset + i])
  }
  return value
}

function readU32LE(data: ReadonlyUint8Array, offset: number): number | undefined {
  if (data.length < offset + 4) {
    return undefined
  }
  return (data[offset] | (data[offset + 1] << 8) | (data[offset + 2] << 16) | (data[offset + 3] << 24)) >>> 0
}

function isSignerRole(role: AccountRole | undefined): boolean {
  return role === AccountRole.READONLY_SIGNER || role === AccountRole.WRITABLE_SIGNER
}

function accountAt(instruction: Instruction, index: number): string | undefined {
  return instruction.accounts?.[index]?.address
}

// Derives the System-transfer destinations a swap may pay out of the
// user's account: the user themself, and — only when the input is
// SOL — the user's wrapped-SOL associated token accounts under both
// token programs (the wrap step of a Jupiter swap sends lamports
// there, followed by a SyncNative instruction).
export async function deriveSwapAllowedSystemDestinations(params: {
  inputMint: string
  userAddress: string
}): Promise<ReadonlySet<string>> {
  const destinations = new Set<string>([params.userAddress])
  if (params.inputMint === WRAPPED_SOL_MINT) {
    const owner = address(params.userAddress)
    const mint = address(WRAPPED_SOL_MINT)
    for (const tokenProgram of [address(TOKEN_PROGRAM_ADDRESS), address(TOKEN_2022_PROGRAM_ADDRESS)]) {
      const [ata] = await findAssociatedTokenPda({ mint, owner, tokenProgram })
      destinations.add(ata)
    }
  }
  return destinations
}

// Whether the user authorizes a token instruction: the authority
// account is the user, or the user appears as an additional signer
// (multisig-style) after the authority position.
function userAuthorizes(instruction: Instruction, authorityIndex: number, userAddress: string): boolean {
  const accounts = instruction.accounts ?? []
  if (accounts[authorityIndex]?.address === userAddress) {
    return true
  }
  return accounts
    .slice(authorityIndex + 1)
    .some((account) => account.address === userAddress && isSignerRole(account.role))
}

export async function verifySwapTransactionStructure(
  transaction: SwapTransactionView,
  expectation: SwapStructureExpectation,
): Promise<SwapStructureResult> {
  const { inAmount, inputMint, outputMint, userAddress } = expectation

  if (inputMint === outputMint) {
    return reject('the swap input and output are the same token.')
  }
  // 1. The fee payer must be the user's own address: a transaction
  // that names someone else (or a substituted account) as fee payer is
  // not the transaction the user agreed to sign.
  if (transaction.feePayer !== userAddress) {
    return reject('the transaction fee payer is not your wallet address.')
  }

  // Accounts referenced by the Jupiter instruction(s): an approve
  // delegate is only legitimate if the route itself involves it.
  const jupiterAccounts = new Set<string>()
  let jupiterInstructionCount = 0
  for (const instruction of transaction.instructions) {
    if (instruction.programAddress === JUPITER_V6_PROGRAM_ADDRESS) {
      jupiterInstructionCount += 1
      for (const account of instruction.accounts ?? []) {
        jupiterAccounts.add(account.address)
      }
    }
  }
  if (jupiterInstructionCount === 0) {
    return reject('the transaction contains no Jupiter swap instruction.')
  }

  // Visible top-level debits of the input mint under the user's
  // authority (checked token instructions). The main input debit of a
  // Jupiter swap happens via CPI inside the Jupiter instruction and is
  // NOT visible here — bounding that debit is the simulation layer's
  // job. What is visible must still stay within the quoted amount.
  let visibleInputDebit = 0n
  let systemLamportsOut = 0n
  // Compute Budget fee shaping (finding N10), accumulated across the
  // transaction's Compute Budget instructions and bounded after the
  // loop. Duplicates of either setter cannot execute on-chain; taking
  // the maximum keeps the bound conservative either way.
  let computeUnitLimit: number | undefined
  let computeUnitPriceMicroLamports: bigint | undefined

  for (const instruction of transaction.instructions) {
    const program = instruction.programAddress as string
    // 2. Program allowlist.
    if (!ALLOWED_PROGRAMS.has(program)) {
      return reject(`the transaction calls a program this app does not use (${program}).`)
    }
    const data = instruction.data ?? new Uint8Array()

    if (program === SYSTEM_PROGRAM_ADDRESS) {
      const systemResult = checkSystemInstruction(instruction, data, expectation)
      if (!systemResult.ok) {
        return systemResult
      }
      systemLamportsOut += systemResult.userLamportsOut
      continue
    }

    if (program === ASSOCIATED_TOKEN_PROGRAM_ADDRESS) {
      const ataResult = await checkAssociatedTokenInstruction(instruction, expectation)
      if (!ataResult.ok) {
        return ataResult
      }
      continue
    }

    if (program === TOKEN_PROGRAM_ADDRESS || program === TOKEN_2022_PROGRAM_ADDRESS) {
      const tokenResult = checkTokenInstruction(instruction, data, expectation, jupiterAccounts)
      if (!tokenResult.ok) {
        return tokenResult
      }
      visibleInputDebit += tokenResult.inputDebit
      continue
    }

    if (program === COMPUTE_BUDGET_PROGRAM_ADDRESS) {
      const budgetResult = checkComputeBudgetInstruction(data)
      if (!budgetResult.ok) {
        return budgetResult
      }
      if (budgetResult.unitLimit !== undefined) {
        computeUnitLimit =
          computeUnitLimit === undefined ? budgetResult.unitLimit : Math.max(computeUnitLimit, budgetResult.unitLimit)
      }
      if (budgetResult.unitPriceMicroLamports !== undefined) {
        computeUnitPriceMicroLamports =
          computeUnitPriceMicroLamports === undefined ||
          budgetResult.unitPriceMicroLamports > computeUnitPriceMicroLamports
            ? budgetResult.unitPriceMicroLamports
            : computeUnitPriceMicroLamports
      }
      continue
    }

    // Jupiter, Memo, Address Lookup Table: no further structural
    // constraints. The Jupiter instruction's internal route is
    // bounded by the simulation layer; the helpers move no funds.
  }

  // 4. Visible input-mint debits must not exceed the amount the user
  // entered (the anchored expectation, finding N9).
  if (visibleInputDebit > inAmount) {
    return reject('the transaction would debit more of the input token than the swap amount you entered.')
  }
  // Top-level SOL out of the user's account is only the wrap transfer,
  // which never exceeds the input amount when the input is SOL; for a
  // token input there is no legitimate top-level SOL transfer at all
  // (fees are charged to the fee payer balance, ATA rent is paid
  // inside the Associated Token instruction's own CPI).
  const maxSystemOut = inputMint === WRAPPED_SOL_MINT ? inAmount : 0n
  if (systemLamportsOut > maxSystemOut) {
    return reject('the transaction would send more SOL out of your account than the swap allows.')
  }
  // 5. Compute Budget content (finding N10): the requested unit limit
  // may not exceed the protocol maximum for one transaction, and the
  // implied priority fee — limit x price, in lamports — may not
  // exceed the same bounded SOL-overhead allowance the simulation
  // layer enforces on measured deltas. Accio's honest framing is
  // kept: the economic impact of an unbounded price was NOT proven
  // (whether simulateTransaction with sigVerify:false even charges
  // the fee is untested); this is a bound at the code level, closing
  // the gap where an allowlisted program's contents went unchecked.
  if (computeUnitLimit !== undefined && computeUnitLimit > MAX_COMPUTE_UNITS_PER_TRANSACTION) {
    return reject('the transaction requests more compute units than a single transaction may use.')
  }
  if (computeUnitPriceMicroLamports !== undefined && computeUnitPriceMicroLamports > 0n) {
    // With no explicit limit instruction the runtime default depends
    // on the instruction count; bounding with the protocol maximum
    // keeps the implied-fee estimate conservative.
    const effectiveLimit = BigInt(computeUnitLimit ?? MAX_COMPUTE_UNITS_PER_TRANSACTION)
    const impliedPriorityFeeLamports = (effectiveLimit * computeUnitPriceMicroLamports + 999_999n) / 1_000_000n
    if (impliedPriorityFeeLamports > MAX_SWAP_SOL_OVERHEAD_LAMPORTS) {
      return reject('the transaction sets a priority fee above the bounded fee allowance for a swap.')
    }
  }
  return { ok: true }
}

// Decodes the fee-shaping Compute Budget instructions. Data layouts:
// SetComputeUnitLimit is tag 2 followed by a u32 LE unit count;
// SetComputeUnitPrice is tag 3 followed by a u64 LE price in
// micro-lamports per compute unit. A truncated body for either tag is
// malformed — fail closed rather than guess.
function checkComputeBudgetInstruction(
  data: ReadonlyUint8Array,
): { ok: true; unitLimit?: number; unitPriceMicroLamports?: bigint } | { ok: false; reason: string } {
  const tag = data[0]
  if (tag === COMPUTE_BUDGET_IX.setComputeUnitLimit) {
    const unitLimit = readU32LE(data, 1)
    if (unitLimit === undefined) {
      return reject('the transaction contains a malformed compute budget instruction.')
    }
    return { ok: true, unitLimit }
  }
  if (tag === COMPUTE_BUDGET_IX.setComputeUnitPrice) {
    const unitPriceMicroLamports = readU64LE(data, 1)
    if (unitPriceMicroLamports === undefined) {
      return reject('the transaction contains a malformed compute budget instruction.')
    }
    return { ok: true, unitPriceMicroLamports }
  }
  return { ok: true }
}

function checkSystemInstruction(
  instruction: Instruction,
  data: ReadonlyUint8Array,
  expectation: SwapStructureExpectation,
): { ok: true; userLamportsOut: bigint } | { ok: false; reason: string } {
  const tag = readU32LE(data, 0)
  if (tag === undefined) {
    return reject('the transaction contains a malformed system instruction.')
  }
  const source = accountAt(instruction, 0)
  if (tag === SYSTEM_IX.transfer || tag === SYSTEM_IX.transferWithSeed) {
    // The two transfers have DIFFERENT account layouts:
    //   Transfer:         [source, destination]
    //   TransferWithSeed: [derivedSource, base, destination]
    // For the seeded variant the money leaves the address derived
    // from the base account, so the base (index 1, the signer) is the
    // funder and the recipient sits at index 2. Reading index 1 as the
    // recipient — the plain Transfer layout — checks the base instead
    // of the destination; an earlier version of this check did
    // exactly that and was saved only by accident (the derived source
    // is practically never the user, so the instruction was skipped
    // before the wrong index was ever read). The amount is a u64 at
    // data offset 4 in both layouts.
    const withSeed = tag === SYSTEM_IX.transferWithSeed
    const funder = accountAt(instruction, withSeed ? 1 : 0)
    if (funder !== expectation.userAddress) {
      return { ok: true, userLamportsOut: 0n }
    }
    const lamports = readU64LE(data, 4)
    const destination = accountAt(instruction, withSeed ? 2 : 1)
    if (lamports === undefined || destination === undefined) {
      return reject('the transaction contains a malformed SOL transfer.')
    }
    if (!expectation.allowedSystemDestinations.has(destination)) {
      return reject('the transaction would send SOL to an unexpected destination.')
    }
    return { ok: true, userLamportsOut: lamports }
  }
  if (tag === SYSTEM_IX.createAccount) {
    // Funding a brand-new account out of the user's balance is not
    // part of a Jupiter swap (ATA creation funds itself via CPI), so a
    // user-sourced CreateAccount is rejected outright.
    if (source === expectation.userAddress) {
      return reject('the transaction would create a new account funded by your wallet.')
    }
    return { ok: true, userLamportsOut: 0n }
  }
  if (tag === SYSTEM_IX.assign || tag === SYSTEM_IX.assignWithSeed) {
    // Reassigning the user's own account to another program hands the
    // account away; never part of a swap.
    if (source === expectation.userAddress) {
      return reject('the transaction would hand one of your accounts to another program.')
    }
    return { ok: true, userLamportsOut: 0n }
  }
  // Any other system instruction whose first account is the user is
  // unaccounted for; fail closed. Instructions over other accounts
  // (e.g. nonce accounts) cannot move the user's funds.
  if (source === expectation.userAddress) {
    return reject('the transaction contains an unexpected system instruction over your account.')
  }
  return { ok: true, userLamportsOut: 0n }
}

async function checkAssociatedTokenInstruction(
  instruction: Instruction,
  expectation: SwapStructureExpectation,
): Promise<SwapStructureResult> {
  // Layout: [funder, associatedTokenAccount, owner, mint, systemProgram, tokenProgram].
  const ata = accountAt(instruction, 1)
  const owner = accountAt(instruction, 2)
  const mint = accountAt(instruction, 3)
  const tokenProgram = accountAt(instruction, 5)
  if (ata === undefined || owner === undefined || mint === undefined || tokenProgram === undefined) {
    return reject('the transaction contains a malformed token account creation.')
  }
  // Creating an associated token account for someone else (with the
  // user paying the rent) is not part of the user's own swap.
  if (owner !== expectation.userAddress) {
    return reject('the transaction would create a token account for a different owner.')
  }
  const [expectedAta] = await findAssociatedTokenPda({
    mint: address(mint),
    owner: address(owner),
    tokenProgram: address(tokenProgram),
  })
  if (expectedAta !== ata) {
    return reject('the transaction creates a token account at an unexpected address.')
  }
  return { ok: true }
}

function checkTokenInstruction(
  instruction: Instruction,
  data: ReadonlyUint8Array,
  expectation: SwapStructureExpectation,
  jupiterAccounts: ReadonlySet<string>,
): { ok: true; inputDebit: bigint } | { ok: false; reason: string } {
  const { inAmount, inputMint, userAddress } = expectation
  const tag = data[0]
  if (tag === undefined) {
    return reject('the transaction contains a malformed token instruction.')
  }

  // Instructions that never move funds under anyone's authority:
  // account/mint initialization and SyncNative (it only re-reads the
  // lamports already inside a wrapped-SOL account).
  if (
    tag === TOKEN_IX.initializeMint ||
    tag === TOKEN_IX.initializeMint2 ||
    tag === TOKEN_IX.initializeAccount ||
    tag === TOKEN_IX.initializeAccount2 ||
    tag === TOKEN_IX.initializeAccount3 ||
    tag === TOKEN_IX.initializeMultisig ||
    tag === TOKEN_IX.initializeMultisig2 ||
    tag === TOKEN_IX.syncNative
  ) {
    return { ok: true, inputDebit: 0n }
  }

  // 3 (SetAuthority). Layout: [account, currentAuthority, ...]. A new
  // authority over the user's own token account is never part of a
  // swap, regardless of the mint — always rejected.
  if (tag === TOKEN_IX.setAuthority) {
    if (userAuthorizes(instruction, 1, userAddress)) {
      return reject('the transaction would set a new authority over one of your token accounts.')
    }
    return { ok: true, inputDebit: 0n }
  }

  // CloseAccount. Layout: [account, destination, owner]. The only
  // legitimate close in a swap is the wrapped-SOL unwrap, which pays
  // the remaining lamports back to the user; any close whose
  // destination is not the user would hand those lamports away.
  if (tag === TOKEN_IX.closeAccount) {
    if (!userAuthorizes(instruction, 2, userAddress)) {
      return { ok: true, inputDebit: 0n }
    }
    if (accountAt(instruction, 1) !== userAddress) {
      return reject('the transaction would close one of your token accounts and pay a different address.')
    }
    return { ok: true, inputDebit: 0n }
  }

  // Revoke only removes a delegate; it cannot move funds.
  if (tag === TOKEN_IX.revoke) {
    return { ok: true, inputDebit: 0n }
  }

  // MintTo / MintToChecked credit an account; the authority is the
  // mint's own authority, which the user does not hold for any token
  // this app swaps. Not a debit path for the user's funds.
  if (tag === TOKEN_IX.mintTo || tag === TOKEN_IX.mintToChecked) {
    return { ok: true, inputDebit: 0n }
  }

  // Freeze / Thaw act under the mint's freeze authority, not the
  // user's; they cannot move the user's funds.
  if (tag === TOKEN_IX.freezeAccount || tag === TOKEN_IX.thawAccount) {
    return { ok: true, inputDebit: 0n }
  }

  if (
    tag === TOKEN_IX.transfer ||
    tag === TOKEN_IX.transferChecked ||
    tag === TOKEN_IX.burn ||
    tag === TOKEN_IX.burnChecked ||
    tag === TOKEN_IX.approve ||
    tag === TOKEN_IX.approveChecked
  ) {
    const checked = tag === TOKEN_IX.transferChecked || tag === TOKEN_IX.burnChecked || tag === TOKEN_IX.approveChecked
    // Authority position by layout: checked variants carry the mint at
    // index 1 and the authority last of the named accounts.
    const authorityIndex = tag === TOKEN_IX.burn || tag === TOKEN_IX.burnChecked ? 2 : checked ? 3 : 2
    if (!userAuthorizes(instruction, authorityIndex, userAddress)) {
      // Without the user's authority the token program cannot debit
      // the user's accounts; the instruction is inert for this check.
      return { ok: true, inputDebit: 0n }
    }
    // From here the instruction moves (or delegates) the user's funds.
    // Unchecked variants do not name the mint in the instruction, so
    // the mint cannot be proven to be the swap input — and a Jupiter
    // swap never needs a top-level user transfer/approve/burn anyway
    // (the input moves via CPI inside the Jupiter instruction). Fail
    // closed.
    if (!checked) {
      return reject(
        'the transaction contains a token transfer that does not identify its mint, so it cannot be verified against the swap.',
      )
    }
    const mint = accountAt(instruction, 1)
    if (mint !== inputMint) {
      return reject('the transaction would move a different token than the one you are swapping.')
    }
    const amount = readU64LE(data, 1)
    if (amount === undefined) {
      return reject('the transaction contains a malformed token instruction.')
    }
    if (tag === TOKEN_IX.approveChecked) {
      // An approve does not debit by itself, but it must stay inside
      // the swap: delegate involved in the route, amount within the
      // quoted input.
      const delegate = accountAt(instruction, 2)
      if (delegate === undefined || !jupiterAccounts.has(delegate)) {
        return reject('the transaction approves a delegate that is not part of the swap route.')
      }
      if (amount > inAmount) {
        return reject('the transaction approves more of the input token than the swap amount you entered.')
      }
      return { ok: true, inputDebit: 0n }
    }
    // transferChecked / burnChecked of the input mint under the user's
    // authority: a visible debit, bounded by the aggregate check.
    return { ok: true, inputDebit: amount }
  }

  // Any other token instruction (extensions, confidential transfers,
  // future tags) is unaccounted for in a swap transaction.
  return reject('the transaction contains an unexpected token instruction.')
}
