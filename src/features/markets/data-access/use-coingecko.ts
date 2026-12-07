import { useStore } from '@nanostores/react'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import {
  fetchCatalogMarkets,
  fetchMarketChart,
  fetchSolanaPrice,
  fetchTokenImages,
  fetchTokenPrices,
  fetchTokenizedCommodities,
  fetchTokenizedStocks,
  fetchTrendingPools,
  type SimplePrice,
} from '@/features/markets/data-access/coingecko-client'
import { $coingeckoBaseUrl } from '@/features/markets/data-access/coingecko-store'

export function useCoingeckoBaseUrl() {
  return useStore($coingeckoBaseUrl)
}

export function useSolanaPrice() {
  const baseUrl = useCoingeckoBaseUrl()
  return useQuery({
    queryFn: async () => await fetchSolanaPrice(baseUrl),
    queryKey: ['coingecko', 'sol-price', baseUrl],
    staleTime: 60_000,
  })
}

// The holdings are the ranking input for the non-catalog price cap
// (finding N48): they decide WHICH stray mints a round spends its
// request budget on, never which mints the round is about, so they
// stay out of the query key — the sorted mint set defines the query,
// and a balance change re-ranks on the next scheduled refetch. The
// ranking is by value (finding N52), so each round also hands the
// fetcher the prices the PREVIOUS round found, remembered here
// across refetches: amount times last known price is what a
// holding is worth, and a holding with a known worth outranks any
// amount of priceless spam.
export function useTokenPrices(mints: string[], holdings?: readonly { amount: number; mint: string }[]) {
  const baseUrl = useCoingeckoBaseUrl()
  const sorted = [...mints].sort()
  const lastPricesRef = useRef<Record<string, SimplePrice>>({})
  const query = useQuery({
    enabled: sorted.length > 0,
    queryFn: async () => {
      const lastPrices = lastPricesRef.current
      const rankedHoldings = holdings?.map((holding) => ({
        ...holding,
        priceUsd: lastPrices[holding.mint]?.usd,
      }))
      return await fetchTokenPrices(baseUrl, sorted, rankedHoldings)
    },
    queryKey: ['coingecko', 'token-prices', baseUrl, sorted.join(',')],
    staleTime: 60_000,
  })
  useEffect(() => {
    if (query.data) {
      lastPricesRef.current = { ...lastPricesRef.current, ...query.data.prices }
    }
  }, [query.data])
  return query
}

export function useTrendingPools() {
  const baseUrl = useCoingeckoBaseUrl()
  return useQuery({
    queryFn: async () => await fetchTrendingPools(baseUrl),
    queryKey: ['coingecko', 'trending-pools', baseUrl],
    staleTime: 60_000,
  })
}

export function useTokenizedStocks() {
  const baseUrl = useCoingeckoBaseUrl()
  return useQuery({
    queryFn: async () => await fetchTokenizedStocks(baseUrl),
    queryKey: ['coingecko', 'tokenized-stocks', baseUrl],
    staleTime: 60_000,
  })
}

export function useTokenizedCommodities() {
  const baseUrl = useCoingeckoBaseUrl()
  return useQuery({
    queryFn: async () => await fetchTokenizedCommodities(baseUrl),
    queryKey: ['coingecko', 'tokenized-commodities', baseUrl],
    staleTime: 60_000,
  })
}

export function useTokenImages(mints: string[]) {
  const baseUrl = useCoingeckoBaseUrl()
  const sorted = [...new Set(mints)].sort()
  return useQuery({
    enabled: sorted.length > 0,
    queryFn: async () => await fetchTokenImages(baseUrl, sorted),
    queryKey: ['coingecko', 'token-images', baseUrl, sorted.join(',')],
    staleTime: 3_600_000,
  })
}

// The 30-day series for a big chart's 1M range. Disabled until the
// caller says the user actually selected 1M for this token, so opening
// a screen never fires it. Cached for five minutes per coin: a 30-day
// series barely moves minute to minute, and re-selecting 1M (or opening
// the same token on the other screen) reuses the one fetch.
export function useMarketChart(coinId: string | undefined, enabled: boolean) {
  const baseUrl = useCoingeckoBaseUrl()
  return useQuery({
    enabled: enabled && Boolean(coinId),
    queryFn: async () => await fetchMarketChart(baseUrl, coinId as string),
    queryKey: ['coingecko', 'market-chart-30d', baseUrl, coinId],
    retry: 1,
    staleTime: 300_000,
  })
}

// The whole token catalog's market data (price, 24h change, volume, logo)
// in one shared query: every screen that lists catalog tokens reads from
// this single request instead of firing per-mint calls of its own.
export function useCatalogMarkets() {
  const baseUrl = useCoingeckoBaseUrl()
  return useQuery({
    queryFn: async () => await fetchCatalogMarkets(baseUrl),
    queryKey: ['coingecko', 'catalog-markets', baseUrl],
    staleTime: 60_000,
  })
}
