import { useStore } from '@nanostores/react'
import { useQuery } from '@tanstack/react-query'

import {
  fetchSolanaPrice,
  fetchTokenImages,
  fetchTokenInfo,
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

export function useTokenInfo(tokenAddress: string | undefined) {
  const baseUrl = useCoingeckoBaseUrl()
  return useQuery({
    enabled: Boolean(tokenAddress),
    queryFn: async () => await fetchTokenInfo(baseUrl, tokenAddress as string),
    queryKey: ['coingecko', 'token-info', baseUrl, tokenAddress],
    staleTime: 60_000,
  })
}
