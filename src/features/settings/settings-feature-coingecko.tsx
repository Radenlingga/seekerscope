import Ionicons from '@expo/vector-icons/Ionicons'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useEffect, useRef, useState } from 'react'
import { Text, TextInput, View } from 'react-native'

import {
  $coingeckoProxyToken,
  DEFAULT_COINGECKO_BASE_URL,
  resetCoingeckoBaseUrl,
  setCoingeckoBaseUrl,
  setCoingeckoProxyToken,
} from '@/features/markets/data-access/coingecko-store'
import { useCoingeckoBaseUrl } from '@/features/markets/data-access/use-coingecko'
import { useLanguage } from '@/features/shell/data-access/i18n'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { useStore } from '@nanostores/react'

export function SettingsFeatureCoingecko() {
  const { tintColor } = useTheme()
  const { t } = useLanguage()
  const baseUrl = useCoingeckoBaseUrl()
  const proxyToken = useStore($coingeckoProxyToken)
  const [draft, setDraft] = useState(baseUrl)
  const [tokenDraft, setTokenDraft] = useState(proxyToken)
  const [saved, setSaved] = useState(false)
  const [rejected, setRejected] = useState(false)
  const [tokenSaveFailed, setTokenSaveFailed] = useState(false)

  // The proxy token is loaded from secure storage in the background
  // (finding N12), so the stored value can land after this screen
  // mounts. Follow it until the user types in the field themselves.
  const tokenEditedRef = useRef(false)
  useEffect(() => {
    if (!tokenEditedRef.current) {
      setTokenDraft(proxyToken)
    }
  }, [proxyToken])

  async function handleSave() {
    const accepted = setCoingeckoBaseUrl(draft)
    if (!accepted) {
      // Invalid base URL: the previous source stays in place and the
      // typed value is not stored (v1.3.7, finding B3).
      setRejected(true)
      setSaved(false)
      return
    }
    // The token write to secure storage is awaited (v1.3.7, finding
    // N14): "Saved" is only shown when the token actually persisted.
    // On failure the token still applies for this session, but the
    // screen says plainly that nothing was stored.
    const persisted = await setCoingeckoProxyToken(tokenDraft)
    setRejected(false)
    setTokenSaveFailed(!persisted)
    setSaved(persisted)
  }

  async function handleReset() {
    const persisted = await resetCoingeckoBaseUrl()
    setDraft(DEFAULT_COINGECKO_BASE_URL)
    tokenEditedRef.current = true
    setTokenDraft('')
    setRejected(false)
    setTokenSaveFailed(!persisted)
    setSaved(persisted)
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
          and enter its base URL here; the key stays on that machine. Custom URLs must use HTTPS, except local or
          private-network addresses.
        </Card.Description>
        <Text className="text-sm text-neutral-500 dark:text-neutral-400">Current: {baseUrl}</Text>
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          className="rounded-xl border border-neutral-300 px-3 py-3 text-base text-neutral-900 dark:border-neutral-700 dark:text-white"
          onChangeText={(value) => {
            setDraft(value)
            setSaved(false)
            setRejected(false)
            setTokenSaveFailed(false)
          }}
          placeholder={DEFAULT_COINGECKO_BASE_URL}
          placeholderTextColor="#9CA3AF"
          value={draft}
        />
        <Text className="text-sm text-neutral-500 dark:text-neutral-400">
          Proxy access token (only when your proxy sets PROXY_ACCESS_TOKEN)
        </Text>
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          className="rounded-xl border border-neutral-300 px-3 py-3 text-base text-neutral-900 dark:border-neutral-700 dark:text-white"
          onChangeText={(value) => {
            tokenEditedRef.current = true
            setTokenDraft(value)
            setSaved(false)
            setTokenSaveFailed(false)
          }}
          placeholder="Optional"
          placeholderTextColor="#9CA3AF"
          secureTextEntry
          value={tokenDraft}
        />
        <View className="flex-row gap-3">
          <Button className="flex-1" onPress={handleSave} variant="primary">
            <Button.Label>Save</Button.Label>
          </Button>
          <Button className="flex-1" onPress={handleReset} variant="outline">
            <Button.Label>Use public API</Button.Label>
          </Button>
        </View>
        {rejected ? (
          <Text className="text-sm font-semibold text-[#FF7A7A]">
            That URL was not accepted, so your previous data source is still in use. Custom proxy URLs must use HTTPS,
            except local or private-network addresses.
          </Text>
        ) : null}
        {tokenSaveFailed ? (
          <Text className="text-sm font-semibold text-[#FF7A7A]">{t('settings.proxyTokenSaveFailed')}</Text>
        ) : null}
        {saved ? (
          <Text className="text-sm text-neutral-500 dark:text-neutral-400">
            Saved. Prices will reload from the new source.
          </Text>
        ) : null}
      </Card>
    </ShellUiPage>
  )
}
