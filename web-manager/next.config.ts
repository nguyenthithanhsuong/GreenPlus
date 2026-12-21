import { resolve } from "node:path";
import { readRootEnv } from "../scripts/lib/root-env.mjs";
import type { NextConfig } from "next";

// One application dotenv at repository root. OS/CI/Vercel env wins.
// Reject workspace/local overrides before Next can use a conflicting config.
Object.assign(process.env, readRootEnv(resolve(process.cwd(), "..")));
if (process.env.NODE_ENV === "development" && !process.env.GREENPLUS_ACCOUNT_ORIGIN) process.env.GREENPLUS_ACCOUNT_ORIGIN = "http://localhost:3001";

const nextConfig: NextConfig = {
  output: "standalone",
  env: { NEXT_PUBLIC_STAFF_SURFACE: "manager" },
  outputFileTracingRoot: resolve(process.cwd(), ".."),
  reactCompiler: process.env.NODE_ENV !== "development",
  experimental: {
    turbopackFileSystemCacheForDev: true,
    turbopackFileSystemCacheForBuild: true,
  },
  transpilePackages: ["@greenplus/supabase-shared"],
};

const sentryDebug = process.env.SENTRY_DEBUG === "true";

export default async function config(): Promise<NextConfig> {
  if (process.env.NODE_ENV === "development") {
    return nextConfig;
  }

  const { withSentryConfig } = await import("@sentry/nextjs/config");

  return withSentryConfig(nextConfig, {
    silent: !sentryDebug,
    debug: sentryDebug,
    org: process.env.SENTRY_ORG,
    project: process.env.SENTRY_PROJECT_MANAGER || process.env.SENTRY_PROJECT_ADMIN,
    authToken: process.env.SENTRY_AUTH_TOKEN,
    release: process.env.GITHUB_SHA
      ? { name: process.env.GITHUB_SHA }
      : undefined,
  });
}
