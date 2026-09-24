import type { Metadata } from "next";

import { AppShell } from "./app-shell";

export const metadata: Metadata = { title: "App" };

/**
 * The protected surface. The middleware gate decides reachability; the shell
 * itself resolves the session client-side and renders the matching state.
 */
export default function AppPage() {
  return <AppShell />;
}
