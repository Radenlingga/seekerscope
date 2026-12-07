import {
  address,
  getBase58Decoder,
  getBase64Decoder,
  getBase64Encoder,
  getTransactionEncoder,
  type Address,
  type Base64EncodedWireTransaction,
  type Transaction,
} from '@solana/kit'
import { TOKEN_PROGRAM_ADDRESS, findAssociatedTokenPda } from '@solana-program/token'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import {
  MAX_SWAP_SOL_OVERHEAD_LAMPORTS,
  TOKEN_2022_PROGRAM_ADDRESS,
  WRAPPED_SOL_MINT,
} from '@/features/swap/util/verify-swap-transaction'

// Re-exported so this module's surface is unchanged; the constant is
// defined once in the structural layer's module and shared by both.
export { MAX_SWAP_SOL_OVERHEAD_LAMPORTS }

// Pre-signing simulation verification for server-built swap
// transactions (v1.3.7, finding N8, second layer). The structural
// layer (verify-swap-transaction.ts) cannot see the debit that happens
// via CPI inside the Jupiter instruction, so before the wallet is
// asked to sign, the transaction is simulated and the user's resulting
// balance deltas are compared against the expectation:
//
// - the input mint decreases by EXACTLY the expected inAmount (zero
//   tolerance for excess),
// - the output mint increases by at least the expected
//   otherAmountThreshold,
// - no other token account of the user decreases at all,
// - the SOL loss beyond the swap itself stays within a bounded
//   fee/rent allowance.
//
// The expectation is anchored to the USER, not to the server's own
// claims (finding N9, see swap-expectation.ts): the inAmount is the
// amount the user typed, and the threshold is the stricter of the
// server's otherAmountThreshold and the bound derived from the
// displayed outAmount and the user's own slippage.
//
// HONEST LIMIT: this layer trusts the RPC for the simulation result —
// a hostile RPC could report deltas that are not what the network
// would do. That is exactly why the structural layer stays primary
// (it trusts nothing but the transaction bytes and the anchored
// expectation), why the cluster RPC URL is validated (finding N4),
// and why this layer only ever ADDS rejections: a simulation that
// errors, cannot be read, or disagrees with the expectation cancels
// the swap (fail closed).

const TOKEN_ACCOUNT_SIZE = 165
const TOKEN_AMOUNT_OFFSET = 64

export interface TokenAccountBalance {
  accountAddress: string
  amount: bigint
  mint: string
}

export interface SwapSimulationExpectation {
  inAmount: bigint
  inputMint: string
  otherAmountThreshold: bigint
  outputMint: string
  userAddress: string
}

export type SwapSimulationResult = { ok: true } | { ok: false; reason: string }

function reject(reason: string): SwapSimulationResult {
  return { ok: false, reason }
}

