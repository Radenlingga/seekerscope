// Offline checks for the app icon round: one mark, three surfaces.
// Run with:
//   node scripts/check-app-icon.mts
// Exits non-zero on the first failed assertion.
//
// The user replaced the app mark: the old launcher icon was the
// Solana gradient chevron (purple-to-teal bars on black) and the
// in-app surfaces showed a Seeker "S". The approved mark is a
// black-to-teal gradient tile with three white chevrons, generated
// once as icon artwork and now pinned at every surface it appears
// on, so the surfaces cannot drift apart again unnoticed:
//   1. the launcher icon (app.json icon + adaptive icon parts) is
//      the new artwork at the sizes the asset set already used;
//   2. the launch intro draws its tile to the icon's own numbers
//      (gradient stops, chevron proportions and slant, fill);
//   3. the Wallet header tile and the connect gate hero show the
//      same icon asset — while the Seeker "S" survives exactly
//      where it denotes Seed Vault Wallet, not this app.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

function pngInfo(path: string) {
  const bytes = readFileSync(new URL(path, import.meta.url))
  assert.equal(bytes.subarray(1, 4).toString('ascii'), 'PNG', `${path} must be a PNG file`)
  return {
    colorType: bytes[25],
    height: bytes.readUInt32BE(20),
    width: bytes.readUInt32BE(16),
  }
}

const appJson = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')) as {
  expo: {
    icon?: string
    android?: {
      adaptiveIcon?: {
        backgroundColor?: string
        backgroundImage?: string
        foregroundImage?: string
        monochromeImage?: string
      }
    }
    plugins?: unknown[]
  }
}

check('app.json points the main and adaptive icons at the shared asset paths', () => {
  assert.equal(appJson.expo.icon, './assets/images/icon.png')
  const adaptive = appJson.expo.android?.adaptiveIcon
  assert.equal(adaptive?.foregroundImage, './assets/images/android-icon-foreground.png')
  assert.equal(adaptive?.backgroundImage, './assets/images/android-icon-background.png')
  assert.equal(adaptive?.monochromeImage, './assets/images/android-icon-monochrome.png')
  // The fallback behind the background image is the new gradient's
  // own top colour, not the previous mark's backdrop.
  assert.equal(adaptive?.backgroundColor, '#031115')
})

check('the splash plugin still reads splash-icon.png on the app backdrop colour', () => {
  const splash = (appJson.expo.plugins ?? []).find(
    (entry) => Array.isArray(entry) && entry[0] === 'expo-splash-screen',
  ) as [string, { android?: { image?: string }; backgroundColor?: string }] | undefined
  assert.ok(splash, 'the expo-splash-screen plugin entry must stay')
  assert.equal(splash[1].android?.image, './assets/images/splash-icon.png')
  assert.equal(splash[1].backgroundColor, '#030B0D')
})

check('the icon assets exist at the sizes and colour types the asset set already used', () => {
  assert.deepEqual(pngInfo('../assets/images/icon.png'), { colorType: 2, height: 1024, width: 1024 })
  assert.deepEqual(pngInfo('../assets/images/android-icon-foreground.png'), { colorType: 6, height: 512, width: 512 })
  assert.deepEqual(pngInfo('../assets/images/android-icon-background.png'), { colorType: 2, height: 512, width: 512 })
  assert.deepEqual(pngInfo('../assets/images/android-icon-monochrome.png'), { colorType: 6, height: 432, width: 432 })
  assert.deepEqual(pngInfo('../assets/images/splash-icon.png'), { colorType: 2, height: 400, width: 400 })
})

const introSource = readFileSync(new URL('../src/features/shell/ui/shell-ui-intro.tsx', import.meta.url), 'utf8')

check('the intro tile is drawn to the icon numbers: gradient stops, chevron shape, fill', () => {
  for (const stop of ['#031115', '#043A47', '#0B8092']) {
    assert.ok(introSource.includes(`stopColor="${stop}"`), `the intro gradient must carry the icon stop ${stop}`)
  }
  assert.ok(
    introSource.includes('points="74,0 560,0 486,92 0,92"'),
    'the intro chevrons must use the icon bar proportions and slant',
  )
  assert.ok(introSource.includes('viewBox="0 0 560 92"'), 'the intro chevron viewBox must match the icon bar')
  assert.ok(introSource.includes('fill="#F2FEFF"'), 'the intro chevrons must use the icon near-white fill')
  // The pre-alignment drawing (four-stop gradient, Solana-shaped
  // chevrons) must not come back.
  assert.ok(!introSource.includes('#05090A'), 'the old intro gradient stop must stay gone')
  assert.ok(!introSource.includes('22,0 96,0 74,20 0,20'), 'the old intro chevron shape must stay gone')
})

const connectedSource = readFileSync(
  new URL('../src/features/wallet/wallet-feature-connected.tsx', import.meta.url),
  'utf8',
)
const gateSource = readFileSync(
  new URL('../src/features/wallet/wallet-feature-connect-gate.tsx', import.meta.url),
  'utf8',
)

check('the Wallet header tile shows the app icon asset, not the Seeker S', () => {
  assert.ok(
    connectedSource.includes("import appIcon from '@/assets/images/icon.png'"),
    'the connected Wallet screen must import the app icon',
  )
  assert.ok(connectedSource.includes('<Image source={appIcon}'), 'the header tile must render the app icon')
  assert.ok(
    !connectedSource.includes('seeker-logo'),
    'the Wallet header must not reference the Seeker S asset any more',
  )
})

check('the connect gate hero shows the app icon while the Seed Vault row keeps the Seeker S', () => {
  assert.ok(
    gateSource.includes("import appIcon from '@/assets/images/icon.png'"),
    'the connect gate must import the app icon',
  )
  assert.ok(gateSource.includes('<Image source={appIcon}'), 'the gate hero must render the app icon')
  // The S in the supported list denotes Seed Vault Wallet itself;
  // replacing it would mislabel another wallet's row.
  assert.ok(
    gateSource.includes("import seekerLogo from '@/assets/images/seeker-logo.jpg'"),
    'the gate must keep the Seeker S asset for the Seed Vault row',
  )
  assert.ok(
    gateSource.includes("image: seekerLogo, name: 'Seed Vault Wallet'"),
    'the Seed Vault Wallet row must keep its own mark',
  )
})

console.log(`check-app-icon: ${passed} checks passed`)
