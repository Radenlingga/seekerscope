// Which price error, if any, a screen should actually show.
//
// React Query keeps a query's last successful data when a background
// refetch fails, but the error stays set on the query. The old
// `solPrice.error ?? tokenPrices.error` therefore kept the "Price
// error" banner up for the rest of the session after a single
// CoinGecko 429, even while the numbers on that same screen were
// already rendered from the kept data and newer figures showed again.
// An error only earns a banner when the failed query has no data at
// all — then the screen genuinely has nothing to price with. Queries
// are checked in the order given and the first visible error wins,
// matching the old precedence.
export function visiblePriceError(queries: readonly { data: unknown; error: Error | null }[]): Error | null {
  for (const query of queries) {
    if (query.error && query.data === undefined) {
      return query.error
    }
  }
  return null
}
