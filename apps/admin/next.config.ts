import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Enables Next's forbidden()/unauthorized() interrupts, which the RBAC
  // gate (lib/require-role.ts) uses to render the 403 page with a real
  // 403 status.
  experimental: {
    authInterrupts: true,
  },
};

export default nextConfig;
