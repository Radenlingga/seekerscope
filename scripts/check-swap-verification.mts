// Offline checks for the pre-signing swap verification (v1.3.7,
// findings N8 + N9 + N10 + N13 + N17 + N19). Run with:
//   node scripts/check-swap-verification.mts
// Exits non-zero on the first failed assertion.
//
// Fresh clone? Run `npm ci` first — these checks import the project's
// dependencies (@solana/kit, @solana-program/token, ...) and fail with
// a module-not-found error until node_modules exists.
//
// The swap transaction is built by a server and was previously handed
// to the wallet with no inspection at all. Two layers now verify it
// before signing: a pure structural check of the decoded transaction
// (fee payer, program allowlist, token-instruction rules, visible
// debit bound) and a simulation check that compares the user's
// balance deltas against the quote through a (here mocked) RPC.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register(new URL('./alias-hooks.mjs', import.meta.url))

const kit = await import('@solana/kit')
const token = await import('@solana-program/token')
const system = await import('@solana-program/system')
const {
  JUPITER_V6_PROGRAM_ADDRESS,
  WRAPPED_SOL_MINT,
  deriveSwapAllowedSystemDestinations,
  verifySwapTransactionStructure,
} = await import('../src/features/swap/util/verify-swap-transaction.ts')
const { evaluateSwapSimulationDeltas, verifySwapBySimulation } =
  await import('../src/features/swap/util/verify-swap-simulation.ts')
const { buildSwapExpectation, deriveUserMinimumOut, enforcedMinimumOut } =
  await import('../src/features/swap/util/swap-expectation.ts')
const { executeJupiterSwap } = await import('../src/features/swap/util/execute-jupiter-swap.ts')
const { decimalsGuardStatus, hasDecimalsMismatch } = await import('../src/features/swap/util/decimals-guard.ts')
const { compareQuoteToReferencePrices, QUOTE_VALUE_WARNING_DEVIATION } =
  await import('../src/features/swap/util/quote-value-check.ts')
const { isHighPriceImpact, priceImpactPercent } = await import('../src/features/swap/util/price-impact.ts')
const { assertJupiterQuoteShape } = await import('../src/features/swap/data-access/jupiter-client.ts')

const { AccountRole, address, generateKeyPairSigner, getBase58Encoder } = kit
const {
  TOKEN_PROGRAM_ADDRESS,
  findAssociatedTokenPda,
  getApproveCheckedInstruction,
  getApproveInstruction,
  getCloseAccountInstruction,
  getCreateAssociatedTokenIdempotentInstruction,
  getSetAuthorityInstruction,
  getSyncNativeInstruction,
  getTransferCheckedInstruction,
  getTransferInstruction,
} = token
const { SYSTEM_PROGRAM_ADDRESS, getTransferSolInstruction, getTransferSolWithSeedInstruction } = system

let passed = 0
async function check(name: string, fn: () => void | Promise<void>) {
  await fn()
  passed += 1
  console.log(`ok - ${name}`)
}

const user = await generateKeyPairSigner()
const attacker = await generateKeyPairSigner()
const routeAccount = await generateKeyPairSigner()

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'

async function ata(owner: string, mint: string): Promise<string> {
  const [derived] = await findAssociatedTokenPda({
    mint: address(mint),
    owner: address(owner),
    tokenProgram: address(TOKEN_PROGRAM_ADDRESS),
  })
  return derived
}

const userUsdcAta = await ata(user.address, USDC)
const userJupAta = await ata(user.address, JUP)
const userBonkAta = await ata(user.address, BONK)
const userWsolAta = await ata(user.address, WRAPPED_SOL_MINT)

function jupiterInstruction(extraAccounts: readonly string[] = []) {
  return {
    accounts: [
      { address: address(userUsdcAta), role: AccountRole.WRITABLE },
      { address: address(userJupAta), role: AccountRole.WRITABLE },
      ...extraAccounts.map((value) => ({ address: address(value), role: AccountRole.WRITABLE })),
      { address: user.address, role: AccountRole.READONLY_SIGNER },
    ],
    data: new Uint8Array([0x64, 0x198, 0x1d, 0x74, 0x08, 0x00, 0x00, 0x00]),
    programAddress: address(JUPITER_V6_PROGRAM_ADDRESS),
  }
}

function computeBudgetInstruction() {
  return {
    accounts: [],
    data: new Uint8Array([2, 0x40, 0x0d, 0x03, 0x00]),
    programAddress: address('ComputeBudget111111111111111111111111111111'),
  }
}

function setComputeUnitLimitInstruction(units: number) {
  const data = new Uint8Array(5)
  data[0] = 2
  new DataView(data.buffer).setUint32(1, units, true)
  return { accounts: [], data, programAddress: address('ComputeBudget111111111111111111111111111111') }
}

function setComputeUnitPriceInstruction(microLamports: bigint) {
  const data = new Uint8Array(9)
  data[0] = 3
  new DataView(data.buffer).setBigUint64(1, microLamports, true)
  return { accounts: [], data, programAddress: address('ComputeBudget111111111111111111111111111111') }
}

function createAtaInstruction(owner: string, mint: string, ataAddress: string) {
  return getCreateAssociatedTokenIdempotentInstruction({
    ata: address(ataAddress),
    mint: address(mint),
    owner: address(owner),
    payer: user,
    tokenProgram: address(TOKEN_PROGRAM_ADDRESS),
  })
}

async function expectation(inputMint: string, outputMint: string, inAmount: bigint) {
  return {
    allowedSystemDestinations: await deriveSwapAllowedSystemDestinations({
      inputMint,
      userAddress: user.address,
    }),
    inAmount,
    inputMint,
    outputMint,
    userAddress: user.address,
  }
}

function view(instructions: readonly unknown[], feePayer: string = user.address) {
  return { feePayer, instructions }
}

const IN_AMOUNT = 400_000n

// --- Structural layer ---------------------------------------------------

