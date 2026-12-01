import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: [
    "@firstchair/resorts",
    "@firstchair/adapters",
    "@firstchair/geo",
    "@firstchair/weather",
    "@firstchair/planner",
    "@firstchair/db",
  ],
};

export default nextConfig;
