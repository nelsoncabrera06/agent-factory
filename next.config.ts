import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Permite build/start de prueba en un directorio aparte sin pisar el .next del dev server
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
