import { atom } from 'nanostores'
import { createMMKV } from 'react-native-mmkv'

// Eight app languages since v1.3.6, mirroring the approved web demo:
// Indonesian, English, Vietnamese, Traditional Chinese (Hong Kong),
// Simplified Chinese (China), Hindi (India), Thai and Japanese.
export type AppLanguage = 'en' | 'id' | 'vi' | 'zh-HK' | 'zh-CN' | 'hi' | 'th' | 'ja'

const APP_LANGUAGES: AppLanguage[] = ['en', 'id', 'vi', 'zh-HK', 'zh-CN', 'hi', 'th', 'ja']

// The one shared language list, with display labels: the Settings
// switcher and the Wallet header's language button both render from
// this, so the two pickers can never drift apart.
export const LANGUAGE_OPTIONS: { key: AppLanguage; label: string }[] = [
  { key: 'id', label: 'Bahasa Indonesia' },
  { key: 'en', label: 'English' },
  { key: 'vi', label: 'Tiếng Việt' },
  { key: 'zh-HK', label: '繁體中文 (Hong Kong)' },
  { key: 'zh-CN', label: '简体中文 (China)' },
  { key: 'hi', label: 'हिन्दी (India)' },
  { key: 'th', label: 'ภาษาไทย' },
  { key: 'ja', label: '日本語' },
]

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
