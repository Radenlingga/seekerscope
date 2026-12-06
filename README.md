# SeekerScope

SeekerScope is a native Android wallet companion for Solana Seeker. Connect a wallet with Mobile Wallet Adapter, see the full portfolio valued in USD with CoinGecko data, check any Solana token before you trade it, and follow the trending pools on Solana, all from one app built for the Seeker home screen.

Built for the Long Tail hackathon (CoinGecko API x Superteam), Seeker Mobile Apps track. The project was created from scratch during the hackathon build window (December 2026), starting from the official Solana Mobile Expo template (`expo-kit-wallet`).

## Install the app

Download the installable APK from the GitHub release of this repository and install it on a Seeker, any Android device, or an emulator. The wallet flow works with a real wallet app (Seed Vault Wallet, Phantom, Solflare, Backpack, Glow) or with the Solana Mobile Fake Wallet on an emulator. After a short opening animation showing the Seeker logo, the app opens on a connect screen that lists those wallets plus any other Mobile Wallet Adapter wallet; the main tabs unlock only after a wallet connects through Mobile Wallet Adapter. There is no seed phrase import and no wallet creation inside the app, and every signature is approved inside the wallet app itself.

APK: direct download from the v1.3.6 release of this repository: https://github.com/Radenlingga/seekerscope/releases/download/v1.3.6/seekerscope-release.apk (file `seekerscope-release.apk`, 150,260,586 bytes, SHA-256 c1b139736869bf276efc1941a06cb8614811db52f1a70bdaa2a980eeac4c4455).

Demo video (up to 3 minutes, wallet flow on an emulator with the Fake Wallet): linked in the Releases section and in the hackathon submission.

## What the app does

- Wallet tab: connect and disconnect through Mobile Wallet Adapter, account card with the wallet's primary `.skr` domain and a "Seeker verified" badge when the wallet holds a Seeker Genesis Token, SOL balance, and a full portfolio card that reads every SPL and Token-2022 account from the chain and values it in USD. The quick actions are real features: Send opens a full transfer screen (pick any token the wallet holds, or browse the shared catalog of 50 verified tokens with live prices; enter or paste a recipient, validate the address and the amount against the real on-chain balance, keep the network fee back on SOL sends, then sign and send a native SOL or SPL transfer through the wallet, creating the recipient's token account when needed) and Receive opens a screen with a scannable QR code of the connected address, the full address, and a copy button with visible feedback.
- Markets tab: an exchange-style menu with four tabs. Asset shows the connected wallet's own holdings combined into one total across crypto, tokenized stocks and commodities, with the holdings listed under it; tapping a holding opens the Swap tab with that asset preselected as the token you pay (the sell side), with USDC as the default token you receive, or SOL when the asset itself is USDC. Crypto holds the token check (paste any Solana token address and get its CoinGecko market data plus a plain-language liquidity verdict before trading), a catalog table of 30 major Solana tokens verified against CoinGecko (mint, symbol and price), and a live list of the trending pools on Solana with price, 24h change, liquidity and volume; tapping a catalog token or a pool opens the Swap tab with that token preselected, so a trending token is one tap away from a trade. Saham lists up to 100 tokenized stocks and ETFs priced live by CoinGecko, and Komoditas lists six tokenized commodities (gold and silver). Every row in the Saham and Komoditas lists answers a tap too: a row whose token is in the shared catalog opens Swap with that token preselected, and any other row opens the token check for that coin. Every list can be re-sorted with the Populer, Gainer, Loser, Baru and Volume filters, shows token logos, renders the 24h change as a green or red pill, and carries a small 7-day sparkline chart in its own column on every row, drawn from the same single CoinGecko markets request. The app also opens with a short launch animation showing only the Seeker logo.
- Swap tab: swap SOL, USDC, USDT, JUP, BONK and WIF at the best route across Solana DEXes, with live quotes, price impact, minimum received and a slippage selector. Both token chips can be tapped to open a picker with the full shared catalog, so either side of the pair can be changed to any catalog token; picking the token that is already on the other side flips the pair, and the quote recalculates for the new pair. Any other token can be traded by pasting its mint address; its decimals are read from the mint account over RPC. A large 7-day price chart for the token you receive sits under the swap card. The swap transaction is signed and sent by the connected wallet through Mobile Wallet Adapter; SeekerScope never takes custody of funds. Mainnet only.
- Tools tab: sign in with Solana (SIWS), sign a message, sign a transaction, and sign and send a memo transaction with a fee check first.
- Activity tab: recent transaction signatures for the connected account.
- Settings: cluster switcher (mainnet by default, devnet supported), theme switcher, a language setting with eight languages (Bahasa Indonesia, English, Vietnamese, Traditional Chinese for Hong Kong, Simplified Chinese for China, Hindi, Thai and Japanese, applied across the whole app), and the CoinGecko data source setting described below.
- Interface: the app follows the approved demo layout exactly: demo-style Wallet screen (big total, connected wallet card, quick actions), exchange-style Markets menu, and a clean Swap screen, in a dark Solana theme with an animated opening screen that shows only the Seeker logo. The header of the Wallet tab carries the Seeker logo as a still image on the right. Before a wallet is connected the app shows the connect screen described above instead of the tabs; disconnecting returns to that screen.

