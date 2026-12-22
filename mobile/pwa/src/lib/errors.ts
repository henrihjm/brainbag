import { VaultError } from '../vault/types'

/** One human sentence for any rejection, without leaking internals. */
export function errorMessage(cause: unknown): string {
  if (cause instanceof VaultError) {
    return cause.message
  }
  return cause instanceof Error ? cause.message : 'Something went wrong.'
}
