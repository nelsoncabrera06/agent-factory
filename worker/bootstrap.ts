// Debe importarse ANTES que cualquier módulo que use Prisma/libsql.
// 1) Carga .env del directorio de trabajo (sin depender de --env-file).
// 2) En Termux/Android no existe el binario nativo de libsql: forzamos el cliente web (HTTP puro)
//    y convertimos libsql:// -> https:// para usar el pipeline HTTP sin WebSockets nativos.
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";

const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

if (process.env.TURSO_DATABASE_URL?.startsWith("libsql://")) {
  process.env.TURSO_DATABASE_URL = process.env.TURSO_DATABASE_URL.replace(/^libsql:\/\//, "https://");
}

const mod = Module as unknown as {
  _resolveFilename: (request: string, parent: unknown, isMain: boolean, options: unknown) => string;
};
const originalResolve = mod._resolveFilename;
mod._resolveFilename = function patchedResolve(request: string, parent: unknown, isMain: boolean, options: unknown) {
  if (request === "@libsql/client") {
    return originalResolve.call(this, "@libsql/client/web", parent, isMain, options);
  }
  return originalResolve.call(this, request, parent, isMain, options);
};
