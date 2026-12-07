// Raw error text for LOGS ONLY (finding N55). Every user-visible
// surface — banner, toast, inline note — speaks through
// classifyWalletTxError / friendlyWalletErrorKey instead; the raw
// SDK text (error codes, decode instructions, mint addresses) must
// never be rendered. This helper stays so a log line can still carry
// the full detail a developer needs.
export function formatError(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }
  if (error && typeof error === 'object' && 'message' in error) {
    return String(error.message)
  }
  if (typeof error === 'string' && error.trim().length > 0) {
    return error
  }
  return 'Unknown error occurred'
}
