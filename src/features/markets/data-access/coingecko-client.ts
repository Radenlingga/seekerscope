// Thin CoinGecko client. Every call goes to the configured base URL, which is
// either the public CoinGecko API (no key, strict rate limits) or a small
// self-hosted proxy that injects an Analyst plan key server-side. The API key
// never ships inside the app. See proxy/server.mjs and the README.

import { TOKEN_CATALOG, catalogByMint } from '@/features/catalog/token-catalog'
import { assertCleartextAllowed } from '@/features/core/util/cleartext-guard'
import { isOfficialCoingeckoHost } from '@/features/markets/data-access/coingecko-base-url'
import { getActiveCoingeckoProxyToken } from '@/features/markets/data-access/coingecko-token'
import { resolveChange24h } from '@/features/markets/util/chart-range'
import { onlyIdentifiedPools } from '@/features/markets/util/pool-identity'
import { onlySwappable, withoutBStocks } from '@/features/markets/util/stock-identity'

export interface SimplePrice {
  usd: number
  usd24hChange?: number
}

// One catalog token's live market data, from the /coins/markets endpoint:
// price, 24h change, 24h volume, market cap and the official logo URL, all
// in a single request for the whole catalog.
export interface CatalogMarket {
  change24h?: number
  imageUrl?: string
  marketCapUsd?: number
  priceUsd: number
  sparkline7d?: number[]
  volume24hUsd?: number
}

export interface TrendingPool {
  baseMint?: string
  baseSymbol?: string
  id: string
  name: string
  priceUsd?: number
  change24h?: number
  reserveUsd?: number
  volume24hUsd?: number
}

export interface TokenInfo {
  address: string
  name: string
  symbol: string
  imageUrl?: string
  priceUsd?: number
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
  sparkline7d?: number[]
  symbol: string
  volume24hUsd?: number
}

// Every network call in the app goes through a timeout wrapper: a hung
// request on a slow phone connection must never pile up and freeze the UI.
// ~10 seconds, then the request aborts and the caller can retry or move on.
// The cleartext guard is asserted here as well (finding N1): plain http
// may only ever go to a local or private-network address, on this path
// too — not just at the base-URL validator that configured the URL.
export const FETCH_TIMEOUT_MS = 10_000

