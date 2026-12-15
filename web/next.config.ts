import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // "standalone": the build also makes a small, self-contained server (.next/standalone:
  // server.js and only the node_modules it uses). The Docker image runs that.
  output: "standalone",
  // Clickjacking protection on every page and route (docs/security.md): another
  // website may never show Mise inside a frame, where a hidden Mise button could
  // sit under a button of theirs. frame-ancestors is the current rule; X-Frame-Options
  // is the older one, for older browsers. Normal links and link previews still work.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
