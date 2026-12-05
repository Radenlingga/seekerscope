import { atom } from 'nanostores'
import { createMMKV } from 'react-native-mmkv'

export const DEFAULT_COINGECKO_BASE_URL = 'https://api.coingecko.com/api/v3'
const STORAGE_ID = 'seekerscope'
const STORAGE_KEY = 'seekerscope:coingecko-base-url'

const storage = createMMKV({ id: STORAGE_ID })

function normalizeBaseUrl(value: string) {
  return value.trim().replace(/\/+$/, '')
}

const stored = storage.getString(STORAGE_KEY)
const initial = stored && stored.length > 0 ? normalizeBaseUrl(stored) : DEFAULT_COINGECKO_BASE_URL

export const $coingeckoBaseUrl = atom<string>(initial)

export function setCoingeckoBaseUrl(value: string) {
  const normalized = normalizeBaseUrl(value)
  const next = normalized.length > 0 ? normalized : DEFAULT_COINGECKO_BASE_URL
  storage.set(STORAGE_KEY, next)
  $coingeckoBaseUrl.set(next)
}

export function resetCoingeckoBaseUrl() {
  storage.remove(STORAGE_KEY)
  $coingeckoBaseUrl.set(DEFAULT_COINGECKO_BASE_URL)
}
