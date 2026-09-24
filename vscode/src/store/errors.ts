/** Shared tiny helpers for the store modules. */

/** Normalizes an unknown thrown value to a readable message. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
