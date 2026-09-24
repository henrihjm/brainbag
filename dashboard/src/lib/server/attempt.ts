/**
 * Wrap an async server read into a discriminated result so pages can catch
 * without returning JSX from a catch block (a React rendering anti-pattern)
 * and without definite-assignment gymnastics. `errorStore` carries the thrown
 * value for callers that branch on StoreError codes.
 */
export type Attempt<T> =
  | { data: T; error: null; errorStore: null }
  | { data: null; error: string; errorStore: unknown };

export async function attempt<T>(fn: () => Promise<T>): Promise<Attempt<T>> {
  try {
    return { data: await fn(), error: null, errorStore: null };
  } catch (e) {
    return { data: null, error: e instanceof Error ? e.message : String(e), errorStore: e };
  }
}
