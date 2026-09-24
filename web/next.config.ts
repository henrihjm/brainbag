import type { NextConfig } from "next";

// Static export: the whole dashboard is emitted to out/ and embedded into the
// `brainbag serve` binary (rust-embed). No Node runtime at serve time, so no
// server actions, SSR, or API routes anywhere — everything goes through the
// Rust JSON API under /api.
const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
};

export default nextConfig;
