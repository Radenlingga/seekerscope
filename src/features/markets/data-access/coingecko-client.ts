// Thin CoinGecko client. Every call goes to the configured base URL, which is
// either the public CoinGecko API (no key, strict rate limits) or a small
// self-hosted proxy that injects an Analyst plan key server-side. The API key
// never ships inside the app. See proxy/server.mjs and the README.

export interface SimplePrice {
  usd: number
  usd24hChange?: number
}

export interface TrendingPool {
  id: string
  name: string
  priceUsd: number
  change24h?: number
  reserveUsd: number
  volume24hUsd: number
}

export interface TokenInfo {
  address: string
  name: string
  symbol: string
  imageUrl?: string
  priceUsd: number
  fdvUsd?: number
  marketCapUsd?: number
  totalReserveUsd?: number
  volume24hUsd?: number
  decimals: number
}

async function getJson(baseUrl: string, path: string): Promise<unknown> {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: { accept: 'application/json' },
  })
  if (!response.ok) {
    throw new Error(`CoinGecko request failed with status ${response.status} for ${path}`)
  }
  return (await response.json()) as unknown
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

function parseSimplePrice(value: unknown): SimplePrice | undefined {
  const record = asRecord(value)
  const usd = toNumber(record.usd)
  if (usd === undefined) {
    return undefined
  }
  return { usd, usd24hChange: toNumber(record.usd_24h_change) }
}

export async function fetchSolanaPrice(baseUrl: string): Promise<SimplePrice | undefined> {
  const json = asRecord(await getJson(baseUrl, '/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true'))
  return parseSimplePrice(json.solana)
}

export async function fetchTokenPrices(
  baseUrl: string,
  mints: string[],
): Promise<Record<string, SimplePrice>> {
  if (mints.length === 0) {
    return {}
  }
  const query = encodeURIComponent(mints.join(','))
  const json = asRecord(
    await getJson(
      baseUrl,
      `/simple/token_price/solana?contract_addresses=${query}&vs_currencies=usd&include_24hr_change=true`,
    ),
  )
  const result: Record<string, SimplePrice> = {}
  for (const mint of mints) {
    const price = parseSimplePrice(json[mint])
    if (price) {
      result[mint] = price
    }
  }
  return result
}

export async function fetchTrendingPools(baseUrl: string): Promise<TrendingPool[]> {
  const json = asRecord(await getJson(baseUrl, '/onchain/networks/solana/trending_pools?page=1'))
  const data = Array.isArray(json.data) ? json.data : []
  const pools: TrendingPool[] = []
  for (const entry of data) {
    const record = asRecord(entry)
    const attributes = asRecord(record.attributes)
    const priceUsd = toNumber(attributes.base_token_price_usd) ?? 0
    const change = asRecord(attributes.price_change_percentage)
    pools.push({
      change24h: toNumber(change.h24),
      id: typeof record.id === 'string' ? record.id : String(pools.length),
      name: typeof attributes.name === 'string' ? attributes.name : 'Unknown pool',
      priceUsd,
      reserveUsd: toNumber(attributes.reserve_in_usd) ?? 0,
      volume24hUsd: toNumber(asRecord(attributes.volume_usd).h24) ?? 0,
    })
  }
  return pools
}

export async function fetchTokenInfo(baseUrl: string, tokenAddress: string): Promise<TokenInfo> {
  // The onchain token endpoint carries pool reserves, but CoinGecko only
  // serves it to requests with an API key (through the proxy). Keyless calls
  // fall back to the classic contract endpoint, which has market data for
  // every listed token. Both shapes are normalized into TokenInfo.
  try {
    return await fetchTokenInfoOnchain(baseUrl, tokenAddress)
  } catch {
    return await fetchTokenInfoByContract(baseUrl, tokenAddress)
  }
}

async function fetchTokenInfoOnchain(baseUrl: string, tokenAddress: string): Promise<TokenInfo> {
  const json = asRecord(await getJson(baseUrl, `/onchain/networks/solana/tokens/${tokenAddress}`))
  const data = asRecord(json.data)
  const attributes = asRecord(data.attributes)
  const decimals = toNumber(attributes.decimals)
  return {
    address: tokenAddress,
    decimals: decimals !== undefined ? decimals : 0,
    fdvUsd: toNumber(attributes.fdv_usd),
    imageUrl: typeof attributes.image_url === 'string' ? attributes.image_url : undefined,
    marketCapUsd: toNumber(attributes.market_cap_usd),
    name: typeof attributes.name === 'string' ? attributes.name : 'Unknown token',
    priceUsd: toNumber(attributes.price_usd) ?? 0,
    symbol: typeof attributes.symbol === 'string' ? attributes.symbol : '?',
    totalReserveUsd: toNumber(attributes.total_reserve_in_usd),
  }
}

async function fetchTokenInfoByContract(baseUrl: string, tokenAddress: string): Promise<TokenInfo> {
  const json = asRecord(
    await getJson(
      baseUrl,
      `/coins/solana/contract/${tokenAddress}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false`,
    ),
  )
  const marketData = asRecord(json.market_data)
  const detailPlatforms = asRecord(json.detail_platforms)
  const solanaPlatform = asRecord(detailPlatforms.solana)
  const image = asRecord(json.image)
  const decimals = toNumber(solanaPlatform.decimal_place)
  return {
    address: tokenAddress,
    decimals: decimals !== undefined ? decimals : 0,
    fdvUsd: toNumber(asRecord(marketData.fully_diluted_valuation).usd),
    imageUrl: typeof image.large === 'string' ? image.large : undefined,
    marketCapUsd: toNumber(asRecord(marketData.market_cap).usd),
    name: typeof json.name === 'string' ? json.name : 'Unknown token',
    priceUsd: toNumber(asRecord(marketData.current_price).usd) ?? 0,
    symbol: typeof json.symbol === 'string' ? json.symbol.toUpperCase() : '?',
    volume24hUsd: toNumber(asRecord(marketData.total_volume).usd),
  }
}
