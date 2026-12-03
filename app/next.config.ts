import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@percsmarket/sdk"],
};

export default nextConfig;
