// Shared token catalog for the Markets menu and the Send token picker.
//
// Every mint below was verified against CoinGecko on 2026-12-06: the
// coin's own CoinGecko page lists exactly this Solana contract address
// (platforms.solana) and these decimals (detail_platforms), and the coin
// has a live CoinGecko price. Nothing is included on reputation alone.
// Prices and images are fetched live from CoinGecko at runtime through
// the configured base URL; this file only carries identities.
//
// v1.3.6 audit (2026-12-07): the whole catalog was re-checked against one
// /coins/markets response (price, 24h change, 24h volume, sparkline).
// The abrdn platinum (PPLTX) and palladium (PALLX) xStocks were removed:
// CoinGecko returns a price for them but no 24h change and no volume at
// all, and GeckoTerminal shows no Solana pool for either mint, so their
// PnL column could only ever render blank. Rule from the user: a token
// without complete CoinGecko data does not enter the catalog.
//
// Note: send execution never trusts these decimals for held tokens — the
// Send screen uses the decimals read from the wallet's own token accounts
// on-chain, and the transfer builder re-reads the sender's balance from
// RPC before signing. Catalog decimals are a display fallback only.
//
// v1.3.7 audit (finding N17): the decimals above were originally taken
// from CoinGecko's detail_platforms, and one entry disagreed with the
// mint itself — AMDX carried 18 here while the mint account on-chain
// has 8 (read independently from two mainnet RPC endpoints). The Swap
// screen parses the typed amount with these decimals, so that one
// wrong number would have scaled the debit by 10^10 while every
// on-screen figure stayed self-consistent. All 50 entries were
// re-read from the mint accounts on 2026-12-07 and AMDX was the only
// mismatch; the readings are pinned in
// scripts/fixtures/catalog-onchain-decimals.json and the catalog suite
// compares every entry against that snapshot offline. The Swap screen
// additionally refuses to quote or sign when the on-chain decimals of
// the selected input mint disagree with the decimals it would parse
// with (see swap/util/decimals-guard).

export type CatalogCategory = 'crypto' | 'stocks' | 'commodities'

export interface CatalogToken {
  category: CatalogCategory
  coingeckoId: string
  decimals: number
  mint: string
  name: string
  symbol: string
}

