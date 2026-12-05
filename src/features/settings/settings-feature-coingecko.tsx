import Ionicons from '@expo/vector-icons/Ionicons'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useState } from 'react'
import { Text, TextInput, View } from 'react-native'

import {
  DEFAULT_COINGECKO_BASE_URL,
  resetCoingeckoBaseUrl,
  setCoingeckoBaseUrl,
} from '@/features/markets/data-access/coingecko-store'
import { useCoingeckoBaseUrl } from '@/features/markets/data-access/use-coingecko'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

export function SettingsFeatureCoingecko() {
  const { tintColor } = useTheme()
  const baseUrl = useCoingeckoBaseUrl()
  const [draft, setDraft] = useState(baseUrl)
  const [saved, setSaved] = useState(false)

  function handleSave() {
    setCoingeckoBaseUrl(draft)
    setSaved(true)
  }

  function handleReset() {
    resetCoingeckoBaseUrl()
    setDraft(DEFAULT_COINGECKO_BASE_URL)
    setSaved(true)
  }

  return (
    <ShellUiPage>
      <Card className="gap-2 p-5">
        <View className="flex-row items-center gap-2">
          <Ionicons color={tintColor} name="analytics-outline" size={22} />
          <Card.Title className="flex-1 text-xl font-bold">CoinGecko data source</Card.Title>
        </View>
        <Card.Description className="leading-relaxed">
          The app never carries a CoinGecko API key. By default it reads the public CoinGecko API, which needs no key
          but is rate limited. To use an Analyst plan, run the small proxy from this project on a machine you control
          and enter its base URL here; the key stays on that machine.
        </Card.Description>
        <Text className="text-sm text-neutral-500 dark:text-neutral-400">Current: {baseUrl}</Text>
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          className="rounded-xl border border-neutral-300 px-3 py-3 text-base text-neutral-900 dark:border-neutral-700 dark:text-white"
          onChangeText={(value) => {
            setDraft(value)
            setSaved(false)
          }}
          placeholder={DEFAULT_COINGECKO_BASE_URL}
          placeholderTextColor="#9CA3AF"
          value={draft}
        />
        <View className="flex-row gap-3">
          <Button className="flex-1" onPress={handleSave} variant="primary">
            <Button.Label>Save</Button.Label>
          </Button>
          <Button className="flex-1" onPress={handleReset} variant="outline">
            <Button.Label>Use public API</Button.Label>
          </Button>
        </View>
        {saved ? (
          <Text className="text-sm text-neutral-500 dark:text-neutral-400">Saved. Prices will reload from the new source.</Text>
        ) : null}
      </Card>
    </ShellUiPage>
  )
}
