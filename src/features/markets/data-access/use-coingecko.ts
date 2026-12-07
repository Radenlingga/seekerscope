import { useStore } from '@nanostores/react'
import { useQuery } from '@tanstack/react-query'

import {
  fetchCatalogMarkets,
  fetchMarketChart,
  fetchSolanaPrice,
  fetchTokenImages,
  fetchTokenInfo,
  fetchTokenSymbols,
  fetchTokenInfoById,
  fetchTokenPrices,
  fetchTokenizedCommodities,
  fetchTokenizedStocks,
  fetchTrendingPools,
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

export function useTokenPrices(mints: string[]) {
  const baseUrl = useCoingeckoBaseUrl()
  const sorted = [...mints].sort()
  return useQuery({
    enabled: sorted.length > 0,
    queryFn: async () => await fetchTokenPrices(baseUrl, sorted),
    queryKey: ['coingecko', 'token-prices', baseUrl, sorted.join(',')],
    staleTime: 60_000,
  })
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

// Display symbols for non-catalog mints, fetched in batches through
// the multi-token endpoint (finding N40). Symbols barely move, so the
// hour-long cache of the old sequential pass carries over.
export function useTokenSymbols(mints: string[]) {
  const baseUrl = useCoingeckoBaseUrl()
  const sorted = [...new Set(mints)].sort()
  return useQuery({
    enabled: sorted.length > 0,
    queryFn: async () => await fetchTokenSymbols(baseUrl, sorted),
    queryKey: ['coingecko', 'token-symbols', baseUrl, sorted.join(',')],
    staleTime: 3_600_000,
  })
}

export function useTokenInfo(tokenAddress: string | undefined) {
  const baseUrl = useCoingeckoBaseUrl()
  return useQuery({
    enabled: Boolean(tokenAddress),
    queryFn: async () => await fetchTokenInfo(baseUrl, tokenAddress as string),
    queryKey: ['coingecko', 'token-info', baseUrl, tokenAddress],
    staleTime: 60_000,
  })
}

export function useTokenInfoById(coinId: string | undefined) {
  const baseUrl = useCoingeckoBaseUrl()
  return useQuery({
    enabled: Boolean(coinId),
    queryFn: async () => await fetchTokenInfoById(baseUrl, coinId as string),
    queryKey: ['coingecko', 'token-info-by-id', baseUrl, coinId],
    staleTime: 60_000,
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
