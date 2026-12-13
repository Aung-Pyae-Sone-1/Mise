import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // "standalone": the build also makes a small, self-contained server (.next/standalone:
  // server.js and only the node_modules it uses). The Docker image runs that.
  output: "standalone",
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
