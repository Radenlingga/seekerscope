import type { TrendingPool } from '@/features/markets/data-access/coingecko-client'

// The pools the Crypto list carries at all (finding N77, user
// order 2026-12-09 extending the N75 rule to Crypto): only the
// pools whose base token the provider identified as a Solana
// mint. The catalog half of the Crypto tab needs no gate — every
// catalog entry carries its verified mint by construction — but
// the trending pools are provider rows, and the parser can only
// name a pool's base mint when the provider's base-token id
// carries the solana_ prefix; any other pool (a base token on
// another network, a relationship the provider did not send)
// parses with baseMint undefined, and such a row has no honest
// swap destination. Until now it stayed listed and answered a
// tap with the not-tradable explanation (the N68 treatment, when
// those rows previously rendered with no press handler at all);
// the user has since ordered every Markets list onto the one
// rule — the list carries only what supports Solana and can be
// swapped, the treatment Stocks and Commodities got in N75 —
// so the pools fetch passes its parsed rows through this gate
// and an unidentified pool never reaches the table. PoolTable's
// explanation is NOT removed: it stays as the press rule for any
// pool that ever reaches the table unidentified by another path,
// exactly as the stock tables keep theirs. Verified live
// 2026-12-09 through the real modules, both directions (the
// client parse against an independent read of the raw payload):
// the trending page carries 20 pools and all 20 are identified
// today, so the live list is unchanged by the gate — it binds
// on the first pool that arrives unidentified, not before.
export function onlyIdentifiedPools(pools: TrendingPool[]): TrendingPool[] {
  return pools.filter((pool) => pool.baseMint !== undefined)
}