// Pure delta comparison, separated from the RPC wrapper so the
// offline suite can pin every rule without a network.
export function evaluateSwapSimulationDeltas(params: {
  expectation: SwapSimulationExpectation
  postLamports: bigint
  postTokenAccounts: readonly TokenAccountBalance[]
  preLamports: bigint
  preTokenAccounts: readonly TokenAccountBalance[]
}): SwapSimulationResult {
  const { expectation, postLamports, postTokenAccounts, preLamports, preTokenAccounts } = params
  const { inAmount, inputMint, otherAmountThreshold, outputMint } = expectation
  if (inputMint === outputMint) {
    return reject('the swap input and output are the same token.')
  }
  if (otherAmountThreshold <= 0n) {
    // A zero minimum verifies nothing (finding N57): the credit
    // comparison below is delta < threshold, and 0 < 0 is false, so
    // an expectation anchored to zero waved through a simulation
    // that credited the user nothing at all.
    return reject('the swap expectation sets a minimum output of zero, so there is nothing to verify against.')
  }

  const preByAddress = new Map(preTokenAccounts.map((entry) => [entry.accountAddress, entry]))
  const postByAddress = new Map(postTokenAccounts.map((entry) => [entry.accountAddress, entry]))
  const allAddresses = new Set([...preByAddress.keys(), ...postByAddress.keys()])

  // Per-mint aggregate deltas over the user's own token accounts. An
  // account missing after simulation was closed by the transaction
  // (its post amount is zero).
  const deltaByMint = new Map<string, bigint>()
  for (const accountAddress of allAddresses) {
    const pre = preByAddress.get(accountAddress)
    const post = postByAddress.get(accountAddress)
    const mint = pre?.mint ?? post?.mint
    if (mint === undefined) {
      continue
    }
    const delta = (post?.amount ?? 0n) - (pre?.amount ?? 0n)
    // No token account outside the swap pair may lose balance — not
    // even partially netted against another account of the same mint.
    if (mint !== inputMint && mint !== outputMint && delta < 0n) {
      return reject('the simulation shows another of your token accounts losing balance.')
    }
    deltaByMint.set(mint, (deltaByMint.get(mint) ?? 0n) + delta)
  }

  // Wrapped SOL is spent and received as native lamports as well as
  // through the wSOL token account (wrap in, unwrap out), so the
  // lamport delta belongs to the wSOL bucket.
  const lamportsDelta = postLamports - preLamports
  const bucketDelta = (mint: string) => (deltaByMint.get(mint) ?? 0n) + (mint === WRAPPED_SOL_MINT ? lamportsDelta : 0n)

  const inputDelta = bucketDelta(inputMint)
  if (inputMint === WRAPPED_SOL_MINT) {
    // The SOL bucket also pays the network fee and rent, so the loss
    // is the swap amount plus at most the bounded overhead — and it
    // can never be less than the swap amount.
    const loss = -inputDelta
    if (loss < inAmount) {
      return reject('the simulation does not debit the full quoted swap amount.')
    }
    if (loss > inAmount + MAX_SWAP_SOL_OVERHEAD_LAMPORTS) {
      return reject('the simulation shows more SOL leaving your account than the swap plus a bounded fee allows.')
    }
  } else {
    if (inputDelta !== -inAmount) {
      return reject('the simulation does not debit exactly the swap amount you entered for the input token.')
    }
    // SOL loss (fee + rent) is bounded separately when SOL is neither
    // side of the swap; when the output is SOL the credit check below
    // already nets the fee against the received amount.
    if (outputMint !== WRAPPED_SOL_MINT && lamportsDelta < -MAX_SWAP_SOL_OVERHEAD_LAMPORTS) {
      return reject('the simulation shows more SOL leaving your account than a bounded fee allows.')
    }
  }

  const outputDelta = bucketDelta(outputMint)
  if (inAmount > 0n && outputDelta <= 0n) {
    // Paying in and receiving nothing is never the swap the user
    // accepted (finding N57) — stated on its own so it holds even
    // against a threshold that somehow understates it.
    return reject('the simulation does not credit any of the output token.')
  }
  if (outputDelta < otherAmountThreshold) {
    return reject('the simulation credits less of the output token than the minimum you accepted.')
  }
  return { ok: true }
}

function decodeBase64Data(data: unknown): Uint8Array | undefined {
  const text = Array.isArray(data) ? data[0] : data
  if (typeof text !== 'string') {
    return undefined
  }
  try {
    return new Uint8Array(getBase64Encoder().encode(text))
  } catch {
    return undefined
  }
}

// Decodes an SPL token account (classic layout, shared by Token-2022
// base accounts): mint at bytes 0..32, amount as u64 LE at byte 64.
function decodeTokenAccountBalance(accountAddress: string, data: unknown): TokenAccountBalance | undefined {
  const bytes = decodeBase64Data(data)
  if (!bytes || bytes.length < TOKEN_ACCOUNT_SIZE) {
    return undefined
  }
  const mint = getBase58Decoder().decode(bytes.slice(0, 32))
  let amount = 0n
  for (let i = 7; i >= 0; i--) {
    amount = (amount << 8n) | BigInt(bytes[TOKEN_AMOUNT_OFFSET + i])
  }
  return { accountAddress, amount, mint }
}

