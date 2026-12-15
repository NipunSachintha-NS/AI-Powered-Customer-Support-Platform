import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Set by the Dockerfile: a self-contained server. `next start` doesn't use it
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  cacheComponents: true,
  poweredByHeader: false,
  // Keep the dev-tools button away from the sidebar's user menu
  devIndicators: { position: "bottom-right" },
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