await check('accepts a Jupiter-shaped token-to-token swap', async () => {
  const result = await verifySwapTransactionStructure(
    view([computeBudgetInstruction(), createAtaInstruction(user.address, JUP, userJupAta), jupiterInstruction()]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.deepEqual(result, { ok: true })
})

await check('rejects a transaction whose fee payer is not the user', async () => {
  const result = await verifySwapTransactionStructure(
    view([jupiterInstruction()], attacker.address),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /fee payer/)
})

await check('rejects a transaction with no Jupiter instruction', async () => {
  const result = await verifySwapTransactionStructure(
    view([computeBudgetInstruction(), createAtaInstruction(user.address, JUP, userJupAta)]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /no Jupiter/)
})

await check('rejects an instruction for a program outside the allowlist', async () => {
  const foreign = {
    accounts: [{ address: user.address, role: AccountRole.WRITABLE_SIGNER }],
    data: new Uint8Array([1, 2, 3]),
    programAddress: attacker.address,
  }
  const result = await verifySwapTransactionStructure(
    view([jupiterInstruction(), foreign]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /does not use/)
})

await check('rejects a top-level transferChecked of a different mint under user authority', async () => {
  const foreignTransfer = getTransferCheckedInstruction({
    amount: 1n,
    authority: user,
    decimals: 5,
    destination: address(userJupAta),
    mint: address(BONK),
    source: address(userBonkAta),
  })
  const result = await verifySwapTransactionStructure(
    view([jupiterInstruction(), foreignTransfer]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /different token/)
})

await check('rejects visible input-mint debits above the quoted amount in aggregate', async () => {
  const debit = (amount: bigint) =>
    getTransferCheckedInstruction({
      amount,
      authority: user,
      decimals: 6,
      destination: address(userJupAta),
      mint: address(USDC),
      source: address(userUsdcAta),
    })
  const result = await verifySwapTransactionStructure(
    view([jupiterInstruction(), debit(300_000n), debit(200_000n)]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /debit more/)
})

await check('accepts a visible input-mint debit within the quoted amount', async () => {
  const debit = getTransferCheckedInstruction({
    amount: IN_AMOUNT,
    authority: user,
    decimals: 6,
    destination: address(userJupAta),
    mint: address(USDC),
    source: address(userUsdcAta),
  })
  const result = await verifySwapTransactionStructure(
    view([jupiterInstruction(), debit]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.deepEqual(result, { ok: true })
})

await check('rejects an unchecked transfer under user authority (mint not identifiable)', async () => {
  const unchecked = getTransferInstruction({
    amount: 1n,
    authority: user,
    destination: address(userJupAta),
    source: address(userUsdcAta),
  })
  const result = await verifySwapTransactionStructure(
    view([jupiterInstruction(), unchecked]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /does not identify its mint/)
})

await check('rejects an unchecked approve under user authority', async () => {
  const uncheckedApprove = getApproveInstruction({
    amount: 1n,
    delegate: address(routeAccount.address),
    owner: user,
    source: address(userUsdcAta),
  })
  const result = await verifySwapTransactionStructure(
    view([jupiterInstruction([routeAccount.address]), uncheckedApprove]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /does not identify its mint/)
})

await check('rejects an approveChecked whose delegate is not part of the route', async () => {
  const approve = getApproveCheckedInstruction({
    amount: 1n,
    decimals: 6,
    delegate: address(attacker.address),
    mint: address(USDC),
    owner: user,
    source: address(userUsdcAta),
  })
  const result = await verifySwapTransactionStructure(
    view([jupiterInstruction(), approve]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /not part of the swap route/)
})

await check('rejects an approveChecked above the quoted amount even for a route delegate', async () => {
  const approve = getApproveCheckedInstruction({
    amount: IN_AMOUNT + 1n,
    decimals: 6,
    delegate: address(routeAccount.address),
    mint: address(USDC),
    owner: user,
    source: address(userUsdcAta),
  })
  const result = await verifySwapTransactionStructure(
    view([jupiterInstruction([routeAccount.address]), approve]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /approves more/)
})

await check('accepts an approveChecked for a route delegate within the quoted amount', async () => {
  const approve = getApproveCheckedInstruction({
    amount: IN_AMOUNT,
    decimals: 6,
    delegate: address(routeAccount.address),
    mint: address(USDC),
    owner: user,
    source: address(userUsdcAta),
  })
  const result = await verifySwapTransactionStructure(
    view([jupiterInstruction([routeAccount.address]), approve]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.deepEqual(result, { ok: true })
})

await check('rejects setAuthority over a user token account', async () => {
  const setAuthority = getSetAuthorityInstruction({
    authorityType: token.AuthorityType.AccountOwner,
    newAuthority: attacker.address,
    owned: address(userUsdcAta),
    owner: user,
  })
  const result = await verifySwapTransactionStructure(
    view([jupiterInstruction(), setAuthority]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /new authority/)
})

await check('accepts a SOL-input swap with the wrap transfer to the user wSOL ATA', async () => {
  const wrap = getTransferSolInstruction({ amount: 300_000_000n, destination: address(userWsolAta), source: user })
  const sync = getSyncNativeInstruction({ account: address(userWsolAta) })
  const result = await verifySwapTransactionStructure(
    view([
      computeBudgetInstruction(),
      wrap,
      sync,
      createAtaInstruction(user.address, USDC, userUsdcAta),
      jupiterInstruction(),
    ]),
    await expectation(WRAPPED_SOL_MINT, USDC, 300_000_000n),
  )
  assert.deepEqual(result, { ok: true })
})

await check('rejects a SOL transfer out of the user account to an unexpected destination', async () => {
  const drain = getTransferSolInstruction({ amount: 1_000n, destination: attacker.address, source: user })
  const result = await verifySwapTransactionStructure(
    view([jupiterInstruction(), drain]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /unexpected destination/)
})

await check('rejects a user-funded CreateAccount system instruction', async () => {
  const data = new Uint8Array(52)
  new DataView(data.buffer).setUint32(0, 0, true)
  const create = {
    accounts: [
      { address: user.address, role: AccountRole.WRITABLE_SIGNER },
      { address: attacker.address, role: AccountRole.WRITABLE_SIGNER },
    ],
    data,
    programAddress: address(SYSTEM_PROGRAM_ADDRESS),
  }
  const result = await verifySwapTransactionStructure(
    view([jupiterInstruction(), create]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /create a new account/)
})

await check('accepts the wSOL unwrap closeAccount paying the user, rejects one paying someone else', async () => {
  const closeToUser = getCloseAccountInstruction({
    account: address(userWsolAta),
    destination: user.address,
    owner: user,
  })
  const okResult = await verifySwapTransactionStructure(
    view([jupiterInstruction(), closeToUser]),
    await expectation(USDC, WRAPPED_SOL_MINT, IN_AMOUNT),
  )
  assert.deepEqual(okResult, { ok: true })
  const closeToAttacker = getCloseAccountInstruction({
    account: address(userWsolAta),
    destination: attacker.address,
    owner: user,
  })
  const badResult = await verifySwapTransactionStructure(
    view([jupiterInstruction(), closeToAttacker]),
    await expectation(USDC, WRAPPED_SOL_MINT, IN_AMOUNT),
  )
  assert.equal(badResult.ok, false)
  assert.match(badResult.ok === false ? badResult.reason : '', /pay a different address/)
})

await check('rejects creating an associated token account for a different owner', async () => {
  const foreignAta = await ata(attacker.address, JUP)
  const result = await verifySwapTransactionStructure(
    view([jupiterInstruction(), createAtaInstruction(attacker.address, JUP, foreignAta)]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /different owner/)
})

// --- Compute Budget contents (finding N10) -------------------------------

await check('accepts a Jupiter-style compute budget (limit plus a modest priority price)', async () => {
  // 600,000 units x 50,000 micro-lamports = 30,000 lamports of
  // priority fee, far inside the 0.02 SOL allowance.
  const result = await verifySwapTransactionStructure(
    view([setComputeUnitLimitInstruction(600_000), setComputeUnitPriceInstruction(50_000n), jupiterInstruction()]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.deepEqual(result, { ok: true })
})

await check('rejects a compute unit limit above the protocol maximum', async () => {
  const result = await verifySwapTransactionStructure(
    view([setComputeUnitLimitInstruction(1_400_001), jupiterInstruction()]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /compute units/)
})

await check('rejects a priority price whose implied fee exceeds the bounded allowance', async () => {
  // 1,400,000 units x 20 lamports per unit = 28,000,000 lamports,
  // above the 0.02 SOL overhead allowance.
  const result = await verifySwapTransactionStructure(
    view([
      setComputeUnitLimitInstruction(1_400_000),
      setComputeUnitPriceInstruction(20_000_000n),
      jupiterInstruction(),
    ]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /priority fee/)
})

await check('rejects a malformed compute budget price instruction', async () => {
  const malformed = {
    accounts: [],
    data: new Uint8Array([3, 0x01, 0x02]),
    programAddress: address('ComputeBudget111111111111111111111111111111'),
  }
  const result = await verifySwapTransactionStructure(
    view([malformed, jupiterInstruction()]),
    await expectation(USDC, JUP, IN_AMOUNT),
  )
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /malformed compute budget/)
})

// --- TransferWithSeed recipient index ------------------------------------
// Layout per @solana-program/system: [derivedSource, base, destination].
// The base at index 1 is the funder; the recipient is index 2. The old
// code read index 1 as the recipient (and skipped the instruction
// whenever the derived source was not the user, which is practically
// always), so a seeded drain to an attacker passed unexamined.

await check('rejects a TransferWithSeed whose recipient at account index 2 is unexpected', async () => {
  const seeded = getTransferSolWithSeedInstruction({
    amount: 1_000n,
    baseAccount: user,
    destination: attacker.address,
    fromOwner: address(SYSTEM_PROGRAM_ADDRESS),
    fromSeed: 'vault',
    source: address(routeAccount.address),
  })
  const result = await verifySwapTransactionStructure(
    view([jupiterInstruction(), seeded]),
    await expectation(WRAPPED_SOL_MINT, USDC, 300_000_000n),
  )
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /unexpected destination/)
})

await check('accepts a TransferWithSeed from the user base to the user wSOL ATA and counts its lamports', async () => {
  const seeded = (amount: bigint) =>
    getTransferSolWithSeedInstruction({
      amount,
      baseAccount: user,
      destination: address(userWsolAta),
      fromOwner: address(SYSTEM_PROGRAM_ADDRESS),
      fromSeed: 'vault',
      source: address(routeAccount.address),
    })
  const okResult = await verifySwapTransactionStructure(
    view([jupiterInstruction(), seeded(300_000_000n)]),
    await expectation(WRAPPED_SOL_MINT, USDC, 300_000_000n),
  )
  assert.deepEqual(okResult, { ok: true })
  // One lamport more and the aggregate SOL-out bound trips, proving
  // the seeded transfer's lamports are counted, not skipped.
  const overResult = await verifySwapTransactionStructure(
    view([jupiterInstruction(), seeded(300_000_001n)]),
    await expectation(WRAPPED_SOL_MINT, USDC, 300_000_000n),
  )
  assert.equal(overResult.ok, false)
  assert.match(overResult.ok === false ? overResult.reason : '', /send more SOL/)
})

// --- Simulation layer (mock RPC) ----------------------------------------

function tokenAccountData(mint: string, owner: string, amount: bigint): string {
  const bytes = new Uint8Array(165)
  bytes.set(getBase58Encoder().encode(mint), 0)
  bytes.set(getBase58Encoder().encode(owner), 32)
  for (let i = 0; i < 8; i++) {
    bytes[64 + i] = Number((amount >> BigInt(8 * i)) & 0xffn)
  }
  return Buffer.from(bytes).toString('base64')
}

interface MockPreAccount {
  amount: bigint
  mint: string
  program: 'token' | 'token-2022'
  pubkey: string
}

function createMockClient(params: {
  postLamports: bigint
  postState: ReadonlyMap<string, { amount: bigint; mint: string } | null>
  preAccounts: readonly MockPreAccount[]
  preLamports: bigint
  simErr?: unknown
  simThrows?: boolean
}) {
  const programFor = (program: 'token' | 'token-2022') =>
    program === 'token' ? TOKEN_PROGRAM_ADDRESS : 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
  return {
    rpc: {
      getBalance: () => ({
        send: async () => ({ context: { slot: 1 }, value: params.preLamports }),
      }),
      getTokenAccountsByOwner: (_owner: unknown, filter: { programId: string }) => ({
        send: async () => ({
          context: { slot: 1 },
          value: params.preAccounts
            .filter((entry) => programFor(entry.program) === filter.programId)
            .map((entry) => ({
              account: {
                data: [tokenAccountData(entry.mint, user.address, entry.amount), 'base64'],
                executable: false,
                lamports: 2_039_280n,
                owner: programFor(entry.program),
                space: 165n,
              },
              pubkey: entry.pubkey,
            })),
        }),
      }),
      simulateTransaction: (_transaction: unknown, config: { accounts: { addresses: readonly string[] } }) => ({
        send: async () => {
          if (params.simThrows) {
            throw new Error('mock RPC failure')
          }
          return {
            context: { slot: 1 },
            value: {
              accounts: config.accounts.addresses.map((accountAddress) => {
                if (accountAddress === user.address) {
                  return {
                    data: ['', 'base64'],
                    executable: false,
                    lamports: params.postLamports,
                    owner: SYSTEM_PROGRAM_ADDRESS,
                    space: 0n,
                  }
                }
                const post = params.postState.get(accountAddress)
                if (!post) {
                  return null
                }
                return {
                  data: [tokenAccountData(post.mint, user.address, post.amount), 'base64'],
                  executable: false,
                  lamports: 2_039_280n,
                  owner: TOKEN_PROGRAM_ADDRESS,
                  space: 165n,
                }
              }),
              err: params.simErr ?? null,
              logs: [],
              unitsConsumed: 1_000n,
            },
          }
        },
      }),
    },
  }
}

const dummyTransaction = kit.compileTransaction(
  kit.pipe(
    kit.createTransactionMessage({ version: 0 }),
    (message) => kit.setTransactionMessageFeePayer(user.address, message),
    (message) =>
      kit.setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: 'EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N', lastValidBlockHeight: 1_000n },
        message,
      ),
    (message) => kit.appendTransactionMessageInstructions([jupiterInstruction()], message),
  ),
)

function basePreAccounts(): MockPreAccount[] {
  return [
    { amount: 1_000_000n, mint: USDC, program: 'token', pubkey: userUsdcAta },
    { amount: 500n, mint: JUP, program: 'token', pubkey: userJupAta },
    { amount: 777n, mint: BONK, program: 'token', pubkey: userBonkAta },
  ]
}

function basePostState(overrides: Record<string, { amount: bigint; mint: string } | null> = {}) {
  return new Map<string, { amount: bigint; mint: string } | null>([
    [userUsdcAta, { amount: 600_000n, mint: USDC }],
    [userJupAta, { amount: 250_500n, mint: JUP }],
    [userBonkAta, { amount: 777n, mint: BONK }],
    ...Object.entries(overrides),
  ])
}

const tokenExpectation = {
  inAmount: IN_AMOUNT,
  inputMint: USDC,
  otherAmountThreshold: 240_000n,
  outputMint: JUP,
  userAddress: user.address,
}

await check('simulation accepts deltas matching the quote', async () => {
  const client = createMockClient({
    postLamports: 4_997_900_000n,
    postState: basePostState(),
    preAccounts: basePreAccounts(),
    preLamports: 5_000_000_000n,
  })
  await verifySwapBySimulation({
    client: client as never,
    expectation: tokenExpectation,
    transaction: dummyTransaction,
  })
})

await check('simulation rejects an output credit below the quote threshold', async () => {
  const client = createMockClient({
    postLamports: 4_997_900_000n,
    postState: basePostState({ [userJupAta]: { amount: 200_000n, mint: JUP } }),
    preAccounts: basePreAccounts(),
    preLamports: 5_000_000_000n,
  })
  await assert.rejects(
    verifySwapBySimulation({ client: client as never, expectation: tokenExpectation, transaction: dummyTransaction }),
    /credits less/,
  )
})

await check('simulation rejects an input debit larger than the quoted amount', async () => {
  const client = createMockClient({
    postLamports: 4_997_900_000n,
    postState: basePostState({ [userUsdcAta]: { amount: 500_000n, mint: USDC } }),
    preAccounts: basePreAccounts(),
    preLamports: 5_000_000_000n,
  })
  await assert.rejects(
    verifySwapBySimulation({ client: client as never, expectation: tokenExpectation, transaction: dummyTransaction }),
    /does not debit exactly/,
  )
})

await check('simulation rejects a decrease in an unrelated token account', async () => {
  const client = createMockClient({
    postLamports: 4_997_900_000n,
    postState: basePostState({ [userBonkAta]: { amount: 776n, mint: BONK } }),
    preAccounts: basePreAccounts(),
    preLamports: 5_000_000_000n,
  })
  await assert.rejects(
    verifySwapBySimulation({ client: client as never, expectation: tokenExpectation, transaction: dummyTransaction }),
    /another of your token accounts/,
  )
})

await check('simulation rejects when the simulated transaction itself errors', async () => {
  const client = createMockClient({
    postLamports: 4_997_900_000n,
    postState: basePostState(),
    preAccounts: basePreAccounts(),
    preLamports: 5_000_000_000n,
    simErr: { InstructionError: [1, { Custom: 1 }] },
  })
  await assert.rejects(
    verifySwapBySimulation({ client: client as never, expectation: tokenExpectation, transaction: dummyTransaction }),
    /verification simulation failed/,
  )
})

await check('simulation fails closed when the RPC call itself fails', async () => {
  const client = createMockClient({
    postLamports: 4_997_900_000n,
    postState: basePostState(),
    preAccounts: basePreAccounts(),
    preLamports: 5_000_000_000n,
    simThrows: true,
  })
  await assert.rejects(
    verifySwapBySimulation({ client: client as never, expectation: tokenExpectation, transaction: dummyTransaction }),
    /could not be verified by simulation/,
  )
})

const solExpectation = {
  inAmount: 300_000_000n,
  inputMint: WRAPPED_SOL_MINT,
  otherAmountThreshold: 500_000_000n,
  outputMint: USDC,
  userAddress: user.address,
}

function solPreAccounts(): MockPreAccount[] {
  return [
    { amount: 500_000_000n, mint: WRAPPED_SOL_MINT, program: 'token', pubkey: userWsolAta },
    { amount: 100_000_000n, mint: USDC, program: 'token', pubkey: userUsdcAta },
  ]
}

await check('simulation accepts a SOL-input swap with the wSOL account closed (combined bucket)', async () => {
  const client = createMockClient({
    // 2.0 SOL + 0.5 wSOL returned on close - 0.3 swap - fee/rent.
    postLamports: 2_187_960_720n,
    postState: new Map<string, { amount: bigint; mint: string } | null>([
      [userUsdcAta, { amount: 600_000_000n, mint: USDC }],
    ]),
    preAccounts: solPreAccounts(),
    preLamports: 2_000_000_000n,
  })
  await verifySwapBySimulation({ client: client as never, expectation: solExpectation, transaction: dummyTransaction })
})

await check('simulation rejects a SOL-input swap whose combined SOL loss exceeds the bound', async () => {
  const client = createMockClient({
    postLamports: 1_500_000_000n,
    postState: new Map<string, { amount: bigint; mint: string } | null>([
      [userUsdcAta, { amount: 600_000_000n, mint: USDC }],
    ]),
    preAccounts: solPreAccounts(),
    preLamports: 2_000_000_000n,
  })
  await assert.rejects(
    verifySwapBySimulation({ client: client as never, expectation: solExpectation, transaction: dummyTransaction }),
    /more SOL leaving/,
  )
})

// --- User anchor (finding N9) ----------------------------------------------
// The N8 layers originally measured the transaction against the
// quote's own inAmount / otherAmountThreshold — numbers from the same
// server response as the transaction. A response claiming the whole
// balance as inAmount and 0 as the threshold was consistent with
// itself and passed both layers. The expectation is now built from
// the user's side: the typed amount and the user's own slippage.

function quoteFixture(overrides: Record<string, unknown> = {}) {
  return {
    inAmount: '400000',
    inputMint: USDC,
    otherAmountThreshold: '0',
    outAmount: '250000',
    outputMint: JUP,
    priceImpactPct: '0.1',
    routePlan: [],
    slippageBps: 50,
    ...overrides,
  }
}

await check('derives the user minimum-out from the displayed outAmount and the user slippage', () => {
  assert.equal(deriveUserMinimumOut(250_000n, 50), 248_750n)
  assert.equal(deriveUserMinimumOut(250_000n, 300), 242_500n)
  assert.equal(deriveUserMinimumOut(1_000_000n, 0), 1_000_000n)
  // Finding N57: the bound rounds UP, so a small output never
  // collapses to a zero floor (the floor arithmetic gave 0 for
  // outAmount 1 at 50 bps and 99 for 100).
  assert.equal(deriveUserMinimumOut(1n, 50), 1n)
  assert.equal(deriveUserMinimumOut(2n, 50), 2n)
  assert.equal(deriveUserMinimumOut(100n, 50), 100n)
  assert.equal(deriveUserMinimumOut(0n, 50), 0n)
})

await check('a zero-output quote anchors no expectation and passes no simulation (finding N57)', () => {
  const base = {
    expectedInAmount: IN_AMOUNT,
    expectedInputMint: USDC,
    expectedOutputMint: JUP,
    slippageBps: 50,
    userAddress: user.address,
  }
  // Accio's exact cases, executed against the repo's own functions
  // before the fix: out 0 and out 1 both produced a zero threshold
  // and a passing zero-credit simulation; out 100 was already right.
  assert.throws(
    () =>
      buildSwapExpectation({ ...base, quote: quoteFixture({ outAmount: '0', otherAmountThreshold: '0' }) as never }),
    /quoted zero output/,
  )
  assert.throws(
    () =>
      buildSwapExpectation({
        ...base,
        quote: quoteFixture({ outAmount: '100', otherAmountThreshold: '0' }) as never,
        slippageBps: 10_000,
      }),
    /works out to zero/,
  )
  const deltas = (expectation: never, jupPost: bigint) =>
    evaluateSwapSimulationDeltas({
      expectation,
      postLamports: 4_997_900_000n,
      postTokenAccounts: [
        { accountAddress: userUsdcAta, amount: 600_000n, mint: USDC },
        { accountAddress: userJupAta, amount: jupPost, mint: JUP },
      ],
      preLamports: 5_000_000_000n,
      preTokenAccounts: [
        { accountAddress: userUsdcAta, amount: 1_000_000n, mint: USDC },
        { accountAddress: userJupAta, amount: 500n, mint: JUP },
      ],
    })
  const oneOut = buildSwapExpectation({
    ...base,
    quote: quoteFixture({ outAmount: '1', otherAmountThreshold: '0' }) as never,
  })
  assert.equal(oneOut.otherAmountThreshold, 1n)
  assert.equal(deltas(oneOut as never, 500n).ok, false, 'a zero credit against a 1-unit minimum is rejected')
  assert.equal(deltas(oneOut as never, 501n).ok, true, 'a 1-unit credit against a 1-unit minimum passes')
  const hundredOut = buildSwapExpectation({
    ...base,
    quote: quoteFixture({ outAmount: '100', otherAmountThreshold: '0' }) as never,
  })
  assert.equal(hundredOut.otherAmountThreshold, 100n)
  assert.equal(deltas(hundredOut as never, 599n).ok, false, 'a 99-unit credit against a 100-unit minimum is rejected')
  assert.equal(deltas(hundredOut as never, 600n).ok, true, 'a 100-unit credit against a 100-unit minimum passes')
  // Even a hand-built expectation cannot verify against zero.
  const zeroThreshold = { ...tokenExpectation, otherAmountThreshold: 0n }
  assert.equal(deltas(zeroThreshold as never, 250_500n).ok, false, 'a zero-threshold expectation is rejected outright')
  // And the swap button itself stays disabled for such a quote.
  const entrySource = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')
  assert.ok(
    entrySource.includes('Number(quote.data.outAmount) > 0'),
    'the screen derives a usable quote from a positive output amount',
  )
  assert.ok(
    entrySource
      .replace(/\s+/g, ' ')
      .includes('disabled={!hasUsableQuote || decimalsCheckFailed || !isMainnet || isSwapping}'),
    'the swap button is disabled while the quote pays nothing',
  )
})

await check('a failed decimals read stops the swap instead of silently disabling the guard (finding N58)', () => {
  // The verdict matrix: error is a refusal, loading is not, a known
  // disagreement stays the mismatch stop, agreement passes.
  assert.equal(decimalsGuardStatus({ isError: true, onChainDecimals: undefined, usedDecimals: 6 }), 'failed')
  assert.equal(decimalsGuardStatus({ isError: true, onChainDecimals: 6, usedDecimals: 6 }), 'failed')
  assert.equal(decimalsGuardStatus({ isError: false, onChainDecimals: undefined, usedDecimals: 6 }), 'ok')
  assert.equal(decimalsGuardStatus({ isError: false, onChainDecimals: 6, usedDecimals: 6 }), 'ok')
  assert.equal(decimalsGuardStatus({ isError: false, onChainDecimals: 8, usedDecimals: 18 }), 'mismatch')
  assert.equal(decimalsGuardStatus({ isError: true, onChainDecimals: 8, usedDecimals: 18 }), 'mismatch')
  const entrySource = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')
  assert.ok(entrySource.includes('inputMintDecimals.isError'), 'the screen reads the input query error state')
  assert.ok(entrySource.includes('outputMintDecimals.isError'), 'the screen reads the output query error state')
  assert.ok(
    entrySource.replace(/\s+/g, ' ').includes("if (decimalsCheckFailed) { setSwapError(t('swap.decimalsCheckFailed'))"),
    'onSwap refuses at press time while a decimals read has failed',
  )
  assert.ok(
    entrySource.includes("title={t('swap.decimalsCheckFailedTitle')}"),
    'the failed check raises its own visible alert, titled from the dictionaries',
  )
  const i18nSource = readFileSync(new URL('../src/features/shell/data-access/i18n.ts', import.meta.url), 'utf8')
  const localesSource = readFileSync(
    new URL('../src/features/shell/data-access/i18n-locales.ts', import.meta.url),
    'utf8',
  )
  for (const key of ['swap.decimalsCheckFailedTitle', 'swap.decimalsCheckFailed']) {
    assert.equal(i18nSource.split(`'${key}'`).length - 1, 2, `${key} exists in both dictionaries of i18n.ts`)
    assert.equal(localesSource.split(`'${key}'`).length - 1, 6, `${key} exists in all six locale dictionaries`)
  }
})

await check('anchors the expectation to the typed amount; the user bound overrides a looser server threshold', () => {
  const anchored = buildSwapExpectation({
    expectedInAmount: IN_AMOUNT,
    expectedInputMint: USDC,
    expectedOutputMint: JUP,
    quote: quoteFixture() as never,
    slippageBps: 50,
    userAddress: user.address,
  })
  assert.equal(anchored.inAmount, IN_AMOUNT)
  // The server claimed a threshold of 0; the user's own bound
  // (250,000 displayed out at 0.5% slippage) is what binds.
  assert.equal(anchored.otherAmountThreshold, 248_750n)
  assert.equal(anchored.inputMint, USDC)
  assert.equal(anchored.outputMint, JUP)
  assert.equal(anchored.userAddress, user.address)
})

await check('keeps a stricter server threshold when it exceeds the user bound', () => {
  const anchored = buildSwapExpectation({
    expectedInAmount: IN_AMOUNT,
    expectedInputMint: USDC,
    expectedOutputMint: JUP,
    quote: quoteFixture({ otherAmountThreshold: '249500' }) as never,
    slippageBps: 50,
    userAddress: user.address,
  })
  assert.equal(anchored.otherAmountThreshold, 249_500n)
})

await check('rejects a quote claiming a larger inAmount than the user typed (the whole-balance claim)', () => {
  assert.throws(
    () =>
      buildSwapExpectation({
        expectedInAmount: IN_AMOUNT,
        expectedInputMint: USDC,
        expectedOutputMint: JUP,
        quote: quoteFixture({ inAmount: '1000000', otherAmountThreshold: '0' }) as never,
        slippageBps: 50,
        userAddress: user.address,
      }),
    /different input amount/,
  )
})

await check('rejects a quote claiming a smaller inAmount than the user typed', () => {
  assert.throws(
    () =>
      buildSwapExpectation({
        expectedInAmount: IN_AMOUNT,
        expectedInputMint: USDC,
        expectedOutputMint: JUP,
        quote: quoteFixture({ inAmount: '399999' }) as never,
        slippageBps: 50,
        userAddress: user.address,
      }),
    /different input amount/,
  )
})

await check('executeJupiterSwap rejects a mismatched quote before fetching the swap transaction', async () => {
  const originalFetch = globalThis.fetch
  let fetchCalls = 0
  globalThis.fetch = (async () => {
    fetchCalls += 1
    throw new Error('fetch must not be reached')
  }) as typeof fetch
  try {
    await assert.rejects(
      executeJupiterSwap({
        account: { address: user.address } as never,
        client: {} as never,
        expectedInAmount: IN_AMOUNT,
        expectedInputMint: USDC,
        expectedOutputMint: JUP,
        quote: quoteFixture({ inAmount: '1000000' }) as never,
        signAndSendTransactions: (async () => {
          throw new Error('the wallet must not be asked')
        }) as never,
        slippageBps: 50,
      }),
      /different input amount/,
    )
    assert.equal(fetchCalls, 0)
  } finally {
    globalThis.fetch = originalFetch
  }
})

await check('rejects a quote whose input mint differs from the token the user selected', () => {
  assert.throws(
    () =>
      buildSwapExpectation({
        expectedInAmount: IN_AMOUNT,
        expectedInputMint: USDC,
        expectedOutputMint: JUP,
        quote: quoteFixture({ inputMint: USDT }) as never,
        slippageBps: 50,
        userAddress: user.address,
      }),
    /different input token/,
  )
})

await check('rejects a quote whose output mint differs at equal decimals (USDT quoted for a USDC selection)', () => {
  // The Accio N13 case: the user selected USDC as the output, the
  // response quotes USDT instead. Both are 6-decimal tokens, so the
  // typed inAmount still matches and the amount anchor alone would
  // have let this through — the pair anchor is what rejects it.
  assert.throws(
    () =>
      buildSwapExpectation({
        expectedInAmount: IN_AMOUNT,
        expectedInputMint: USDC,
        expectedOutputMint: USDC,
        quote: quoteFixture({ outputMint: USDT }) as never,
        slippageBps: 50,
        userAddress: user.address,
      }),
    /different output token/,
  )
})

await check('executeJupiterSwap rejects an input-mint mismatch before fetching the swap transaction', async () => {
  const originalFetch = globalThis.fetch
  let fetchCalls = 0
  globalThis.fetch = (async () => {
    fetchCalls += 1
    throw new Error('fetch must not be reached')
  }) as typeof fetch
  try {
    await assert.rejects(
      executeJupiterSwap({
        account: { address: user.address } as never,
        client: {} as never,
        expectedInAmount: IN_AMOUNT,
        expectedInputMint: USDC,
        expectedOutputMint: JUP,
        quote: quoteFixture({ inputMint: USDT }) as never,
        signAndSendTransactions: (async () => {
          throw new Error('the wallet must not be asked')
        }) as never,
        slippageBps: 50,
      }),
      /different input token/,
    )
    assert.equal(fetchCalls, 0)
  } finally {
    globalThis.fetch = originalFetch
  }
})

await check('executeJupiterSwap rejects an output-mint mismatch before fetching the swap transaction', async () => {
  const originalFetch = globalThis.fetch
  let fetchCalls = 0
  globalThis.fetch = (async () => {
    fetchCalls += 1
    throw new Error('fetch must not be reached')
  }) as typeof fetch
  try {
    await assert.rejects(
      executeJupiterSwap({
        account: { address: user.address } as never,
        client: {} as never,
        expectedInAmount: IN_AMOUNT,
        expectedInputMint: USDC,
        expectedOutputMint: USDC,
        quote: quoteFixture({ outputMint: USDT }) as never,
        signAndSendTransactions: (async () => {
          throw new Error('the wallet must not be asked')
        }) as never,
        slippageBps: 50,
      }),
      /different output token/,
    )
    assert.equal(fetchCalls, 0)
  } finally {
    globalThis.fetch = originalFetch
  }
})

await check('the structural layer measures visible debits against the anchored typed amount', async () => {
  const anchored = buildSwapExpectation({
    expectedInAmount: IN_AMOUNT,
    expectedInputMint: USDC,
    expectedOutputMint: JUP,
    quote: quoteFixture() as never,
    slippageBps: 50,
    userAddress: user.address,
  })
  const structuralExpectation = {
    ...anchored,
    allowedSystemDestinations: (await expectation(USDC, JUP, IN_AMOUNT)).allowedSystemDestinations,
  }
  const debit = getTransferCheckedInstruction({
    amount: IN_AMOUNT + 1n,
    authority: user,
    decimals: 6,
    destination: address(userJupAta),
    mint: address(USDC),
    source: address(userUsdcAta),
  })
  const result = await verifySwapTransactionStructure(view([jupiterInstruction(), debit]), structuralExpectation)
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.reason : '', /debit more/)
})

await check('simulation rejects an output below the user bound even when the server threshold is zero', async () => {
  const anchored = buildSwapExpectation({
    expectedInAmount: IN_AMOUNT,
    expectedInputMint: USDC,
    expectedOutputMint: JUP,
    quote: quoteFixture() as never,
    slippageBps: 50,
    userAddress: user.address,
  })
  const client = createMockClient({
    postLamports: 4_997_900_000n,
    // JUP delta +248,500: above the server's claimed threshold of 0,
    // below the user's bound of 248,750.
    postState: basePostState({ [userJupAta]: { amount: 249_000n, mint: JUP } }),
    preAccounts: basePreAccounts(),
    preLamports: 5_000_000_000n,
  })
  await assert.rejects(
    verifySwapBySimulation({ client: client as never, expectation: anchored, transaction: dummyTransaction }),
    /credits less/,
  )
})

await check('simulation accepts an output at or above the user bound', async () => {
  const anchored = buildSwapExpectation({
    expectedInAmount: IN_AMOUNT,
    expectedInputMint: USDC,
    expectedOutputMint: JUP,
    quote: quoteFixture() as never,
    slippageBps: 50,
    userAddress: user.address,
  })
  const client = createMockClient({
    postLamports: 4_997_900_000n,
    // JUP delta +249,000 >= the user's bound of 248,750.
    postState: basePostState({ [userJupAta]: { amount: 249_500n, mint: JUP } }),
    preAccounts: basePreAccounts(),
    preLamports: 5_000_000_000n,
  })
  await verifySwapBySimulation({ client: client as never, expectation: anchored, transaction: dummyTransaction })
})

await check('the decimals guard fires only when a known on-chain value disagrees (finding N17)', () => {
  // Still loading: nothing to compare, no stop.
  assert.equal(hasDecimalsMismatch(6, undefined), false)
  // Agreement: no stop.
  assert.equal(hasDecimalsMismatch(6, 6), false)
  assert.equal(hasDecimalsMismatch(9, 9), false)
  // The finding itself: the catalog's 18 against the mint's 8.
  assert.equal(hasDecimalsMismatch(18, 8), true)
  assert.equal(hasDecimalsMismatch(6, 9), true)
})

await check('the decimals mismatch message names both values and the stop (finding N17)', () => {
  // The text moved into the i18n dictionaries (finding N19's round);
  // the English template, interpolated the way the screen does it,
  // must reproduce the exact sentence the guard used to build.
  const i18nSource = readFileSync(new URL('../src/features/shell/data-access/i18n.ts', import.meta.url), 'utf8')
  const payTemplate = i18nSource.match(/'swap\.decimalsMismatchPay':\s*'([^']+)'/)?.[1]
  assert.ok(payTemplate, 'the pay-side mismatch template exists in the dictionaries')
  const message = payTemplate.replace('{used}', '18').replace('{symbol}', 'AMDX').replace('{onChain}', '8')
  assert.equal(
    message,
    'Swap stopped: this app carries 18 decimals for AMDX, but the mint on-chain has 8. ' +
      'With the wrong decimals, the amount taken from your wallet would not match the amount shown, ' +
      'so nothing was quoted or signed.',
  )
  const receiveTemplate = i18nSource.match(/'swap\.decimalsMismatchReceive':\s*'([^']+)'/)?.[1]
  assert.ok(receiveTemplate, 'the receive-side mismatch template exists in the dictionaries')
  assert.ok(receiveTemplate.includes('the amount you receive'), 'the receive template names the receive side')
})

await check('the swap screen wiring stops the quote and the swap on a decimals mismatch (finding N17)', () => {
  const entrySource = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')
  assert.ok(
    entrySource.includes('useMintDecimals(client, inputToken.mint)'),
    'the screen reads the on-chain decimals of the selected input mint',
  )
  assert.ok(
    entrySource.includes('hasDecimalsMismatch(inputToken.decimals, inputMintDecimals.data)'),
    'the mismatch is computed from the decimals the screen would parse with',
  )
  assert.ok(
    entrySource
      .replace(/\s+/g, ' ')
      .includes('amount && !inputDecimalsMismatch && !outputDecimalsMismatch && !decimalsCheckFailed &&'),
    'the quote parameters are withheld while the mismatch stands — no quote is fetched',
  )
  assert.ok(
    entrySource.includes('if (inputDecimalsMismatch && inputMintDecimals.data !== undefined)'),
    'onSwap re-checks the guard at press time',
  )
  assert.ok(
    entrySource.includes("title={t('swap.decimalsMismatchTitle')}"),
    'the mismatch raises a visible alert on the screen, titled from the dictionaries',
  )
  assert.ok(!entrySource.includes('title="Token data mismatch"'), 'no hardcoded English title remains on the screen')
  const messageUses = entrySource.match(/decimalsMismatchText\('pay', inputToken/g) ?? []
  assert.equal(messageUses.length, 2, 'the alert and the press-time refusal carry the same message')
})

await check('the output side is guarded by the same decimals rule (finding N19)', () => {
  const entrySource = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')
  assert.ok(
    entrySource.includes('useMintDecimals(client, effectiveOutput.mint)'),
    'the screen reads the on-chain decimals of the effective output mint',
  )
  assert.ok(
    entrySource.includes('hasDecimalsMismatch(effectiveOutput.decimals, outputMintDecimals.data)'),
    'the output mismatch is computed from the decimals the receive figures are formatted with',
  )
  assert.ok(
    entrySource
      .replace(/\s+/g, ' ')
      .includes('amount && !inputDecimalsMismatch && !outputDecimalsMismatch && !decimalsCheckFailed &&'),
    'the quote parameters are withheld while the output mismatch stands — no quote is fetched',
  )
  assert.ok(
    entrySource.includes('if (outputDecimalsMismatch && outputMintDecimals.data !== undefined)'),
    'onSwap re-checks the output guard at press time',
  )
  const messageUses = entrySource.match(/decimalsMismatchText\('receive', effectiveOutput/g) ?? []
  assert.equal(messageUses.length, 2, 'the output alert and the press-time refusal carry the same message')
})

await check('the mismatch warning is present in all 8 dictionaries with its placeholders', () => {
  const combined =
    readFileSync(new URL('../src/features/shell/data-access/i18n.ts', import.meta.url), 'utf8') +
    readFileSync(new URL('../src/features/shell/data-access/i18n-locales.ts', import.meta.url), 'utf8')
  for (const key of ['swap.decimalsMismatchTitle', 'swap.decimalsMismatchPay', 'swap.decimalsMismatchReceive']) {
    const uses = combined.match(new RegExp(`'${key}':`, 'g')) ?? []
    assert.equal(uses.length, 8, `${key} is defined in every one of the 8 dictionaries`)
  }
  for (const key of ['swap.decimalsMismatchPay', 'swap.decimalsMismatchReceive']) {
    const values = [...combined.matchAll(new RegExp(`'${key}':\\s*'([^']+)'`, 'g'))].map((m) => m[1])
    assert.equal(values.length, 8, `${key} has a value in every dictionary`)
    for (const value of values) {
      assert.ok(
        value.includes('{used}') && value.includes('{symbol}') && value.includes('{onChain}'),
        `${key} keeps the {used}/{symbol}/{onChain} placeholders in every language`,
      )
    }
  }
})

await check('quote value witness (N22): small deviation stays silent, gross shortfall warns', () => {
  assert.equal(QUOTE_VALUE_WARNING_DEVIATION, 0.25)
  // Pay 100 USDC (6 decimals, $1) for 0.5 SOL (9 decimals, $200):
  // both sides worth $100 at reference prices — no warning.
  const fair = compareQuoteToReferencePrices({
    inAmount: '100000000',
    inputDecimals: 6,
    inputPriceUsd: 1,
    outAmount: '500000000',
    outputDecimals: 9,
    outputPriceUsd: 200,
  })
  assert.ok(fair)
  assert.equal(fair.warns, false)
  assert.ok(Math.abs(fair.deviation) < 0.001)
  // Same payment, only 0.2 SOL back: output worth $40 against $100
  // in — a 60% shortfall, far outside the wide tolerance band.
  const inflated = compareQuoteToReferencePrices({
    inAmount: '100000000',
    inputDecimals: 6,
    inputPriceUsd: 1,
    outAmount: '200000000',
    outputDecimals: 9,
    outputPriceUsd: 200,
  })
  assert.ok(inflated)
  assert.equal(inflated.warns, true)
  assert.ok(Math.abs(inflated.deviation - 0.6) < 0.001)
  assert.equal(inflated.inputValueUsd, 100)
  assert.equal(inflated.outputValueUsd, 40)
})

await check('quote value witness (N22): a missing reference price disables the check, never fabricates one', () => {
  const base = { inAmount: '100000000', inputDecimals: 6, outAmount: '200000000', outputDecimals: 9 }
  assert.equal(compareQuoteToReferencePrices({ ...base, inputPriceUsd: undefined, outputPriceUsd: 200 }), undefined)
  assert.equal(compareQuoteToReferencePrices({ ...base, inputPriceUsd: 1, outputPriceUsd: undefined }), undefined)
  assert.equal(compareQuoteToReferencePrices({ ...base, inputPriceUsd: 0, outputPriceUsd: 200 }), undefined)
})

await check(
  'quote value witness (N22): the panel renders the warning from the dictionaries and never gates the swap on it',
  () => {
    const entrySource = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')
    assert.ok(entrySource.includes('compareQuoteToReferencePrices({'), 'the panel runs the reference comparison')
    assert.ok(
      entrySource.includes("title={t('swap.quoteValueWarningTitle')}"),
      'the warning title comes from the dictionaries',
    )
    assert.ok(entrySource.includes("t('swap.quoteValueWarning')"), 'the warning text comes from the dictionaries')
    assert.ok(entrySource.includes('quoteValueCheck?.warns'), 'the alert renders only when the comparison warns')
    // Warning only: the swap button's disabled state must not consult it.
    const buttonLine = entrySource.match(/<ShellUiGradientButton[^>]*>/)?.[0] ?? ''
    assert.ok(!buttonLine.includes('quoteValueCheck'), 'the swap button is not gated by the value witness')
    const combined =
      readFileSync(new URL('../src/features/shell/data-access/i18n.ts', import.meta.url), 'utf8') +
      readFileSync(new URL('../src/features/shell/data-access/i18n-locales.ts', import.meta.url), 'utf8')
    for (const key of ['swap.quoteValueWarningTitle', 'swap.quoteValueWarning']) {
      const uses = combined.match(new RegExp(`'${key}':`, 'g')) ?? []
      assert.equal(uses.length, 8, `${key} is defined in every one of the 8 dictionaries`)
    }
    const values = [...combined.matchAll(/'swap\.quoteValueWarning':\s*'([^']+)'/g)].map((m) => m[1])
    assert.equal(values.length, 8)
    for (const value of values) {
      assert.ok(
        value.includes('{quoteValue}') && value.includes('{referenceValue}'),
        'both value placeholders survive in every language',
      )
    }
  },
)

await check('price impact (N23): the Jupiter fraction converts to a real percent', () => {
  // The live-proven value: 0.7010568 is the fraction for a 70.1% impact.
  const severe = priceImpactPercent('0.7010568')
  assert.ok(severe !== undefined && Math.abs(severe - 70.10568) < 0.0001)
  assert.equal(isHighPriceImpact(severe), true)
  const mild = priceImpactPercent('0.018')
  assert.ok(mild !== undefined && Math.abs(mild - 1.8) < 0.0001)
  assert.equal(isHighPriceImpact(mild), false)
  // Exactly at the threshold does not warn (the rule is strictly above).
  assert.equal(isHighPriceImpact(priceImpactPercent('0.03')), false)
  assert.equal(isHighPriceImpact(priceImpactPercent('0.0301')), true)
})

await check('price impact (N23): invalid input is unknown, never a NaN percent', () => {
  assert.equal(priceImpactPercent('not-a-number'), undefined)
  assert.equal(priceImpactPercent(''), undefined)
  assert.equal(priceImpactPercent(undefined), undefined)
  assert.equal(priceImpactPercent(Number.NaN), undefined)
  assert.equal(isHighPriceImpact(undefined), false)
})

await check('quote shape guard (N23 rider): malformed quote bodies fail through the error path', () => {
  const good = { inAmount: '100', otherAmountThreshold: '249', outAmount: '250', routePlan: [] }
  assert.equal(assertJupiterQuoteShape(good), good as never)
  assert.throws(() => assertJupiterQuoteShape({ outAmount: '250', routePlan: [] }), /malformed quote/)
  assert.throws(() => assertJupiterQuoteShape({ inAmount: 100, outAmount: '250', routePlan: [] }), /malformed quote/)
  assert.throws(() => assertJupiterQuoteShape({ inAmount: '100', outAmount: '250' }), /malformed quote/)
  assert.throws(() => assertJupiterQuoteShape(null), /malformed quote/)
  assert.throws(() => assertJupiterQuoteShape('a string'), /malformed quote/)
  // Finding N59: route plan elements are shape-checked too — a
  // non-object step, a missing swapInfo, or a non-string label (the
  // fixture that used to render as [object Object]) all fail the
  // quote, while a well-formed step passes.
  const withStep = (step: unknown) => ({
    inAmount: '100',
    otherAmountThreshold: '249',
    outAmount: '250',
    routePlan: [step],
  })
  assert.equal(assertJupiterQuoteShape(withStep({ swapInfo: { label: 'Orca' } })).routePlan.length, 1)
  assert.equal(assertJupiterQuoteShape(withStep({ swapInfo: {} })).routePlan.length, 1)
  assert.throws(() => assertJupiterQuoteShape(withStep({ swapInfo: { label: { evil: true } } })), /malformed quote/)
  assert.throws(() => assertJupiterQuoteShape(withStep({ swapInfo: { label: 42 } })), /malformed quote/)
  assert.throws(() => assertJupiterQuoteShape(withStep({})), /malformed quote/)
  assert.throws(() => assertJupiterQuoteShape(withStep('Orca')), /malformed quote/)
  assert.throws(() => assertJupiterQuoteShape(withStep(null)), /malformed quote/)
})

await check('quote shape guard (N61): the amount fields must be integer strings, threshold included', () => {
  const good = { inAmount: '100', otherAmountThreshold: '249', outAmount: '250', routePlan: [] }
  assert.equal(assertJupiterQuoteShape(good), good as never)
  // The three cases the N23/N59 fixtures never pinned. Each of
  // these bodies used to pass the guard — the threshold was not
  // required at all, and no amount field was checked for numeric
  // content — and then threw inside the render path's unguarded
  // BigInt conversions (enforcedMinimumOut on the threshold,
  // formatQuoteAmount on outAmount), taking the swap screen down
  // with no error boundary to catch it.
  assert.throws(() => assertJupiterQuoteShape({ inAmount: '100', outAmount: '250', routePlan: [] }), /malformed quote/)
  assert.throws(
    () =>
      assertJupiterQuoteShape({
        inAmount: '100',
        otherAmountThreshold: 'not-a-number',
        outAmount: '250',
        routePlan: [],
      }),
    /malformed quote/,
  )
  assert.throws(
    () =>
      assertJupiterQuoteShape({ inAmount: '100', otherAmountThreshold: '249', outAmount: 'abcdefghij', routePlan: [] }),
    /malformed quote/,
  )
})

await check('server route labels never reach the confirmation panel (finding N59)', () => {
  const entrySource = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')
  assert.ok(!entrySource.includes('routeLabels'), 'the screen no longer derives any route label text')
  assert.ok(!entrySource.includes('swapInfo'), 'the screen never reads route step data')
  assert.ok(
    entrySource.includes('const routeText = `${inputToken.symbol} → ${effectiveOutput.symbol}`'),
    'the Route row is exactly the pair the user picked',
  )
  // The panel's remaining hardcoded English from the same review:
  // the price-impact fallback and the network fee constant.
  assert.ok(!entrySource.includes("'Unknown'"), 'the price-impact fallback comes from the dictionaries')
  assert.ok(entrySource.includes("t('swap.priceImpactUnknown')"), 'the price-impact fallback is a dictionary key')
  assert.ok(!entrySource.includes('~0.000005 SOL'), 'no constant fee figure pretends precision the screen lacks')
  assert.ok(entrySource.includes("t('swap.networkFeeValue')"), 'the fee row states the honest variability fact')
})

await check(
  'price impact wiring (N23): the panel converts for text and threshold alike, no raw fraction remains',
  () => {
    const entrySource = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')
    assert.ok(
      entrySource.includes('priceImpactPercent(quote.data.priceImpactPct)'),
      'the panel converts through the pure helper',
    )
    assert.ok(!entrySource.includes('Number(quote.data.priceImpactPct)'), 'the raw fraction conversion is gone')
    assert.ok(
      entrySource.includes('isHighPriceImpact(priceImpact)'),
      'the warning and the row color share the converted threshold',
    )
    assert.ok(!entrySource.includes('priceImpact > 3'), 'the dead > 3 comparison on the fraction is gone')
    const clientSource = readFileSync(
      new URL('../src/features/swap/data-access/jupiter-client.ts', import.meta.url),
      'utf8',
    )
    assert.ok(
      clientSource.includes('return assertJupiterQuoteShape(response.data)'),
      'fetchJupiterQuote validates the body shape',
    )
  },
)

await check('the enforced minimum is the stricter of the server threshold and the user bound', () => {
  // Fixture: outAmount 250,000 at 50 bps slippage -> user bound 248,750.
  assert.equal(enforcedMinimumOut(quoteFixture({ otherAmountThreshold: '0' }) as never, 50), 248_750n)
  assert.equal(enforcedMinimumOut(quoteFixture({ otherAmountThreshold: '240000' }) as never, 50), 248_750n)
  assert.equal(enforcedMinimumOut(quoteFixture({ otherAmountThreshold: '249500' }) as never, 50), 249_500n)
})

await check('the expectation stores exactly the enforced minimum the panel prints', () => {
  for (const threshold of ['0', '240000', '249500']) {
    const anchored = buildSwapExpectation({
      expectedInAmount: IN_AMOUNT,
      expectedInputMint: USDC,
      expectedOutputMint: JUP,
      quote: quoteFixture({ otherAmountThreshold: threshold }) as never,
      slippageBps: 50,
      userAddress: user.address,
    })
    assert.equal(
      anchored.otherAmountThreshold,
      enforcedMinimumOut(quoteFixture({ otherAmountThreshold: threshold }) as never, 50),
    )
  }
})

await check('the confirmation panel prints the enforced minimum, not the raw server threshold', () => {
  const entrySource = readFileSync(new URL('../src/features/swap/swap-feature-entry.tsx', import.meta.url), 'utf8')
  assert.ok(
    entrySource.includes('enforcedMinimumOut(quote.data, slippageBps)'),
    'the Minimum received row derives its value from the shared enforced-minimum function',
  )
  assert.ok(
    !entrySource.includes('quote.data.otherAmountThreshold'),
    'the raw server threshold is never printed anywhere on the screen anymore',
  )
})

console.log(`\n${passed} swap verification checks passed`)
