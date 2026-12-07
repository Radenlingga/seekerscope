// How a Markets surface fed by one query (the trending pools,
// tokenized stocks and tokenized commodities lists, and the token
// check result cards) should render once its query has settled. The
// sections used to branch on `query.isError` alone, so a
// single failed background refetch — one CoinGecko or GeckoTerminal
// 429 after the staleTime passed — swapped the list for the error
// banner even though React Query was still holding the data the list
// was rendered from (finding N32, proven with a real QueryClient:
// data present and isError true chose the banner). The wallet
// balance and activity screens already had the right shape: keep
// showing the last known value and mark it stale. The rule here is
// the same: an error only earns the banner when the query has no
// data at all; with data, the table renders, and a failed last
// refetch reads 'stale' so the section can say so instead of hiding.
export type ListLoadState = 'error' | 'ready' | 'stale'

export function listLoadState(query: { data: unknown; isError: boolean }): ListLoadState {
  if (query.data !== undefined) {
    return query.isError ? 'stale' : 'ready'
  }
  return query.isError ? 'error' : 'ready'
}
