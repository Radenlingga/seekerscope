import Ionicons from '@expo/vector-icons/Ionicons'
import { Card } from 'heroui-native/card'
import { Pressable, Text, View } from 'react-native'

import { useLanguage } from '@/features/shell/data-access/i18n'
import type { AppLanguage } from '@/features/shell/data-access/language-store'
import { useTheme } from '@/features/shell/data-access/use-theme'

const OPTIONS: { key: AppLanguage; label: string }[] = [
  { key: 'id', label: 'Bahasa Indonesia' },
  { key: 'en', label: 'English' },
  { key: 'vi', label: 'Tiếng Việt' },
  { key: 'zh-HK', label: '繁體中文 (Hong Kong)' },
  { key: 'zh-CN', label: '简体中文 (China)' },
  { key: 'hi', label: 'हिन्दी (India)' },
  { key: 'th', label: 'ภาษาไทย' },
  { key: 'ja', label: '日本語' },
]

// Language picker shown in Settings. The choice is stored on the device
// and applied across the app through the i18n dictionary.
export function ShellUiLanguageSwitcher() {
  const { tintColor } = useTheme()
  const { language, setLanguage, t } = useLanguage()

  return (
    <Card className="gap-2 p-5">
      <View className="flex-row items-center gap-2">
        <Ionicons color={tintColor} name="language-outline" size={22} />
        <Card.Title className="flex-1 text-xl font-bold">{t('settings.language')}</Card.Title>
      </View>
      <Card.Description className="leading-relaxed">{t('settings.languageDesc')}</Card.Description>
      <View className="gap-1">
        {OPTIONS.map((option) => {
          const active = option.key === language
          return (
            <Pressable
              accessibilityRole="button"
              className="flex-row items-center justify-between rounded-xl px-3 py-2.5"
              key={option.key}
              onPress={() => setLanguage(option.key)}
            >
              <Text
                className={
                  active ? 'text-base font-bold text-neutral-900 dark:text-white' : 'text-base text-neutral-500 dark:text-neutral-400'
                }
              >
                {option.label}
              </Text>
              {active ? <Ionicons color={tintColor} name="checkmark" size={20} /> : null}
            </Pressable>
          )
        })}
      </View>
    </Card>
  )
}