export async function verifySwapBySimulation(params: {
  client: SolanaClient
  expectation: SwapSimulationExpectation
  transaction: Transaction
}): Promise<void> {
  const { client, expectation, transaction } = params
  const user = address(expectation.userAddress)

  let preTokenAccounts: TokenAccountBalance[]
  let preLamports: bigint
  let postLamports: bigint
  let postTokenAccounts: TokenAccountBalance[]
  try {
    preTokenAccounts = []
    for (const programId of [TOKEN_PROGRAM_ADDRESS, TOKEN_2022_PROGRAM_ADDRESS]) {
      const owned = await client.rpc
        .getTokenAccountsByOwner(user, { programId: address(programId) }, { encoding: 'base64' })
        .send()
      for (const entry of owned.value) {
        const balance = decodeTokenAccountBalance(entry.pubkey as string, entry.account.data)
        if (balance) {
          preTokenAccounts.push(balance)
        }
      }
    }
    const balanceResult = await client.rpc.getBalance(user, { commitment: 'confirmed' }).send()
    preLamports = balanceResult.value

    // Post-state is requested for every token account the user already
    // has, the ATAs the swap may create for the two swapped mints
    // (under both token programs), and the user's own account for the
    // lamport delta.
    const requested = new Set<string>(preTokenAccounts.map((entry) => entry.accountAddress))
    for (const mint of [expectation.inputMint, expectation.outputMint]) {
      for (const tokenProgram of [TOKEN_PROGRAM_ADDRESS, TOKEN_2022_PROGRAM_ADDRESS]) {
        const [ata] = await findAssociatedTokenPda({
          mint: address(mint),
          owner: user,
          tokenProgram: address(tokenProgram),
        })
        requested.add(ata)
      }
    }
    requested.add(expectation.userAddress)
    const requestedAddresses = [...requested]

    const wireTransaction = getBase64Decoder().decode(
      getTransactionEncoder().encode(transaction),
    ) as Base64EncodedWireTransaction
    const simulation = await client.rpc
      .simulateTransaction(wireTransaction, {
        accounts: { addresses: requestedAddresses.map((value) => address(value)) as Address[], encoding: 'base64' },
        commitment: 'confirmed',
        encoding: 'base64',
        sigVerify: false,
      })
      .send()
    if (simulation.value.err) {
      throw new Error(
        `Swap cancelled before signing: the verification simulation failed (${JSON.stringify(simulation.value.err)}), so the transaction was not signed.`,
      )
    }
    const simulatedAccounts = simulation.value.accounts
    if (!simulatedAccounts || simulatedAccounts.length !== requestedAddresses.length) {
      throw new Error(
        'Swap cancelled before signing: the verification simulation returned no account state, so the transaction was not signed.',
      )
    }
    postLamports = preLamports
    postTokenAccounts = []
    for (const [index, accountAddress] of requestedAddresses.entries()) {
      const entry = simulatedAccounts[index]
      if (!entry) {
        // The account does not exist after simulation (closed by the
        // transaction, or never created): its post balance is zero.
        continue
      }
      if (accountAddress === expectation.userAddress) {
        postLamports = BigInt(entry.lamports)
        continue
      }
      const balance = decodeTokenAccountBalance(accountAddress, entry.data)
      if (!balance) {
        throw new Error(
          'Swap cancelled before signing: a token account state from the verification simulation could not be read, so the transaction was not signed.',
        )
      }
      postTokenAccounts.push(balance)
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Swap cancelled before signing:')) {
      throw error
    }
    throw new Error(
      'Swap cancelled before signing: the transaction could not be verified by simulation, so it was not signed.',
    )
  }

  const result = evaluateSwapSimulationDeltas({
    expectation,
    postLamports,
    postTokenAccounts,
    preLamports,
    preTokenAccounts,
  })
  if (!result.ok) {
    throw new Error(
      `Swap cancelled before signing: the simulated outcome did not match the swap you confirmed — ${result.reason}`,
    )
  }
}
