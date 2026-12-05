import { atom } from 'nanostores'
import { createMMKV } from 'react-native-mmkv'

export type AppLanguage = 'en' | 'id'

const STORAGE_ID = 'seekerscope'
const STORAGE_KEY = 'seekerscope:language'

const storage = createMMKV({ id: STORAGE_ID })
const stored = storage.getString(STORAGE_KEY)
const initial: AppLanguage = stored === 'id' ? 'id' : 'en'

export const $language = atom<AppLanguage>(initial)

export function setLanguage(language: AppLanguage) {
  storage.set(STORAGE_KEY, language)
  $language.set(language)
}
