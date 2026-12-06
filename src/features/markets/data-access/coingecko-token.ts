// In-memory holder for the optional CoinGecko proxy access token.
//
// The token's durable home is MMKV via coingecko-store, which mirrors
// every change into this module. The CoinGecko client reads the token
// from here instead of importing the store, so the client stays free of
// the native MMKV dependency (which also keeps the offline logic check
// scripts able to import the client in plain Node).
let activeProxyToken = ''

export function setActiveCoingeckoProxyToken(token: string) {
  activeProxyToken = token
}

export function getActiveCoingeckoProxyToken(): string {
  return activeProxyToken
}