// Raw-response variant: the timer covers the wait for the response
// HEADERS only. Callers that read a JSON body must use
// fetchJsonWithTimeout below instead (finding N16) — reading the body
// after this timer has been cleared can hang forever.
export async function fetchWithTimeout(
  url: string,
  init?: RequestInit,
  timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<Response> {
  assertCleartextAllowed(url)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

export interface TimedJsonResponse {
  data: unknown
  ok: boolean
  status: number
}

// JSON variant (finding N16): the abort timer stays armed until the
// body has been read AND parsed, not just until the headers arrive.
// fetchWithTimeout cleared its timer in a finally block as soon as
// fetch resolved, and every caller then read response.json() outside
// the timeout — a server that sent headers and half a body and then
// stalled left the promise pending forever: React Query never saw an
// error, its retry never ran, and the screen sat on a skeleton until
// the app was restarted. Here the same controller covers both phases
// and the timer is cleared only after the parse settles.
//
// Status behaviour matches the old call sites exactly: for an error
// response the status is reported and a non-JSON error body does not
// mask it (data comes back undefined); for a success response a body
// that fails to parse throws the parse error, as response.json() did.
export async function fetchJsonWithTimeout(
  url: string,
  init?: RequestInit,
  timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<TimedJsonResponse> {
  assertCleartextAllowed(url)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, { ...init, signal: controller.signal })
    let data: unknown
    try {
      data = await response.json()
    } catch (error) {
      if (response.ok) {
        throw error
      }
      data = undefined
    }
    return { data, ok: response.ok, status: response.status }
  } finally {
    clearTimeout(timer)
  }
}

// The proxy access token belongs to the user's own self-hosted proxy
// and must only ever be sent there. getJson used to attach it to every
// request regardless of the base URL, so resetting the base URL back
// to the public default kept leaking the token to api.coingecko.com
// on every call. The token is attached only when the base URL is NOT
// an official CoinGecko host — i.e. when it is the custom proxy the
// user configured. (GeckoTerminal calls never pass through getJson
// and never carry the token.)
export function shouldAttachProxyToken(baseUrl: string): boolean {
  try {
    return !isOfficialCoingeckoHost(new URL(baseUrl).hostname)
  } catch {
    return false
  }
}

// CoinGecko reports API errors in the response body even on an HTTP
// error status, and the code matters (finding N25): error_code 10012
// is the "too many contract addresses in one request" rejection,
// which the price fetcher treats as "ask again with fewer addresses"
// instead of dropping the whole batch. Verified live against the
// public API: the body is {"error_code":10012,"status":{"error_message":
// "Number of contract addresses in the request exceeds the allowed
// limit of 1 contract address. ... the allowed limit may be adjusted
// periodically. ..."}} — the code sits at the top level, the message
// under status.
export const ADDRESS_LIMIT_ERROR_CODE = 10012

export class CoingeckoRequestError extends Error {
  readonly errorCode?: number
  readonly status: number

  constructor(status: number, path: string, errorCode?: number) {
    super(`CoinGecko request failed with status ${status} for ${path}`)
    this.name = 'CoingeckoRequestError'
    this.status = status
    this.errorCode = errorCode
  }
}

function coingeckoErrorCode(data: unknown): number | undefined {
  const root = asRecord(data)
  return toNumber(root.error_code) ?? toNumber(asRecord(root.status).error_code)
}

export function isAddressLimitError(error: unknown): boolean {
  return error instanceof CoingeckoRequestError && error.errorCode === ADDRESS_LIMIT_ERROR_CODE
}

async function getJson(baseUrl: string, path: string): Promise<unknown> {
  // When the user configured a proxy access token (Settings > CoinGecko),
  // send it so a token-protected self-hosted proxy accepts the request —
  // but only to that proxy, never to the official API (see above).
  const proxyToken = getActiveCoingeckoProxyToken()
  const response = await fetchJsonWithTimeout(`${baseUrl}${path}`, {
    headers: {
      accept: 'application/json',
      ...(proxyToken && shouldAttachProxyToken(baseUrl) ? { 'x-proxy-token': proxyToken } : {}),
    },
  })
  if (!response.ok) {
    throw new CoingeckoRequestError(response.status, path, coingeckoErrorCode(response.data))
  }
  return response.data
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

// Parse a /coins/markets response into catalog market data keyed by mint.
// Rows whose id is not in the catalog are ignored; catalog tokens missing
// from the response stay absent (their price renders as an honest blank,
// never an invented number).
// The 7-day sparkline series from a /coins/markets row (hourly prices).
// Kept only when the series is long enough to draw a meaningful line;
// anything shorter renders as no chart instead of a misleading stub.
export function parseSparkline(value: unknown): number[] | undefined {
  const record = asRecord(value)
  const prices = record.price
  if (!Array.isArray(prices)) {
    return undefined
  }
  const series = prices.filter((point): point is number => typeof point === 'number' && Number.isFinite(point))
  return series.length >= 10 ? series : undefined
}

export function parseCatalogMarkets(json: unknown): Record<string, CatalogMarket> {
  const result: Record<string, CatalogMarket> = {}
  if (!Array.isArray(json)) {
    return result
  }
  const byId = new Map(TOKEN_CATALOG.map((entry) => [entry.coingeckoId, entry]))
  for (const item of json) {
    const record = asRecord(item)
    const entry = typeof record.id === 'string' ? byId.get(record.id) : undefined
    const price = toNumber(record.current_price)
    if (!entry || price === undefined) {
      continue
    }
    const sparkline = parseSparkline(record.sparkline_in_7d)
    result[entry.mint] = {
      // CoinGecko's official 24h change wins whenever it exists. When it
      // comes back null, the change is derived from the day slice of the
      // sparkline in this same response (see util/chart-range).
      change24h: resolveChange24h(
        toNumber(record.price_change_percentage_24h_in_currency) ?? toNumber(record.price_change_percentage_24h),
        sparkline,
        price,
      ),
      imageUrl: typeof record.image === 'string' && record.image.length > 0 ? record.image : undefined,
      marketCapUsd: toNumber(record.market_cap),
      priceUsd: price,
      sparkline7d: sparkline,
      volume24hUsd: toNumber(record.total_volume),
    }
  }
  return result
}

// The whole catalog's prices, changes, volumes and logos in ONE request.
// This replaces the old per-mint price loop for catalog tokens: the keyless
// public API allows only one contract address per /simple/token_price call,
// so pricing 52 catalog tokens used to take 52 sequential requests from the
// phone, most of which failed or hung.
export async function fetchCatalogMarkets(baseUrl: string): Promise<Record<string, CatalogMarket>> {
  const ids = TOKEN_CATALOG.map((entry) => entry.coingeckoId).join(',')
  const json = await getJson(
    baseUrl,
    `/coins/markets?vs_currency=usd&ids=${encodeURIComponent(ids)}&price_change_percentage=24h&sparkline=true`,
  )
  return parseCatalogMarkets(json)
}

// Address batching (v1.3.7, finding N21): the multi-address form
// accepts many contract addresses in ONE request
// (contract_addresses=a,b,c / tokens/multi/a,b,c) — WHERE the
// provider allows it. Callers dedupe through this helper and cut
// the list into batches of at most PRICE_ADDRESS_BATCH_SIZE
// addresses — large enough that a big wallet costs a handful of
// requests instead of one per mint, small enough that the URL
// stays far below any length limit and one rate-limited batch
// only ever costs its own mints their prices.
//
// The exception is the price endpoint on the OFFICIAL host
// (finding N25): the keyless public API allows only ONE contract
// address per /simple/token_price request and rejects more with
// error_code 10012, so the batch size for prices is a property of
// the base URL (see priceAddressBatchSize), not a constant. The
// GeckoTerminal image endpoint takes 30 at once on any base —
// verified live — so images keep the constant.
export const PRICE_ADDRESS_BATCH_SIZE = 30

// How many addresses one /simple/token_price request may carry
// for a given base URL: 1 for the official CoinGecko hosts (the
// app sends no key there, and the keyless limit is 1 — sending 30
// made every non-catalog price vanish at once when the single
// rejected batch was dropped), the full batch for a custom proxy
// base (the user's proxy injects a paid-plan key server-side,
// whose limit is higher). A proxy that turns out to limit anyway
// is still covered by the error_code 10012 fallback in
// fetchPriceBatchInto below.
export function priceAddressBatchSize(baseUrl: string): number {
  try {
    return isOfficialCoingeckoHost(new URL(baseUrl).hostname) ? 1 : PRICE_ADDRESS_BATCH_SIZE
  } catch {
    return PRICE_ADDRESS_BATCH_SIZE
  }
}

export function chunkAddresses(addresses: readonly string[], size: number = PRICE_ADDRESS_BATCH_SIZE): string[][] {
  const unique = [...new Set(addresses)]
  const chunks: string[][] = []
  for (let i = 0; i < unique.length; i += size) {
    chunks.push(unique.slice(i, i + size))
  }
  return chunks
}

// The outcome of one fetchTokenPrices round: the prices it found,
// plus whether the round is PARTIAL — some non-catalog mints were
// left unpriced, either because the per-round cap below skipped
// them or because their batch failed (finding N48). The layers
// above read `partial` to mark their totals as incomplete instead
// of presenting a part-priced balance as the whole story. Catalog
// failures never produce a result at all: that layer still throws
// (findings N33/N38), so a resolved result always carries complete
// catalog prices for the mints that were requested.
export interface TokenPricesResult {
  partial: boolean
  prices: Record<string, SimplePrice>
}

// The per-round REQUEST budget for the non-catalog price pass
// (findings N48, N51). The public budget on the official host —
// the app's default base — is roughly 30 requests per minute,
// and a budget is spent in requests, not in mints. N48 first
// capped the pass at this many MINTS, but on the official host
// every non-catalog mint costs its own request (batch size 1,
// finding N25) AND the round's single catalog request rides in
// the same minute, so a round carrying a catalog mint sent one
// request over budget — 31, not 30 — and the stray mint at the
// boundary always ate the 429 (finding N51, Accio's stub
// arithmetic). The number of mints a round prices is therefore
// DERIVED from this budget in fetchTokenPrices: on a per-mint
// base it is the budget minus the requests the rest of the
// round spends (the one catalog request); on a batched proxy
// base the same number caps the mint list, where those mints
// ride a single request and the cap costs nothing. An unbounded
// stray-mint list (a spam-filled wallet can hold hundreds) is
// what the budget exists for: without it one load blew the
// whole minute, and a single 429 anywhere in the round then
// discarded every price with it. Which mints make the cut is
// the value ranking in fetchTokenPrices, so what stays
// unpriced is the dust at the bottom of the wallet, never its
// main positions.
export const NON_CATALOG_PRICE_LIMIT = 30

export async function fetchTokenPrices(
  baseUrl: string,
  mints: string[],
  holdings?: readonly { amount: number; mint: string; priceUsd?: number }[],
): Promise<TokenPricesResult> {
  if (mints.length === 0) {
    return { partial: false, prices: {} }
  }
  const result: Record<string, SimplePrice> = {}
  // Catalog mints are priced from the single /coins/markets request above
  // instead of falling back to dozens of per-mint calls. A failure of
  // that one request is COLLECTED here, not swallowed: it is rethrown
  // after the non-catalog pass below (finding N33). The old try/catch
  // resolved successfully with the catalog mints silently unpriced, so
  // the token-prices query never entered an error state — no banner
  // could ever show (the N28 rule keys off the query error), catalog
  // rows rendered blank, and the portfolio total summed the missing
  // values as 0: a wallet holding 1,000 USDC plus $5 of stray tokens
  // read as $5 in total, with no sign anything was wrong. One 429 on
  // that single 50-id request blanks every catalog token at once,
  // which made it the largest silent price-loss path in the app.
  let catalogFailure: unknown
  // Whether this round spends the one catalog request at all —
  // the non-catalog pass below counts it against the round's
  // request budget (finding N51).
  const catalogRequested = mints.some((mint) => catalogByMint(mint))
  if (catalogRequested) {
    try {
      const markets = await fetchCatalogMarkets(baseUrl)
      for (const mint of mints) {
        const market = markets[mint]
        if (market) {
          result[mint] = { usd: market.priceUsd, usd24hChange: market.change24h }
        }
      }
      // A successful response can still be INCOMPLETE (finding N38):
      // the request did not fail, but a requested catalog mint
      // produced no price — its row was absent from the response, or
      // the row came back with a null current_price, which
      // parseCatalogMarkets drops. That used to resolve as success
      // exactly like the N33 swallow did: the query never entered an
      // error state, the row rendered blank, and the total summed
      // the absence as 0. There is no recovery path either — the
      // non-catalog pass below filters catalog mints out by
      // construction, so an absent catalog mint is never retried
      // through /simple/token_price. The catalog is curated to
      // tokens CoinGecko prices completely, so a requested catalog
      // mint without a price is a failed catalog round, not an
      // honest blank: it is collected as the catalog failure and
      // rethrown below, under the same rule as a failed request.
      // Only REQUESTED mints count — the response also omits rows
      // for catalog tokens nobody asked for, which is not a failure.
      const unpricedCatalogMint = mints.find((mint) => catalogByMint(mint) && result[mint] === undefined)
      if (unpricedCatalogMint !== undefined) {
        catalogFailure = new Error(
          `CoinGecko catalog response carried no price for requested catalog mint ${unpricedCatalogMint}`,
        )
      }
    } catch (error) {
      catalogFailure = error
    }
  }
  // Non-catalog mints (a wallet holding that is not in the catalog)
  // are priced through the same endpoint, cut into batches whose
  // size depends on the base URL (see priceAddressBatchSize). An
  // earlier version fetched them one mint per request under the
  // assumption that the list is small by construction — it is not:
  // a Solana wallet's token accounts are unbounded (airdrop and
  // spam tokens arrive uninvited) and the portfolio caller passes
  // every one of them, so 40 stray mints cost 40 sequential
  // requests, ran into the public API's rate limit, and the mints
  // that failed on a 429 rendered unpriced, silently understating
  // the portfolio total (finding N21). The first batched version
  // then cut batches of 30 for EVERY base — including the official
  // host, the app's default, whose keyless limit is a single
  // address — so one rejected batch took all its mints' prices
  // with it (finding N25, a regression born from the N21 fix).
  const nonCatalogMints = mints.filter((mint) => !catalogByMint(mint) && !result[mint])
  // The round prices only the top of these, ranked by VALUE
  // (finding N52): a holding's amount times the last price the
  // app knows for its mint — the previous round's price, which
  // the caller passes in on the holding. N48 ranked by raw
  // amount alone, and raw amount is a number an attacker
  // controls: anyone can airdrop a victim freshly minted tokens
  // with a supply of 1e12, and every one of them outranked the
  // victim's real positions (5 tokens at $100) for the round's
  // slots — permanently, since the ranking recomputes from the
  // same amounts every round — so the real value silently fell
  // out of the total while its row kept rendering, fiat-less.
  // A mint with a known value now always ranks above one with
  // no known price, whatever its raw amount claims; among the
  // priceless, amount is the fallback order, and the input
  // order settles the rest. Mints the caller gave no amount for
  // rank as zero and keep their input order among themselves;
  // with no holdings at all the input order decides, which for
  // the wallet callers is already balance order (their
  // token-account query sorts by amount).
  //
  // How many make the cut is the request budget (findings
  // N48/N51, see NON_CATALOG_PRICE_LIMIT): on a per-mint base
  // each priced mint is a request of its own and the round's
  // catalog request spends from the same budget, so the cut is
  // the budget minus that request; on a batched base the
  // budget number caps the mint list directly. Mints past the
  // cut are not attempted: they stay unpriced this round and
  // mark it partial below.
  const amountByMint = new Map<string, number>()
  const lastPriceByMint = new Map<string, number>()
  for (const holding of holdings ?? []) {
    amountByMint.set(holding.mint, (amountByMint.get(holding.mint) ?? 0) + holding.amount)
    if (holding.priceUsd !== undefined && !lastPriceByMint.has(holding.mint)) {
      lastPriceByMint.set(holding.mint, holding.priceUsd)
    }
  }
  const rankedNonCatalog = nonCatalogMints
    .map((mint, index) => {
      const amount = amountByMint.get(mint) ?? 0
      const lastPrice = lastPriceByMint.get(mint)
      return { amount, index, mint, value: lastPrice === undefined ? undefined : amount * lastPrice }
    })
    .sort((a, b) => {
      if (a.value !== undefined && b.value !== undefined) {
        return b.value - a.value || a.index - b.index
      }
      if (a.value !== undefined) {
        return -1
      }
      if (b.value !== undefined) {
        return 1
      }
      return b.amount - a.amount || a.index - b.index
    })
  const priceBatchSize = priceAddressBatchSize(baseUrl)
  const pricedLimit =
    priceBatchSize === 1 ? Math.max(0, NON_CATALOG_PRICE_LIMIT - (catalogRequested ? 1 : 0)) : NON_CATALOG_PRICE_LIMIT
  const pricedNonCatalog = rankedNonCatalog.slice(0, pricedLimit).map((entry) => entry.mint)
  const skippedNonCatalog = rankedNonCatalog.length - pricedNonCatalog.length
  let batchFailure: unknown
  for (const batch of chunkAddresses(pricedNonCatalog, priceBatchSize)) {
    const failure = await fetchPriceBatchInto(baseUrl, batch, result)
    if (failure && !batchFailure) {
      batchFailure = failure
    }
  }
  // Every path runs BEFORE the catalog rethrow (finding N33): each
  // batch was worth attempting this round regardless of the others'
  // outcomes, and a failed catalog request still fails the whole
  // round — it is the larger blast radius (the whole catalog rides
  // on one request) and its prices anchor the totals, so the round
  // must not resolve as if it succeeded. On a first load that means
  // no data and a visible error (the portfolio shows its
  // prices-unavailable state instead of a confident wrong total);
  // on a failed refetch React Query keeps the previous data and
  // sets the error, which the N28 rule renders as last-known prices
  // with no banner.
  if (catalogFailure) {
    throw catalogFailure
  }
  // The NON-catalog layer no longer throws (finding N48 supersedes
  // the batch-layer half of the N33 rule): on the default official
  // host its batches are single requests, so one 429 among forty
  // stray mints discarded the catalog prices and every surviving
  // batch with it — the spam-filled wallets that most need help
  // lost their whole portfolio value to one rate limit. A failed
  // batch now only costs its own mints their prices, and the round
  // resolves with what it has, marked partial: skipped-by-cap and
  // failed-batch mints alike leave the round incomplete, and the
  // screens say so next to the total instead of letting it pose as
  // complete. A mint the provider simply has no price for is still
  // neither a failure nor partial — that is an honest blank.
  return { partial: skippedNonCatalog > 0 || batchFailure !== undefined, prices: result }
}

// One /simple/token_price request for a batch of mints, filling
// result in place. Failure handling lives here so the batched pass
// and the single-address fallback share it:
// - an address-limit rejection (error_code 10012) of a MULTI-address
//   batch retries that batch one address per request: the provider
//   said "fewer at a time", not "no price", so the batch's mints
//   must not be dropped. This also self-heals a custom proxy whose
//   plan limit is lower than the batch size, and any future change
//   to the provider's limit ("may be adjusted periodically");
// - any other failure stays isolated to its batch WITHIN the round:
//   those mints stay unpriced — never an invented 0 price — and the
//   other batches still run.
// The return value is the failure signal (finding N33, batch layer):
// undefined when the batch (or its healed per-address fallback)
// succeeded, otherwise the first error. A successful response that
// simply carries no entry for a mint is NOT a failure — the provider
// has no price for it, which the UI renders as an honest blank. The
// caller collects these signals: the catalog layer above still
// rethrows its own failure at the end of the pass, while a batch
// failure now marks the round partial instead of rethrowing
// (finding N48). This function used to swallow every failure and
// return void, which — stacked on the catalog swallow — made the
// token-prices query structurally incapable of ever entering an
// error state.
async function fetchPriceBatchInto(
  baseUrl: string,
  batch: string[],
  result: Record<string, SimplePrice>,
): Promise<unknown> {
  try {
    const json = asRecord(
      await getJson(
        baseUrl,
        `/simple/token_price/solana?contract_addresses=${encodeURIComponent(batch.join(','))}&vs_currencies=usd&include_24hr_change=true`,
      ),
    )
    for (const mint of batch) {
      const price = parseSimplePrice(json[mint])
      if (price) {
        result[mint] = price
      }
    }
    return undefined
  } catch (error) {
    if (batch.length > 1 && isAddressLimitError(error)) {
      let firstFailure: unknown
      for (const mint of batch) {
        const failure = await fetchPriceBatchInto(baseUrl, [mint], result)
        if (failure && !firstFailure) {
          firstFailure = failure
        }
      }
      return firstFailure
    }
    // Any other failure: this batch's mints stay unpriced, and the
    // error travels back as the batch's failure signal.
    return error
  }
}

function parseTrendingPools(json: Record<string, unknown>): TrendingPool[] {
  const data = Array.isArray(json.data) ? json.data : []
  const pools: TrendingPool[] = []
  for (const entry of data) {
    const record = asRecord(entry)
    const attributes = asRecord(record.attributes)
    // A field the provider did not send stays absent (finding N36):
    // the honest blank this file's catalog parser already demands,
    // never an invented 0 that would print as a real $0.00 price.
    const priceUsd = toNumber(attributes.base_token_price_usd)
    const change = asRecord(attributes.price_change_percentage)
    const relationships = asRecord(record.relationships)
    const baseTokenId = asRecord(asRecord(relationships.base_token).data).id
    const baseMint =
      typeof baseTokenId === 'string' && baseTokenId.startsWith('solana_')
        ? baseTokenId.slice('solana_'.length)
        : undefined
    const name = typeof attributes.name === 'string' ? attributes.name : 'Unknown pool'
    pools.push({
      baseMint,
      baseSymbol: name.split('/')[0]?.trim() || undefined,
      change24h: toNumber(change.h24),
      id: typeof record.id === 'string' ? record.id : String(pools.length),
      name,
      priceUsd,
      reserveUsd: toNumber(attributes.reserve_in_usd),
      volume24hUsd: toNumber(asRecord(attributes.volume_usd).h24),
    })
  }
  return pools
}

export async function fetchTrendingPools(baseUrl: string): Promise<TrendingPool[]> {
  // The onchain trending pools endpoint needs an API key (through the proxy).
  // Keyless, fall back to the public GeckoTerminal API, which is CoinGecko's
  // own DEX data service and serves the same payload shape without a key.
  // Both paths pass their parsed pools through onlyIdentifiedPools
  // (finding N77): a pool whose base token the provider did not
  // identify as a Solana mint has no honest swap destination and
  // leaves the list, the same Solana-only rule the stocks and
  // commodities fetches carry since N75. The gate runs before the
  // empty check, so a page of only unidentified pools counts as
  // no listable pools and the fallback still gets its turn.
  try {
    const json = asRecord(await getJson(baseUrl, '/onchain/networks/solana/trending_pools?page=1'))
    const pools = onlyIdentifiedPools(parseTrendingPools(json))
    if (pools.length > 0) {
      return pools
    }
    throw new Error('No pools returned')
  } catch {
    const response = await fetchJsonWithTimeout(
      'https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1',
      {
        headers: { accept: 'application/json' },
      },
    )
    if (!response.ok) {
      throw new Error(`Trending pools request failed with status ${response.status}`)
    }
    return onlyIdentifiedPools(parseTrendingPools(asRecord(response.data)))
  }
}

export async function fetchTokenImages(baseUrl: string, mints: string[]): Promise<Record<string, string>> {
  if (mints.length === 0) {
    return {}
  }
  // Token logos for NON-catalog mints (catalog tokens take their logo from
  // the /coins/markets response instead). Logos come from the onchain
  // multi-token endpoint (proxy) or, keyless, from GeckoTerminal, which
  // serves the same payload with CoinGecko CDN image URLs. Missing images
  // are not an error: the UI falls back to initials.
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
  // Batched like the price path (finding N21, image rider): the whole
  // list in one URL reached tens of thousands of characters for a big
  // wallet, and past the endpoint's limit EVERY logo vanished at once.
  // Per batch: proxy first, GeckoTerminal fallback on failure, and a
  // batch that fails both ways only costs its own mints their logos.
  const result: Record<string, string> = {}
  for (const batch of chunkAddresses(mints)) {
    const csv = batch.join(',')
    try {
      Object.assign(result, parse(asRecord(await getJson(baseUrl, `/onchain/networks/solana/tokens/multi/${csv}`))))
      continue
    } catch {
      // Fall through to the keyless fallback for this batch.
    }
    try {
      const response = await fetchJsonWithTimeout(
        `https://api.geckoterminal.com/api/v2/networks/solana/tokens/multi/${csv}`,
        {
          headers: { accept: 'application/json' },
        },
      )
      if (response.ok) {
        Object.assign(result, parse(asRecord(response.data)))
      }
    } catch {
      // This batch stays imageless; the UI falls back to initials.
    }
  }
  return result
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
  const json = asRecord(await getJson(baseUrl, `/onchain/networks/solana/tokens/${encodeURIComponent(tokenAddress)}`))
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
    // A missing price stays absent (finding N36), never an invented 0.
    priceUsd: toNumber(attributes.price_usd),
    symbol: typeof attributes.symbol === 'string' ? attributes.symbol : '?',
    totalReserveUsd: toNumber(attributes.total_reserve_in_usd),
  }
}

function parseCoinDetail(json: Record<string, unknown>, fallbackAddress: string): TokenInfo {
  const marketData = asRecord(json.market_data)
  const detailPlatforms = asRecord(json.detail_platforms)
  const solanaPlatform = asRecord(detailPlatforms.solana)
  const platforms = asRecord(json.platforms)
  const image = asRecord(json.image)
  const decimals = toNumber(solanaPlatform.decimal_place)
  const solanaAddress =
    (typeof platforms.solana === 'string' && platforms.solana.length > 0 ? platforms.solana : undefined) ??
    (typeof solanaPlatform.contract_address === 'string' && solanaPlatform.contract_address.length > 0
      ? solanaPlatform.contract_address
      : undefined)
  return {
    address: solanaAddress ?? fallbackAddress,
    decimals: decimals !== undefined ? decimals : 0,
    fdvUsd: toNumber(asRecord(marketData.fully_diluted_valuation).usd),
    imageUrl: typeof image.large === 'string' ? image.large : undefined,
    marketCapUsd: toNumber(asRecord(marketData.market_cap).usd),
    name: typeof json.name === 'string' ? json.name : 'Unknown token',
    // A missing price stays absent (finding N36), never an invented 0.
    priceUsd: toNumber(asRecord(marketData.current_price).usd),
    symbol: typeof json.symbol === 'string' ? json.symbol.toUpperCase() : '?',
    volume24hUsd: toNumber(asRecord(marketData.total_volume).usd),
  }
}

async function fetchTokenInfoByContract(baseUrl: string, tokenAddress: string): Promise<TokenInfo> {
  const json = asRecord(
    await getJson(
      baseUrl,
      `/coins/solana/contract/${encodeURIComponent(tokenAddress)}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false`,
    ),
  )
  return parseCoinDetail(json, tokenAddress)
}

// Token info for a coin known only by its CoinGecko id (e.g. a tokenized
// stock from the category list that has no catalogued Solana mint). The
// coin detail endpoint carries the same market data; the Solana address is
// filled in when CoinGecko lists one.
export async function fetchTokenInfoById(baseUrl: string, coinId: string): Promise<TokenInfo> {
  const json = asRecord(
    await getJson(
      baseUrl,
      `/coins/${encodeURIComponent(coinId)}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false`,
    ),
  )
  return parseCoinDetail(json, coinId)
}

// Parse a /coins/markets response into tokenized-stock rows (also used
// for the tokenized commodities, which share the exact row shape). Rows
// without an id or a price are skipped; nothing is invented for them.
export function parseTokenizedMarkets(json: unknown): TokenizedStock[] {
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
    const sparkline = parseSparkline(record.sparkline_in_7d)
    stocks.push({
      // A few of these rows (verified live: DAKS, GOOGON, SNDKX) carry a
      // null official 24h change alongside real prices and volumes. When
      // that happens the change is derived from the row's own sparkline
      // day slice instead of rendering a dash; the official value, when
      // present, always wins.
      change24h: resolveChange24h(toNumber(record.price_change_percentage_24h), sparkline, price),
      id: record.id,
      imageUrl: typeof record.image === 'string' ? record.image : undefined,
      marketCapUsd: toNumber(record.market_cap),
      name: typeof record.name === 'string' ? record.name : 'Unknown',
      priceUsd: price,
      sparkline7d: sparkline,
      symbol: typeof record.symbol === 'string' ? record.symbol.toUpperCase() : '?',
      volume24hUsd: toNumber(record.total_volume),
    })
  }
  return stocks
}

