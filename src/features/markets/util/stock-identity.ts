import { catalogByCoinId, TOKEN_CATALOG, type CatalogToken } from '@/features/catalog/token-catalog'
import type { TokenizedStock } from '@/features/markets/data-access/coingecko-client'

// Who issued a tokenized-stock row, read from CoinGecko's own name
// for the token — the name is the authoritative identity the row
// already carries (finding N69). The tokenized-stock category lists
// the same company from many issuers side by side (verified live
// 2026-12-08: bStocks, xStocks, Ondo, Coinbase, EQX, Robinhood,
// Reality, Backpack), and the issuer is the only thing that tells
// the rows apart; the bare symbol suffix (B, X, ON, C, EQ prefix,
// no suffix at all) is an issuer convention, not an identity.
const ISSUER_PATTERNS: { label: string; needle: string }[] = [
  { label: 'bStocks', needle: 'bStocks' },
  { label: 'Ondo', needle: 'Ondo' },
  { label: 'Coinbase', needle: 'Coinbase Tokenized' },
  { label: 'EQX', needle: 'EQX' },
  { label: 'Robinhood', needle: 'Robinhood Token' },
  { label: 'Reality', needle: 'Reality' },
  { label: 'Backpack', needle: 'Backpack' },
  { label: 'xStocks', needle: 'xStock' },
]

export function stockIssuer(name: string): string | undefined {
  for (const pattern of ISSUER_PATTERNS) {
    if (name.includes(pattern.needle)) {
      return pattern.label
    }
  }
  return undefined
}

// The company a tokenized-stock row tracks, with the issuer
// decoration CoinGecko appends to the name removed — the issuer is
// shown separately (see the StockTable row), so the company name
// no longer spends its one visible line repeating it, and two rows
// for one company stop reading as the same row twice. A name with
// no known decoration is returned as it came.
export function stockCompanyName(name: string): string {
  const company = name
    .replace(/\s*\((?:bStocks|Ondo|Coinbase|EQX)[^)]*\)\s*$/, '')
    .replace(/\s*\(Backpack Securities\)\s*$/, '')
    .replace(/\s+Tokenized Stock \(Reality\)\s*$/, '')
    .replace(/\s*\(Reality\)\s*$/, '')
    .replace(/\s+•\s+Robinhood Token\s*$/, '')
    .replace(/\s+xStock\s*$/, '')
    .trim()
  return company.length > 0 ? company : name
}

// The rows the Stocks list carries at all (finding N70, user
// order from the 1.3.10 APK test): every bStocks row is dropped
// before the list is built. bStocks has no verified Solana mint
// in the app catalog, so under the exact-match rule (N69) every
// one of its rows could only ever answer a tap with the
// not-available-for-swap explanation — 28 of the live category's
// 100 rows were dead rows of that kind, and the user ordered
// them gone from the list, not labelled. The criterion is the
// ISSUER, read by stockIssuer from CoinGecko's own name: not the
// symbol suffix (a B ending is an issuer convention, and another
// issuer's B-ending symbol is a different, listable token), and
// not the catalog match (other issuers without a catalog mint —
// Ondo, Coinbase, EQX, Reality, Backpack — stay listed exactly
// as the user ordered; only bStocks goes). Applied to the
// tokenized-stock fetch only: the commodity rows share the row
// shape and the parser, and none of them is a bStocks row.
export function withoutBStocks(stocks: TokenizedStock[]): TokenizedStock[] {
  return stocks.filter((stock) => stockIssuer(stock.name) !== 'bStocks')
}

// Match a Markets list row (tokenized stock or commodity from a
// CoinGecko category list) back to a catalog token with a known
// Solana mint: by CoinGecko id, then by EXACT symbol among the
// stock and commodity entries. Nothing looser (finding N69): the
// previous rule stripped one trailing X or B from both symbols
// before comparing, which equated different issuers' tokens —
// verified against the live category, every bStocks row (NVDAB,
// COINB, CRCLB, ...) and every bare-ticker Robinhood row (NVDA,
// META, TSLA, ...) silently opened the xStocks mint of the same
// company, a different token from a different issuer than the row
// the user tapped. An unmatched row is honest: it has no verified
// mint in the catalog, and the table says so on tap.
export function catalogMatchForStock(stock: TokenizedStock): CatalogToken | undefined {
  const byId = catalogByCoinId(stock.id)
  if (byId) {
    return byId
  }
  const symbol = stock.symbol.toUpperCase()
  return TOKEN_CATALOG.find(
    (entry) =>
      (entry.category === 'stocks' || entry.category === 'commodities') && entry.symbol.toUpperCase() === symbol,
  )
}
