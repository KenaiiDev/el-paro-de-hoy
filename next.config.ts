import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Both options make `next dev` write AGENTS.md.
  agentRules: false,
  experimental: { agentUpgrade: false },
  reactCompiler: true,
};

export default nextConfig;