// Tokenized stocks and ETFs are the long tail this hackathon is named for:
// real-world assets trading as tokens. CoinGecko's tokenized-stock category
// covers them with plain market data, no contract address needed. The
// bStocks rows are dropped on the way in (finding N70, see withoutBStocks):
// that issuer has no verified mint in the catalog, so its rows could never
// be swapped here, and the user ordered them out of the list entirely.
// Since finding N75 the same order covers every issuer without a catalog
// mint, so the parsed rows also pass onlySwappable: the list carries only
// the rows that can actually open Swap (verified live 2026-12-09: 21 of
// the category's 100 rows, every one an xStocks row). The commodities
// fetch below shares the parser and, since N75, the onlySwappable gate —
// but NOT the bStocks filter, which is a stocks-issuer rule.
export async function fetchTokenizedStocks(baseUrl: string): Promise<TokenizedStock[]> {
  const json = await getJson(
    baseUrl,
    '/coins/markets?vs_currency=usd&category=tokenized-stock&order=market_cap_desc&per_page=100&page=1&price_change_percentage=24h&sparkline=true',
  )
  return onlySwappable(withoutBStocks(parseTokenizedMarkets(json)))
}

// Tokenized commodities: gold and silver that trade as tokens, priced by
// CoinGecko. Fixed id list; every id was checked live on 2026-12-07 and
// returns a price, a 24h change and a 24h volume. The abrdn platinum and
// palladium xStocks were dropped in v1.3.6: CoinGecko carries no 24h
// change or volume for them, so their rows could only render blanks.
// Tether Gold rides as tether-gold-tokens, not tether-gold (finding
// N73): CoinGecko carries the native coin (tether-gold) with NO Solana
// platform at all, and the Solana-traded form as a separate coin —
// XAUT0, the LayerZero-bridged Tether Gold operated by Everdawn Labs —
// whose own platform listing names the Solana mint. Listing the
// native coin here made the largest commodity row permanently
// unswappable: no catalog entry could ever match it honestly.
// Since finding N75 the parsed rows pass onlySwappable, the same
// gate as the stocks fetch: the user extended the Solana-only
// rule to this list, so the Kinesis and Comtech rows (KAU, KAG,
// CGO — no verified Solana mint, see the identity util) leave
// the list, and what remains is PAXG, XAUT0 and VNXAU.
export async function fetchTokenizedCommodities(baseUrl: string): Promise<TokenizedStock[]> {
  const json = await getJson(
    baseUrl,
    '/coins/markets?vs_currency=usd&ids=pax-gold,tether-gold-tokens,kinesis-silver,kinesis-gold,vnx-gold,comtech-gold&price_change_percentage=24h&sparkline=true',
  )
  return onlySwappable(parseTokenizedMarkets(json))
}

