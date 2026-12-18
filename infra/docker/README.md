# Imágenes Docker de agentes

Una imagen por harness, un contenedor por agente, un solo harness por instancia:

| Harness  | Imagen (GHCR)                          | Base upstream sugerida                                  | RAM guía |
|----------|----------------------------------------|---------------------------------------------------------|----------|
| PicoClaw | `ghcr.io/nelsoncabrera06/agent-picoclaw` | `sipeed/picoclaw` (Go, MIT)                              | ~15 MB   |
| ZeroClaw | `ghcr.io/nelsoncabrera06/agent-zeroclaw` | `zeroclaw-labs/zeroclaw` (Rust, MIT)                     | ~5 MB    |
| OpenClaw | `ghcr.io/nelsoncabrera06/agent-openclaw` | `openclaw/openclaw` (TypeScript, MIT)                    | ~1–2 GB  |
| Hermes   | `ghcr.io/nelsoncabrera06/agent-hermes`   | `NousResearch/hermes-agent` (Python, MIT/Apache-2.0)     | ~2–4 GB  |
| OpenCode | `ghcr.io/nelsoncabrera06/agent-opencode` | `sst/opencode` (worker de código aislado)                | 512 MB+  |

> Las URLs de upstream son puntos de partida; al construir las imágenes reales hay que fijar tags/commits exactos y verificar los nombres de binarios y el puerto `/health` (el template usa 18790 como ejemplo).

## Reglas de las imágenes (obligatorias)

1. **Runtime read-only**: el `docker-compose.yml` generado usa `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges` y `tmpfs` solo para `/tmp`.
2. **Único volumen escribible**: `/data` (memoria, sesiones, credenciales, `/data/skills` versionado en git).
3. **Sin auto-modificación**: el agente nunca escribe su propio código; `ALLOW_SELF_MODIFY=false`.
4. **Worker OpenCode separado**: vive en su propio contenedor con `working_dir: /workspaces`; el orquestador lo llama con timeout (`OPENCODE_TIMEOUT_SECONDS=900`) y recibe solo estado + resumen + diff.
5. **Versionado inmutable**: se publican tags exactos (`:1.4.2`) además de `:latest`. Un release nuevo pasa por smoke test (levanta el contenedor con config dummy, verifica `/health` y un ping al modelo) antes de promoverse. Rollback = cambiar `IMAGE_TAG` a la versión anterior y recrear.
6. **Secretos**: solo por variables de entorno (`.env` con permisos `0600`), nunca embebidos en la imagen.

El `docker-compose.yml`, `.env` y `cloud-init` reales de cada agente se generan en `src/lib/config-generator.ts` y se pueden descargar desde el detalle de cada agente en el panel.

## ZeroClaw (implementado)

- Dockerfile en `infra/docker/zeroclaw/` (binario musl oficial v0.9.1 + web dashboard del release, multi-arch amd64/arm64).
- Entrypoint traduce env de Agent Factory a `/data/.zeroclaw/config.toml`; gateway/dashboard en `:42617`, `/health` OK.
- Build local: `docker buildx build --platform linux/arm64 -t agent-zeroclaw:0.9.1 --load infra/docker/zeroclaw`
- Multi-arch: `docker buildx build --platform linux/amd64,linux/arm64 -t ghcr.io/<org>/agent-zeroclaw:0.9.1 --push infra/docker/zeroclaw`
- Webchat: publicar `127.0.0.1:<puerto>:42617`; login con pairing code (`zeroclaw gateway get-paircode`).

## OpenClaw (implementado)

- Dockerfile en `infra/docker/openclaw/` sobre la imagen oficial multi-arch `ghcr.io/openclaw/openclaw:2026.12.14`.
- `entrypoint.sh` traduce env de Agent Factory a `/data/.openclaw/openclaw.json` (provider custom `af` OpenAI-compatible o Anthropic, Telegram, gateway token en `:18789`, Control UI).
- Healthcheck del compose con `fetch` de Node (`/health`); volumen persistente `./data:/data`.
- El "pairing code" que muestra el panel para OpenClaw es el gateway token (credencial del Control UI).
- Build/push: workflow `build-images.yml` (matriz incluye `agent-openclaw:2026.12.14`).

## Hermes Agent (implementado en homelab)

- Dockerfile en `infra/docker/hermes/` sobre la imagen oficial `nousresearch/hermes-agent:v1.0.6` (Python 3.14, Node, Chromium/Playwright y s6 ya incluidos).
- `entrypoint.sh` traduce env de Agent Factory a `/opt/data/config.yaml` (model provider OpenCode Go/Zen, OpenRouter, DeepSeek, Gemini, Anthropic, OpenAI) y delega en `/opt/hermes/docker/entrypoint-dispatch.sh gateway run`.
- Compose especial: volumen `./data:/opt/data`, `HERMES_UID/GID=1000`, sin `read_only`/`cap_drop` (s6 necesita root para chown/supervisión), DNS explícito, healthcheck al proceso `hermes_cli.main`, 4 GB RAM.
- Sin webchat/Control UI: canal Telegram/CLI (el dashboard oficial :9119 queda para más adelante). Habilitado solo en Homelab (no entra en local-docker ni GCP e2-micro).
