import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Dev-only: allow remote-preview origins (e.g. *.e2b.app) to load client
  // chunks from `next dev` so the dashboard can be dogfooded through a proxy.
  // Production builds ignore this setting.
  allowedDevOrigins: ["*.e2b.app"],
};

export default nextConfig;