// Parse a /coins/{id}/market_chart response into a bare price series.
// The endpoint answers { prices: [[timestampMs, price], ...] }; entries
// that are not a finite numeric price are dropped, and a series shorter
// than two points is no series at all.
export function parseMarketChart(json: unknown): number[] | undefined {
  const record = asRecord(json)
  const prices = record.prices
  if (!Array.isArray(prices)) {
    return undefined
  }
  const series: number[] = []
  for (const point of prices) {
    if (Array.isArray(point)) {
      const price = toNumber(point[1])
      if (price !== undefined) {
        series.push(price)
      }
    }
  }
  return series.length >= 2 ? series : undefined
}

// The 30-day series behind the big charts' 1M range. Fetched per token,
// only when the user selects 1M on that token's chart — never as part of
// the batch catalog request. Goes through getJson like everything else,
// so it uses the configured base URL (public API or the user's proxy,
// proxy token header included).
export async function fetchMarketChart(baseUrl: string, coinId: string): Promise<number[]> {
  const json = await getJson(baseUrl, `/coins/${encodeURIComponent(coinId)}/market_chart?vs_currency=usd&days=30`)
  const series = parseMarketChart(json)
  if (!series) {
    throw new Error(`CoinGecko market_chart returned no usable series for ${coinId}`)
  }
  return series
}
