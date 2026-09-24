/** Message of an unknown rejection — adapters throw Error/VaultError, the core can throw strings. */
export function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
