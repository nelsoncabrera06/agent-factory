# Imágenes Docker de agentes

Una imagen por harness, un contenedor por agente, un solo harness por instancia:

| Harness  | Imagen (GHCR)                          | Base upstream sugerida                                  | RAM guía |
|----------|----------------------------------------|---------------------------------------------------------|----------|
| PicoClaw | `ghcr.io/agent-factory/agent-picoclaw` | `sipeed/picoclaw` (Go, MIT)                              | ~15 MB   |
| ZeroClaw | `ghcr.io/agent-factory/agent-zeroclaw` | `zeroclaw-labs/zeroclaw` (Rust, MIT)                     | ~5 MB    |
| OpenClaw | `ghcr.io/agent-factory/agent-openclaw` | `openclaw/openclaw` (TypeScript, MIT)                    | ~1–2 GB  |
| Hermes   | `ghcr.io/agent-factory/agent-hermes`   | `NousResearch/hermes-agent` (Python, MIT/Apache-2.0)     | ~2–4 GB  |
| OpenCode | `ghcr.io/agent-factory/agent-opencode` | `sst/opencode` (worker de código aislado)                | 512 MB+  |

> Las URLs de upstream son puntos de partida; al construir las imágenes reales hay que fijar tags/commits exactos y verificar los nombres de binarios y el puerto `/health` (el template usa 18790 como ejemplo).

## Reglas de las imágenes (obligatorias)

1. **Runtime read-only**: el `docker-compose.yml` generado usa `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges` y `tmpfs` solo para `/tmp`.
2. **Único volumen escribible**: `/data` (memoria, sesiones, credenciales, `/data/skills` versionado en git).
3. **Sin auto-modificación**: el agente nunca escribe su propio código; `ALLOW_SELF_MODIFY=false`.
4. **Worker OpenCode separado**: vive en su propio contenedor con `working_dir: /workspaces`; el orquestador lo llama con timeout (`OPENCODE_TIMEOUT_SECONDS=900`) y recibe solo estado + resumen + diff.
5. **Versionado inmutable**: se publican tags exactos (`:1.4.2`) además de `:latest`. Un release nuevo pasa por smoke test (levanta el contenedor con config dummy, verifica `/health` y un ping al modelo) antes de promoverse. Rollback = cambiar `IMAGE_TAG` a la versión anterior y recrear.
6. **Secretos**: solo por variables de entorno (`.env` con permisos `0600`), nunca embebidos en la imagen.

El `docker-compose.yml`, `.env` y `cloud-init` reales de cada agente se generan en `src/lib/config-generator.ts` y se pueden descargar desde el detalle de cada agente en el panel.
