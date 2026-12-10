import type { NextConfig } from "next";

// The browser only ever talks to this origin. /api/* is proxied to the Express backend, so the
// session cookie is first-party and there is no CORS surface.
const API_URL = process.env.API_URL ?? "http://localhost:4300";

const config: NextConfig = {
  // Ingesting a long PDF can take longer than the default 30s proxy timeout.
  experimental: { proxyTimeout: 180_000 },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
};

export default config;