## How CoinGecko API is used

CoinGecko is the market data core of the app. Every price shown carries a "Prices by CoinGecko" / "Market data by CoinGecko" attribution in the UI.

- `GET /simple/price` values the SOL balance and drives the 24h change figure.
- `GET /coins/markets` with the full catalog id list values the shared token catalog (see below) in a single request: price, 24h change, 24h volume, market cap, the official logo and the 7-day sparkline (`sparkline_in_7d`) for every catalog token at once. The sparklines draw the mini chart on every Markets row and the large 7-day charts on the Swap screen and in the token check.
- `GET /simple/token_price/solana` now values only wallet holdings that are NOT in the catalog, one mint per request as the keyless public API requires, so unknown or devnet mints show as unpriced instead of failing the whole portfolio.
- `GET /onchain/networks/solana/trending_pools` fills the trending pools list on the Markets tab. Keyless, the app falls back to the public GeckoTerminal API (CoinGecko's DEX data service) for the same payload, and logos for non-catalog tokens come from `GET /onchain/networks/solana/tokens/multi/{addresses}` with the same GeckoTerminal fallback.
- `GET /onchain/networks/solana/tokens/{address}` powers the token check (price, FDV, market cap, total pool reserves) when the app is configured with the Analyst proxy. Without a key that endpoint is not served, so the token check falls back to `GET /coins/solana/contract/{address}` and bases its liquidity verdict on market cap and 24h volume, saying so in the verdict text. A Markets row without a known Solana mint opens the same check through `GET /coins/{id}`.
- `GET /coins/markets?category=tokenized-stock` (100 per page) fills the Saham tab with tokenized stocks and ETFs, and `GET /coins/markets` with a fixed id list of six (PAX Gold, Tether Gold, Kinesis Silver, Kinesis Gold, VNX Gold, Comtech Gold) fills the Komoditas tab with tokenized commodities.
- The Crypto catalog table and the Send screen's token picker share one verified catalog (50 tokens: 30 Solana crypto tokens, 18 xStocks, 2 Solana-mint commodities). Every mint in it was verified on the token's own CoinGecko page (`platforms.solana` plus live price); prices and logos for the whole catalog come from the single `/coins/markets` request above, never from dozens of per-token calls. The catalog is audited against that same request: a token whose price, 24h change or 24h volume comes back empty is removed, which is why the abrdn platinum and palladium xStocks (PPLTX and PALLX, whose 24h change and volume CoinGecko does not serve) are no longer in the catalog.
- Every network request in the app (CoinGecko, GeckoTerminal, Jupiter) carries a 10-second timeout, and data queries retry at most twice with a pause, so a slow connection can never pile up hanging requests and freeze the interface.

The API key never ships in the app. The app stores only a base URL (Settings > CoinGecko), and the URL is validated before it is saved: the official CoinGecko hosts are always allowed, any other host must use HTTPS except local or private-network addresses, and an invalid URL is rejected without replacing the previous source. The default is the public CoinGecko API, which needs no key and is rate limited. For Analyst plan rates, run the included proxy on a machine you control; it injects the key server-side:

```bash
cp .env.example .env   # fill in COINGECKO_API_KEY
node proxy/server.mjs  # listens on PORT, default 8787
```

Then point the app at the proxy in Settings > CoinGecko. One platform rule shapes how: the app's Android network security config permits cleartext (plain http) only to `localhost` / `127.0.0.1`, because Android cannot express private IP ranges in that config. So over plain http the proxy must be reachable at localhost — the proxy on the same device, or a machine forwarded to the phone (`adb reverse tcp:8787 tcp:8787`), with base URL `http://localhost:8787`. A proxy on another machine on your LAN must be reached over HTTPS instead (put it behind a TLS tunnel or reverse proxy) and entered as an `https://` base URL; the app-layer cleartext guard independently refuses plain http to any non-private host on every request path. If the proxy runs with `PROXY_ACCESS_TOKEN` set, enter the same token in the proxy token field on that settings screen; the proxy also rate limits per IP and caches identical GET responses for 30 seconds.

## How Solana Mobile is used

- Scaffolded with the official Solana Mobile template flow (`npx solana-mobile@latest create`, template `expo-kit-wallet`), a native Expo / React Native Android app. It is not a wrapped web app.
- Mobile Wallet Adapter (through `@wallet-ui/react-native-kit`) handles connect, disconnect, sign-in, message signing, transaction signing and sign-and-send. Judges can install the APK and run the full connect and sign flow with the Fake Wallet.
- Seeker-specific features: the account card resolves the wallet's primary `.skr` domain with `@solana-mobile/skr-domain` and shows a "Seeker verified" badge when the wallet holds a Seeker Genesis Token, checked with `@solana-mobile/skr-genesis-token`.
- Solana Kit (`@solana/kit`) reads balances, token accounts and activity directly from the selected cluster RPC. Devnet and mainnet both work.

## Screenshots

Screenshots are in the `docs/screenshots/` folder of this repository and attached to the GitHub release:

1. Wallet tab with the portfolio card valued by CoinGecko.
2. Markets tab with the token check result and liquidity verdict.
3. Trending pools on Solana.
4. Tools tab with the sign message flow.

## Setup for development

Prerequisites: Node 20+, JDK 17, Android SDK platform 35 and build-tools 35.

```bash
npm install
cp .env.example .env        # only needed for the optional proxy
npx expo prebuild -p android
cd android && ./gradlew assembleRelease
# APK lands in android/app/build/outputs/apk/release/app-release.apk
```

Run on a device or emulator during development:

```bash
npm run dev                 # Expo dev client
npm run android             # build and launch on a connected device or emulator
```

## Project layout

- `src/features/catalog/` the shared verified token catalog (50 tokens with CoinGecko ids) used by Markets, Send and Swap.
- `src/features/wallet/` wallet connection, balance, portfolio and activity.
- `src/features/markets/` CoinGecko client, data hooks, token check and trending pools.
- `src/features/swap/` Jupiter quote client, amount helpers and the swap screen.
- `src/features/tools/` sign-in, sign message, sign transaction, sign and send.
- `src/features/cluster/` cluster store and RPC client.
- `src/features/settings/` cluster and CoinGecko source settings.
- `scripts/` offline logic checks (`check-amount-parser.mts`, `check-send-logic.mts`, `check-catalog-logic.mts`, `check-token-identity.mts`, `check-wallet-feedback.mts`, `check-cleartext-guard.mts`, `check-release-signing-guard.mts`, `check-cluster-url.mts`) runnable with plain Node — run `npm ci` once first on a fresh clone, the checks import the project's dependencies.
- `proxy/server.mjs` the key-holding CoinGecko proxy (plain Node, no dependencies).

## License

MIT. SeekerScope is an independent project and is not affiliated with Solana Mobile, CoinGecko or Superteam. The starting template is credited to Solana Mobile.
