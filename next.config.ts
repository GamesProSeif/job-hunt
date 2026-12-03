import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Hostnames besides localhost the dev server may be opened by, comma-separated in ALLOWED_DEV_ORIGINS (e.g. this machine's name).
  allowedDevOrigins: process.env.ALLOWED_DEV_ORIGINS?.split(",").map((origin) => origin.trim()).filter(Boolean) ?? [],
  cacheComponents: true,
  // The leads agent spawns the SDK's bundled Claude Code binary, found relative to the package: keep it unbundled.
  serverExternalPackages: ["@anthropic-ai/claude-agent-sdk"],
  partialPrefetching: true,
  // The setup import takes a CV file of up to 10 MB (MAX_CV_FILE_BYTES), plus the form around it.
  experimental: { serverActions: { bodySizeLimit: "11mb" } },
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
