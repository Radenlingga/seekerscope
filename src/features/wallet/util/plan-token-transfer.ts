import type { Address, Instruction, TransactionSigner } from '@solana/kit'
import {
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
} from '@solana-program/token'

// Pure planning half of a token send, split out of
// execute-wallet-send-transfer so the offline send checks can pin the
// invariants down: which accounts fund the send, in what order the
// instructions run, and that the pieces add up exactly.

export interface TokenAccountBalance {
  amount: bigint
  pubkey: Address
}

export interface TransferSource {
  amount: bigint
  pubkey: Address
}

// Chooses the source accounts for a send of `amountBaseUnits`, largest
// first, taking greedily across accounts until the amount is covered
// (v1.3.7: previously only the single largest account was used, so a
// balance split across accounts could not be sent even when the total
// was enough). Returns undefined when the accounts cannot cover the
// amount. Every returned split is at most its account's balance and
// the splits sum to exactly `amountBaseUnits`.
export function selectTransferSources(
  accounts: readonly TokenAccountBalance[],
  amountBaseUnits: bigint,
): TransferSource[] | undefined {
  const sorted = accounts
    .filter((entry) => entry.amount > 0n)
    .sort((a, b) => (a.amount > b.amount ? -1 : a.amount < b.amount ? 1 : 0))
  const totalHeld = sorted.reduce((sum, entry) => sum + entry.amount, 0n)
  if (sorted.length === 0 || totalHeld < amountBaseUnits) {
    return undefined
  }
  const sources: TransferSource[] = []
  let remaining = amountBaseUnits
  for (const entry of sorted) {
    if (remaining <= 0n) {
      break
    }
    const take = entry.amount < remaining ? entry.amount : remaining
    sources.push({ amount: take, pubkey: entry.pubkey })
    remaining -= take
  }
  return sources
}

// Builds the send's instructions in execution order. The ATA creation
// instruction (when the recipient has no account for this mint yet)
// always comes FIRST, before every transferChecked: a transfer into an
// account that does not exist yet would fail, so this ordering is a
// correctness invariant, not a style choice (Accio re-review of
// v1.3.7 asked for it to be asserted by a test).
export function buildTokenTransferInstructions(params: {
  authority: TransactionSigner
  decimals: number
  destinationAta: Address
  mint: Address
  needsAtaCreate: boolean
  recipient: Address
  sources: readonly TransferSource[]
  tokenProgram: Address
}): Instruction[] {
  const instructions: Instruction[] = []
  if (params.needsAtaCreate) {
    instructions.push(
      getCreateAssociatedTokenIdempotentInstruction({
        ata: params.destinationAta,
        mint: params.mint,
        owner: params.recipient,
        payer: params.authority,
        tokenProgram: params.tokenProgram,
      }),
    )
  }
  for (const source of params.sources) {
    instructions.push(
      getTransferCheckedInstruction(
        {
          amount: source.amount,
          authority: params.authority,
          destination: params.destinationAta,
          decimals: params.decimals,
          mint: params.mint,
          source: source.pubkey,
        },
        { programAddress: params.tokenProgram },
      ),
    )
  }
  return instructions
}
