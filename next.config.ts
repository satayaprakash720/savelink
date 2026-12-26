import type { NextConfig } from "next";

// `npm run deploy:alwaysdata:bundle` sets SAVELINK_STANDALONE=1 so the build
// emits a self-contained server in .next/standalone for low-memory hosts such
// as AlwaysData Free, where `next build` on the server would be too heavy.
const standalone = process.env.SAVELINK_STANDALONE === "1";

const nextConfig: NextConfig = {
  ...(standalone
    ? {
        output: "standalone" as const,
        outputFileTracingExcludes: {
          "*": ["./data/**/*.db*", "./data/**/*.log", "./data/**/*.txt"],
        },
      }
    : {}),
  serverExternalPackages: ["better-sqlite3"],
  poweredByHeader: false,
  devIndicators: false,
};

export default nextConfig;
