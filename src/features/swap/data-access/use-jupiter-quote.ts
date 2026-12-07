import { useQuery } from '@tanstack/react-query'

import { fetchJupiterQuote } from '@/features/swap/data-access/jupiter-client'

export function useJupiterQuote(
  params:
    | {
        amount: string
        inputMint: string
        outputMint: string
        slippageBps: number
      }
    | undefined,
) {
  return useQuery({
    enabled: Boolean(params),
    queryFn: async () => await fetchJupiterQuote(params as NonNullable<typeof params>),
    queryKey: ['jupiter', 'quote', params?.inputMint, params?.outputMint, params?.amount, params?.slippageBps],
    refetchInterval: 20_000,
    staleTime: 10_000,
  })
}
