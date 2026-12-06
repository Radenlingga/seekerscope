// Thin CoinGecko client. Every call goes to the configured base URL, which is
// either the public CoinGecko API (no key, strict rate limits) or a small
// self-hosted proxy that injects an Analyst plan key server-side. The API key
// never ships inside the app. See proxy/server.mjs and the README.

export interface SimplePrice {
  usd: number
  usd24hChange?: number
}

export interface TrendingPool {
  baseMint?: string
  baseSymbol?: string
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

export interface TokenizedStock {
  change24h?: number
  id: string
  imageUrl?: string
  marketCapUsd?: number
  name: string
  priceUsd: number
  symbol: string
  volume24hUsd?: number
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
  // The Analyst proxy accepts a batch of addresses, but the keyless public
  // API now allows only ONE contract address per request and answers 400 for
  // batches. Try the batch first; on any failure, fall back to one request
  // per mint and keep whatever prices come back, so a few unknown or devnet
  // mints can never break the whole portfolio with an error banner.
  try {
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
  } catch {
    const result: Record<string, SimplePrice> = {}
    for (const mint of mints) {
      try {
        const json = asRecord(
          await getJson(
            baseUrl,
            `/simple/token_price/solana?contract_addresses=${encodeURIComponent(mint)}&vs_currencies=usd&include_24hr_change=true`,
          ),
        )
        const price = parseSimplePrice(json[mint])
        if (price) {
          result[mint] = price
        }
      } catch {
        // No public price for this mint. Leave it unpriced.
      }
    }
    return result
  }
}

function parseTrendingPools(json: Record<string, unknown>): TrendingPool[] {
  const data = Array.isArray(json.data) ? json.data : []
  const pools: TrendingPool[] = []
  for (const entry of data) {
    const record = asRecord(entry)
    const attributes = asRecord(record.attributes)
    const priceUsd = toNumber(attributes.base_token_price_usd) ?? 0
    const change = asRecord(attributes.price_change_percentage)
    const relationships = asRecord(record.relationships)
    const baseTokenId = asRecord(asRecord(relationships.base_token).data).id
    const baseMint =
      typeof baseTokenId === 'string' && baseTokenId.startsWith('solana_') ? baseTokenId.slice('solana_'.length) : undefined
    const name = typeof attributes.name === 'string' ? attributes.name : 'Unknown pool'
    pools.push({
      baseMint,
      baseSymbol: name.split('/')[0]?.trim() || undefined,
      change24h: toNumber(change.h24),
      id: typeof record.id === 'string' ? record.id : String(pools.length),
      name,
      priceUsd,
      reserveUsd: toNumber(attributes.reserve_in_usd) ?? 0,
      volume24hUsd: toNumber(asRecord(attributes.volume_usd).h24) ?? 0,
    })
  }
  return pools
}

export async function fetchTrendingPools(baseUrl: string): Promise<TrendingPool[]> {
  // The onchain trending pools endpoint needs an API key (through the proxy).
  // Keyless, fall back to the public GeckoTerminal API, which is CoinGecko's
  // own DEX data service and serves the same payload shape without a key.
  try {
    const json = asRecord(await getJson(baseUrl, '/onchain/networks/solana/trending_pools?page=1'))
    const pools = parseTrendingPools(json)
    if (pools.length > 0) {
      return pools
    }
    throw new Error('No pools returned')
  } catch {
    const response = await fetch('https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1', {
      headers: { accept: 'application/json' },
    })
    if (!response.ok) {
      throw new Error(`Trending pools request failed with status ${response.status}`)
    }
    return parseTrendingPools(asRecord(await response.json()))
  }
}

export async function fetchTokenImages(
  baseUrl: string,
  mints: string[],
): Promise<Record<string, string>> {
  if (mints.length === 0) {
    return {}
  }
  // Token logos come from the onchain multi-token endpoint (proxy) or, keyless,
  // from GeckoTerminal, which serves the same payload with CoinGecko CDN image
  // URLs. Missing images are not an error: the UI falls back to initials.
  const parse = (json: Record<string, unknown>): Record<string, string> => {
    const result: Record<string, string> = {}
    const data = Array.isArray(json.data) ? json.data : []
    for (const entry of data) {
      const attributes = asRecord(asRecord(entry).attributes)
      const address = attributes.address
      const imageUrl = attributes.image_url
      if (typeof address === 'string' && typeof imageUrl === 'string' && imageUrl.length > 0) {
        result[address] = imageUrl
      }
    }
    return result
  }
  const csv = mints.join(',')
  try {
    return parse(asRecord(await getJson(baseUrl, `/onchain/networks/solana/tokens/multi/${csv}`)))
  } catch {
    try {
      const response = await fetch(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/multi/${csv}`, {
        headers: { accept: 'application/json' },
      })
      if (!response.ok) {
        return {}
      }
      return parse(asRecord(await response.json()))
    } catch {
      return {}
    }
  }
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

// Tokenized stocks and ETFs are the long tail this hackathon is named for:
// real-world assets trading as tokens. CoinGecko's tokenized-stock category
// covers them with plain market data, no contract address needed.
export async function fetchTokenizedStocks(baseUrl: string): Promise<TokenizedStock[]> {
  const json = await getJson(
    baseUrl,
    '/coins/markets?vs_currency=usd&category=tokenized-stock&order=market_cap_desc&per_page=100&page=1&price_change_percentage=24h',
  )
  if (!Array.isArray(json)) {
    return []
  }
  const stocks: TokenizedStock[] = []
  for (const item of json) {
    const record = asRecord(item)
    const price = toNumber(record.current_price)
    if (typeof record.id !== 'string' || price === undefined) {
      continue
    }
    stocks.push({
      change24h: toNumber(record.price_change_percentage_24h),
      id: record.id,
      imageUrl: typeof record.image === 'string' ? record.image : undefined,
      marketCapUsd: toNumber(record.market_cap),
      name: typeof record.name === 'string' ? record.name : 'Unknown',
      priceUsd: price,
      symbol: typeof record.symbol === 'string' ? record.symbol.toUpperCase() : '?',
      volume24hUsd: toNumber(record.total_volume),
    })
  }
  return stocks
}

// Tokenized commodities: gold, silver, platinum and palladium that trade
// as tokens, priced by CoinGecko. Fixed id list; every id was checked
// live on 2026-12-06 and returns a market price (the platinum and
// palladium entries are the abrdn xStocks).
export async function fetchTokenizedCommodities(baseUrl: string): Promise<TokenizedStock[]> {
  const json = await getJson(
    baseUrl,
    '/coins/markets?vs_currency=usd&ids=pax-gold,tether-gold,kinesis-silver,kinesis-gold,vnx-gold,comtech-gold,abrdn-physical-platinum-shares-xstock,abrdn-physical-palladium-shares-xstock&price_change_percentage=24h',
  )
  if (!Array.isArray(json)) {
    return []
  }
  const commodities: TokenizedStock[] = []
  for (const item of json) {
    const record = asRecord(item)
    const price = toNumber(record.current_price)
    if (typeof record.id !== 'string' || price === undefined) {
      continue
    }
    commodities.push({
      change24h: toNumber(record.price_change_percentage_24h),
      id: record.id,
      imageUrl: typeof record.image === 'string' ? record.image : undefined,
      marketCapUsd: toNumber(record.market_cap),
      name: typeof record.name === 'string' ? record.name : 'Unknown',
      priceUsd: price,
      symbol: typeof record.symbol === 'string' ? record.symbol.toUpperCase() : '?',
      volume24hUsd: toNumber(record.total_volume),
    })
  }
  return commodities
}
