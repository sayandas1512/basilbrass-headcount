import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Classic request-time rendering: every page here reads live run state from Postgres.
  cacheComponents: false,
  serverExternalPackages: ["@electric-sql/pglite", "exceljs", "pdf-lib"],
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
