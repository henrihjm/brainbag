/**
 * Wrap an async server read into a discriminated result so pages can catch
 * without returning JSX from a catch block (a React rendering anti-pattern)
 * and without definite-assignment gymnastics.
 */
export type Attempt<T> = { data: T; error: null } | { data: null; error: string };

export async function attempt<T>(fn: () => Promise<T>): Promise<Attempt<T>> {
  try {
    return { data: await fn(), error: null };
  } catch (e) {
    return { data: null, error: e instanceof Error ? e.message : String(e) };
  }
}
