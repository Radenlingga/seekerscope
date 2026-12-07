// Durable storage for the optional CoinGecko proxy access token
// (finding N12).
//
// The token is a credential — whoever holds it can spend the proxy
// owner's CoinGecko quota — but it used to sit as plaintext in the
// app's MMKV file. It now lives in the platform's secure storage
// (expo-secure-store: Android Keystore-backed encrypted preferences,
// iOS Keychain). The other half of the original exposure, the token
// riding along in Android Auto Backup, was already closed by
// allowBackup=false; this closes the plaintext-at-rest half.
//
// The storage logic here is written against two minimal adapter
// interfaces so the offline suite can drive it with fakes; the app
// wires the real SecureStore and MMKV adapters in coingecko-store.
// Nothing in this module encrypts anything itself, and no key is
// stored next to the data it protects — the platform keystore owns
// the keys.

// SecureStore keys accept alphanumerics plus ".", "-" and "_".
export const PROXY_TOKEN_SECURE_KEY = 'seekerscope.coingecko-proxy-token'

export interface SecureTokenStorage {
  delete(key: string): Promise<void>
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
}

export interface LegacyTokenStorage {
  get(): string | undefined
  remove(): void
}

// Loads the token at startup, migrating a legacy plaintext value on
// first run:
// - A secure value wins. Any legacy plaintext copy still lying
//   around is deleted, so the plaintext era ends even if an earlier
//   migration was interrupted.
// - With only a legacy value, it is copied into secure storage and
//   the plaintext copy is deleted — but only after the secure write
//   succeeded. If the write fails the value is still returned for
//   this session and the legacy copy is KEPT, so the next launch
//   retries the migration instead of losing the token.
export async function loadProxyToken(secure: SecureTokenStorage, legacy: LegacyTokenStorage): Promise<string> {
  const secureValue = await secure.get(PROXY_TOKEN_SECURE_KEY)
  const legacyValue = legacy.get()
  if (secureValue) {
    if (legacyValue) {
      legacy.remove()
    }
    return secureValue
  }
  if (!legacyValue) {
    return ''
  }
  try {
    await secure.set(PROXY_TOKEN_SECURE_KEY, legacyValue)
    legacy.remove()
  } catch {
    // Migration failed; the session still gets the value and the
    // legacy copy stays for a retry on the next launch.
  }
  return legacyValue
}

// Persists a token the user just entered: into secure storage, and
// any legacy plaintext copy is removed. An empty value clears both.
// A failed secure write is NOT silently replaced by a plaintext
// write — that would defeat the point of the move; the in-memory
// value still applies for the session and the next save or launch
// retries.
export async function saveProxyToken(
  secure: SecureTokenStorage,
  legacy: LegacyTokenStorage,
  value: string,
): Promise<void> {
  const trimmed = value.trim()
  if (trimmed === '') {
    await clearProxyToken(secure, legacy)
    return
  }
  await secure.set(PROXY_TOKEN_SECURE_KEY, trimmed)
  legacy.remove()
}

export async function clearProxyToken(secure: SecureTokenStorage, legacy: LegacyTokenStorage): Promise<void> {
  legacy.remove()
  await secure.delete(PROXY_TOKEN_SECURE_KEY)
}

// Result-reporting wrappers for the Settings save path (finding
// N14). saveProxyToken and clearProxyToken reject on a failed secure
// write, but the store used to fire-and-forget them, so Settings
// showed "Saved" even when nothing had persisted. These wrappers
// turn the outcome into a boolean the UI can wait for and report
// honestly: true only when the value (or the clear) actually
// reached secure storage. A false result never means a plaintext
// fallback happened — the session value simply will not survive a
// restart.
//
// The wrappers run one at a time, in the order they were issued
// (finding N66): Save and Reset are independent taps over the same
// key, and the secure store gives no ordering between two writes
// in flight together — a slow set landing after a fast delete
// resurrected a token the user had just reset, and the next launch
// loaded it back as if the reset never happened. Chaining each
// persist behind the previous one makes the durable result match
// the order the user acted in: the last action wins. The chain
// tail is kept rejection-proof, so one failed write can never
// wedge every later persist behind it.
let persistChain: Promise<void> = Promise.resolve()

function enqueuePersist(operation: () => Promise<boolean>): Promise<boolean> {
  const result = persistChain.then(operation)
  persistChain = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

export async function persistProxyToken(
  secure: SecureTokenStorage,
  legacy: LegacyTokenStorage,
  value: string,
): Promise<boolean> {
  return enqueuePersist(async () => {
    try {
      await saveProxyToken(secure, legacy, value)
      return true
    } catch {
      return false
    }
  })
}

export async function persistProxyTokenClear(secure: SecureTokenStorage, legacy: LegacyTokenStorage): Promise<boolean> {
  return enqueuePersist(async () => {
    try {
      await clearProxyToken(secure, legacy)
      return true
    } catch {
      return false
    }
  })
}
