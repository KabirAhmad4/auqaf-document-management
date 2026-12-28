import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@prisma/client", "bcryptjs", "exceljs", "pdf-lib"],
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
};

export default nextConfig;