export const TOKEN_CATALOG: CatalogToken[] = [
  {
    category: 'crypto',
    coingeckoId: 'solana',
    decimals: 9,
    mint: 'So11111111111111111111111111111111111111112',
    name: 'Solana',
    symbol: 'SOL',
  },
  {
    category: 'crypto',
    coingeckoId: 'usd-coin',
    decimals: 6,
    mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    name: 'USD Coin',
    symbol: 'USDC',
  },
  {
    category: 'crypto',
    coingeckoId: 'tether',
    decimals: 6,
    mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
    name: 'Tether USD',
    symbol: 'USDT',
  },
  {
    category: 'crypto',
    coingeckoId: 'jupiter-exchange-solana',
    decimals: 6,
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    name: 'Jupiter',
    symbol: 'JUP',
  },
  {
    category: 'crypto',
    coingeckoId: 'jito-governance-token',
    decimals: 9,
    mint: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL',
    name: 'Jito',
    symbol: 'JTO',
  },
  {
    category: 'crypto',
    coingeckoId: 'jito-staked-sol',
    decimals: 9,
    mint: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn',
    name: 'Jito Staked SOL',
    symbol: 'JITOSOL',
  },
  {
    category: 'crypto',
    coingeckoId: 'pyth-network',
    decimals: 6,
    mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3',
    name: 'Pyth Network',
    symbol: 'PYTH',
  },
  {
    category: 'crypto',
    coingeckoId: 'raydium',
    decimals: 6,
    mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
    name: 'Raydium',
    symbol: 'RAY',
  },
  {
    category: 'crypto',
    coingeckoId: 'orca',
    decimals: 6,
    mint: 'orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE',
    name: 'Orca',
    symbol: 'ORCA',
  },
  {
    category: 'crypto',
    coingeckoId: 'bonk',
    decimals: 5,
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    name: 'Bonk',
    symbol: 'BONK',
  },
  {
    category: 'crypto',
    coingeckoId: 'dogwifcoin',
    decimals: 6,
    mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
    name: 'dogwifhat',
    symbol: 'WIF',
  },
  {
    category: 'crypto',
    coingeckoId: 'book-of-meme',
    decimals: 6,
    mint: 'ukHH6c7mMyiWCf1b9pnWe25TSpkDDt3H5pQZgZ74J82',
    name: 'BOOK OF MEME',
    symbol: 'BOME',
  },
  {
    category: 'crypto',
    coingeckoId: 'popcat',
    decimals: 9,
    mint: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr',
    name: 'Popcat',
    symbol: 'POPCAT',
  },
  {
    category: 'crypto',
    coingeckoId: 'cat-in-a-dogs-world',
    decimals: 5,
    mint: 'MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5',
    name: 'cat in a dogs world',
    symbol: 'MEW',
  },
  {
    category: 'crypto',
    coingeckoId: 'render-token',
    decimals: 8,
    mint: 'rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof',
    name: 'Render',
    symbol: 'RENDER',
  },
  {
    category: 'crypto',
    coingeckoId: 'helium',
    decimals: 8,
    mint: 'hntyVP6YFm1Hg25TN9WGLqM12b8TQmcknKrdu1oxWux',
    name: 'Helium',
    symbol: 'HNT',
  },
  {
    category: 'crypto',
    coingeckoId: 'wormhole',
    decimals: 6,
    mint: '85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ',
    name: 'Wormhole',
    symbol: 'W',
  },
  {
    category: 'crypto',
    coingeckoId: 'kamino',
    decimals: 6,
    mint: 'KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS',
    name: 'Kamino',
    symbol: 'KMNO',
  },
  {
    category: 'crypto',
    coingeckoId: 'pump-fun',
    decimals: 6,
    mint: 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn',
    name: 'Pump.fun',
    symbol: 'PUMP',
  },
  {
    category: 'crypto',
    coingeckoId: 'official-trump',
    decimals: 6,
    mint: '6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN',
    name: 'Official Trump',
    symbol: 'TRUMP',
  },
  {
    category: 'crypto',
    coingeckoId: 'pudgy-penguins',
    decimals: 6,
    mint: '2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv',
    name: 'Pudgy Penguins',
    symbol: 'PENGU',
  },
  {
    category: 'crypto',
    coingeckoId: 'grass',
    decimals: 9,
    mint: 'Grass7B4RdKfBCjTKgSqnXkqjwiGvQyFbuSCUJr3XXjs',
    name: 'Grass',
    symbol: 'GRASS',
  },
  {
    category: 'crypto',
    coingeckoId: 'marinade',
    decimals: 9,
    mint: 'MNDEFzGvMt87ueuHvVU9VcTqsAP5b3fTGPsHuuPA5ey',
    name: 'Marinade',
    symbol: 'MNDE',
  },
  {
    category: 'crypto',
    coingeckoId: 'drift-protocol',
    decimals: 6,
    mint: 'DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7',
    name: 'Drift Protocol',
    symbol: 'DRIFT',
  },
  {
    category: 'crypto',
    coingeckoId: 'tensor',
    decimals: 9,
    mint: 'TNSRxcUxoT9xBG3de7PiJyTDYu7kskLqcpddxnEJAS6',
    name: 'Tensor',
    symbol: 'TNSR',
  },
  {
    category: 'crypto',
    coingeckoId: 'jupiter-perpetuals-liquidity-provider-token',
    decimals: 6,
    mint: '27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4',
    name: 'Jupiter Perpetuals Liquidity Provider Token',
    symbol: 'JLP',
  },
  {
    category: 'crypto',
    coingeckoId: 'chainlink',
    decimals: 9,
    mint: 'LinkhB3afbBKb2EQQu7s7umdZceV3wcvAUJhQAfQ23L',
    name: 'Chainlink',
    symbol: 'LINK',
  },
  {
    category: 'crypto',
    coingeckoId: 'wrapped-bitcoin',
    decimals: 8,
    mint: '5XZw2LKTyrfvfiskJ78AMpackRjPcyCif1WhUsPDuVqQ',
    name: 'Wrapped Bitcoin',
    symbol: 'WBTC',
  },
  {
    category: 'crypto',
    coingeckoId: 'helium-mobile',
    decimals: 6,
    mint: 'mb1eu7TzEc71KxDpsmsKoucSSuuoGLv1drys1oP2jh6',
    name: 'Helium Mobile',
    symbol: 'MOBILE',
  },
  {
    category: 'crypto',
    coingeckoId: 'access-protocol',
    decimals: 6,
    mint: '5MAYDfq5yxtudAhtfyuMBuHZjgAbaS9tbEyEQYAhDS5y',
    name: 'Access Protocol',
    symbol: 'ACS',
  },
  {
    category: 'stocks',
    coingeckoId: 'apple-xstock',
    decimals: 8,
    mint: 'XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp',
    name: 'Apple xStock',
    symbol: 'AAPLX',
  },
  {
    category: 'stocks',
    coingeckoId: 'tesla-xstock',
    decimals: 8,
    mint: 'XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB',
    name: 'Tesla xStock',
    symbol: 'TSLAX',
  },
  {
    category: 'stocks',
    coingeckoId: 'nvidia-xstock',
    decimals: 8,
    mint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
    name: 'NVIDIA xStock',
    symbol: 'NVDAX',
  },
  {
    category: 'stocks',
    coingeckoId: 'microsoft-xstock',
    decimals: 8,
    mint: 'XspzcW1PRtgf6Wj92HCiZdjzKCyFekVD8P5Ueh3dRMX',
    name: 'Microsoft xStock',
    symbol: 'MSFTX',
  },
  {
    category: 'stocks',
    coingeckoId: 'amazon-xstock',
    decimals: 8,
    mint: 'Xs3eBt7uRfJX8QUs4suhyU8p2M6DoUDrJyWBa8LLZsg',
    name: 'Amazon xStock',
    symbol: 'AMZNX',
  },
  {
    category: 'stocks',
    coingeckoId: 'alphabet-xstock',
    decimals: 8,
    mint: 'XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN',
    name: 'Alphabet xStock',
    symbol: 'GOOGLX',
  },
  {
    category: 'stocks',
    coingeckoId: 'meta-xstock',
    decimals: 8,
    mint: 'Xsa62P5mvPszXL1krVUnU5ar38bBSVcWAB6fmPCo5Zu',
    name: 'Meta xStock',
    symbol: 'METAX',
  },
  {
    category: 'stocks',
    coingeckoId: 'coinbase-xstock',
    decimals: 8,
    mint: 'Xs7ZdzSHLU9ftNJsii5fCeJhoRWSC32SQGzGQtePxNu',
    name: 'Coinbase xStock',
    symbol: 'COINX',
  },
  {
    category: 'stocks',
    coingeckoId: 'microstrategy-xstock',
    decimals: 8,
    mint: 'XsP7xzNPvEHS1m6qfanPUGjNmdnmsLKEoNAnHjdxxyZ',
    name: 'MicroStrategy xStock',
    symbol: 'MSTRX',
  },
  {
    category: 'stocks',
    coingeckoId: 'sp500-xstock',
    decimals: 8,
    mint: 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W',
    name: 'SP500 xStock',
    symbol: 'SPYX',
  },
  {
    category: 'stocks',
    coingeckoId: 'nasdaq-xstock',
    decimals: 8,
    mint: 'Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ',
    name: 'Nasdaq xStock',
    symbol: 'QQQX',
  },
  {
    category: 'stocks',
    coingeckoId: 'netflix-xstock',
    decimals: 8,
    mint: 'XsEH7wWfJJu2ZT3UCFeVfALnVA6CP5ur7Ee11KmzVpL',
    name: 'Netflix xStock',
    symbol: 'NFLXX',
  },
  {
    category: 'stocks',
    coingeckoId: 'amd-xstock',
    decimals: 8,
    mint: 'XsXcJ6GZ9kVnjqGsjBnktRcuwMBmvKWh8S93RefZ1rF',
    name: 'AMD xStock',
    symbol: 'AMDX',
  },
  {
    category: 'stocks',
    coingeckoId: 'broadcom-xstock',
    decimals: 8,
    mint: 'XsgSaSvNSqLTtFuyWPBhK9196Xb9Bbdyjj4fH3cPJGo',
    name: 'Broadcom xStock',
    symbol: 'AVGOX',
  },
  {
    category: 'stocks',
    coingeckoId: 'robinhood-xstock',
    decimals: 8,
    mint: 'XsvNBAYkrDRNhA7wPHQfX3ZUXZyZLdnCQDfHZ56bzpg',
    name: 'Robinhood xStock',
    symbol: 'HOODX',
  },
  {
    category: 'stocks',
    coingeckoId: 'tsmc-xstock',
    decimals: 8,
    mint: 'XsafvsGtzFqqHgTnA3aPC83EAMkacU5mcGtcSayhpVV',
    name: 'TSMC xStock',
    symbol: 'TSMX',
  },
  {
    category: 'stocks',
    coingeckoId: 'circle-xstock',
    decimals: 8,
    mint: 'XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1',
    name: 'Circle xStock',
    symbol: 'CRCLX',
  },
  {
    category: 'stocks',
    coingeckoId: 'spacex-xstocks',
    decimals: 8,
    mint: 'Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8',
    name: 'SpaceX xStock',
    symbol: 'SPCXX',
  },
  {
    category: 'stocks',
    coingeckoId: 'strategy-pp-variable-xstock',
    decimals: 8,
    mint: 'Xs78JED6PFZxWc2wCEPspZW9kL3Se5J7L5TChKgsidH',
    name: 'Strategy PP Variable xStock',
    symbol: 'STRCX',
  },
  {
    category: 'stocks',
    coingeckoId: 'anthropic-xstock',
    decimals: 8,
    mint: 'XsYzw7XHj8K2WHeoeNQVyevMmzjzXfcJ8tQ4FmdN1DL',
    name: 'Anthropic xStock',
    symbol: 'ANTX',
  },
  {
    category: 'stocks',
    coingeckoId: 'intel-xstock',
    decimals: 8,
    mint: 'XshPgPdXFRWB8tP1j82rebb2Q9rPgGX37RuqzohmArM',
    name: 'Intel xStock',
    symbol: 'INTCX',
  },
  {
    category: 'stocks',
    coingeckoId: 'sandisk-corporation-xstock',
    decimals: 8,
    mint: 'Xswbpc8UqU6e1j9QZEWCjBMjyvz4twqD7PCy6j2e7jj',
    name: 'Sandisk Corporation xStock',
    symbol: 'SNDKX',
  },
  {
    category: 'stocks',
    coingeckoId: 'sk-hynix-xstock',
    decimals: 8,
    mint: 'XsnhgGRQwhExfS2bmWzR6EYddKGPRGDEjeJsatkmKqU',
    name: 'SK Hynix xStock',
    symbol: 'SKHYX',
  },
  {
    category: 'stocks',
    coingeckoId: 'marvell-xstock',
    decimals: 8,
    mint: 'XsuxRGDzbLjnJ72v74b7p9VY6N66uYgTCyfwwRjVCJA',
    name: 'Marvell xStock',
    symbol: 'MRVLX',
  },
  {
    category: 'commodities',
    coingeckoId: 'vnx-gold',
    decimals: 9,
    mint: '9TPL8droGJ7jThsq4momaoz6uhTcvX2SeMqipoPmNa8R',
    name: 'VNX Gold',
    symbol: 'VNXAU',
  },
  {
    category: 'commodities',
    coingeckoId: 'pax-gold',
    decimals: 6,
    mint: '5GgRAEmv8ZxF2PR5hY72Qs5x1bnQ6UK2RbTPoqJ3wSwW',
    name: 'PAX Gold',
    symbol: 'PAXG',
  },
  {
    category: 'commodities',
    coingeckoId: 'tether-gold-tokens',
    decimals: 6,
    mint: 'AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P',
    name: 'Tether Gold',
    symbol: 'XAUT0',
  },
]

export function catalogByMint(mint: string): CatalogToken | undefined {
  return TOKEN_CATALOG.find((entry) => entry.mint === mint)
}

export function catalogByCoinId(coingeckoId: string): CatalogToken | undefined {
  return TOKEN_CATALOG.find((entry) => entry.coingeckoId === coingeckoId)
}

// The display symbol for a mint, resolved the same way on every
// screen (the Markets asset list, the Wallet portfolio): the catalog
// alone. Its identities are verified. A symbol the provider's
// metadata claims for a non-catalog mint is NOT a display identity:
// a junk airdrop token calling itself USDC resolved to "USDC" here
// while this comment claimed the opposite (finding N43), and with
// the provider logo beside it the impersonation was complete — the
// exact trick the Swap screen's token identity resolution refuses.
// So a non-catalog mint resolves to no symbol at all, and every
// surface falls back to the neutral label built from the mint
// address itself. The batched symbol fetch that used to feed this
// function (finding N40) is gone with its last consumer: there is
// no provider-symbol pass anymore. Display only: which category a
// holding belongs to is read from the catalog entry itself, never
// from a symbol (finding N41).
export function resolveTokenSymbol(mint: string): string | undefined {
  return catalogByMint(mint)?.symbol.toUpperCase()
}
