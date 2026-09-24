import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // server/ owns its lockfile; pin the workspace root so Next does not pick
  // up the repo-root kit's package-lock.json (it warns and mis-traces).
  outputFileTracingRoot: import.meta.dirname,
};

export default nextConfig;
