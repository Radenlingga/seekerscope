// Side-effect module (v1.3.7, finding N20): importing this module
// installs the cleartext guard, and nothing else. The root layout
// imports it FIRST — before every other import — because import
// evaluation order is the only ordering guarantee available: some
// library modules snapshot the globals at evaluation time (the Solana
// RPC subscriptions websocket transport copies `globalThis.WebSocket`
// into a module-level binding when its module is first evaluated), so
// a guard installed from a statement that runs after the imports have
// been evaluated can never reach those copies. With the install in the
// first-evaluated module, the wrapped fetch and WebSocket are already
// in place before any other module in the graph evaluates.
//
// The install alone is not the whole N20 fix: createSolanaClient also
// validates the subscription URL against the same policy before the
// client is built, so a cleartext ws:// URL to a public host is
// refused at the point of use even for a transport that captured the
// raw constructor earlier.
import { installCleartextGuard } from './cleartext-guard'

installCleartextGuard()
