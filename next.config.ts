import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Permite build/start de prueba en un directorio aparte sin pisar el .next del dev server
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // libsql hace require dinámico de archivos del paquete (README/LICENSE); webpack no debe bundlearlo
  serverExternalPackages: [
    "@prisma/adapter-libsql",
    "@libsql/client",
    "@libsql/hrana-client",
    "@libsql/isomorphic-fetch",
    "@libsql/isomorphic-ws",
    "libsql",
  ],
  // Prisma con engineType "client" (WASM): asegurar que Vercel incluya el .wasm en el bundle serverless
  outputFileTracingIncludes: {
    "/*": ["./node_modules/.prisma/client/**/*"],
  },
};

export default nextConfig;
