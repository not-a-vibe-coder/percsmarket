import type { NextConfig } from "next";

const API_ORIGIN = (process.env.NEXT_PUBLIC_API_URL ?? "https://percsmarket.onrender.com").replace(/\/$/, "");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@percsmarket/sdk"],
  // Browsers call the API through our own domain: some mobile networks fail to
  // resolve onrender.com, which left requests hanging. Vercel forwards them.
  async rewrites() {
    return [{ source: "/backend/:path*", destination: `${API_ORIGIN}/:path*` }];
  },
};

export default nextConfig;
