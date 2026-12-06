import { atom } from 'nanostores'
import { createMMKV } from 'react-native-mmkv'

// Eight app languages since v1.3.6, mirroring the approved web demo:
// Indonesian, English, Vietnamese, Traditional Chinese (Hong Kong),
// Simplified Chinese (China), Hindi (India), Thai and Japanese.
export type AppLanguage = 'en' | 'id' | 'vi' | 'zh-HK' | 'zh-CN' | 'hi' | 'th' | 'ja'

const APP_LANGUAGES: AppLanguage[] = ['en', 'id', 'vi', 'zh-HK', 'zh-CN', 'hi', 'th', 'ja']

const STORAGE_ID = 'seekerscope'
const STORAGE_KEY = 'seekerscope:language'

const storage = createMMKV({ id: STORAGE_ID })
const stored = storage.getString(STORAGE_KEY)
const initial: AppLanguage = APP_LANGUAGES.includes(stored as AppLanguage) ? (stored as AppLanguage) : 'en'

export const $language = atom<AppLanguage>(initial)

export function setLanguage(language: AppLanguage) {
  storage.set(STORAGE_KEY, language)
  $language.set(language)
}
