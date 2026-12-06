import { atom } from 'nanostores'

// Set by the launch intro when its animation finishes (or its safety
// fallback fires). The root layout holds the main tabs back until this
// is true, so the first thing after the animation is the connect gate,
// never a flash of the tab UI.
export const $introDone = atom(false)

export function markIntroDone() {
  $introDone.set(true)
}
