import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Hostnames besides localhost the dev server may be opened by, comma-separated in ALLOWED_DEV_ORIGINS (e.g. this machine's name).
  allowedDevOrigins: process.env.ALLOWED_DEV_ORIGINS?.split(",").map((origin) => origin.trim()).filter(Boolean) ?? [],
  cacheComponents: true,
  // The Electron app (electron/) runs the standalone server in its main process; see ADR-0001.
  output: "standalone",
  // The Agent SDK is loaded from node_modules at run time. Playwright is the dev browser (src/platform/playwright.ts),
  // imported only when the Electron shell has not installed its own: never bundled.
  serverExternalPackages: ["@anthropic-ai/claude-agent-sdk", "playwright", "playwright-core"],
  outputFileTracingExcludes: {
    // Users run their own Claude Code (ADR-0002), and the packaged app prints with Electron's Chromium: leave out the
    // SDK's ~380 MB bundled binary and Playwright.
    "/**": ["./node_modules/@anthropic-ai/claude-agent-sdk-*/**", "./node_modules/playwright/**", "./node_modules/playwright-core/**"],
  },
  partialPrefetching: true,
  // The largest upload is Import my data's archive (the whole database, compressed); the setup import's CV file is at
  // most 10 MB (MAX_CV_FILE_BYTES).
  experimental: {
    serverActions: { bodySizeLimit: "200mb" },
    // Keep rendered pages cached in memory only. On disk they would go in .next/server/route-cache, which in the
    // Windows app is inside the install folder: its long paths stop the updater's installer from removing the old
    // version (electron/installer.nsh clears what older versions wrote).
    isrFlushToDisk: false,
  },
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
