# agent-picoclaw

Imagen real de PicoClaw para Agent Factory.

- Base: `docker.io/sipeed/picoclaw:v0.3.1` (multi-arch: `linux/amd64`, `linux/arm64`, `linux/riscv64`).
- `entrypoint.sh` traduce el contrato de env de Agent Factory (`MODEL_PROVIDER`, `MODEL_ID`, `OPENROUTER_API_KEY`, `TELEGRAM_BOT_TOKEN`, …) a `/data/config.json` de PicoClaw en cada arranque.
- `/data` es el único volumen escribible (`HOME`, `PICOCLAW_HOME`, config y workspace).
- Gateway/health en `:18790` (`GET /health`, `GET /ready`).

## Build multi-arquitectura (importante)

Mac M1 es `linux/arm64`; el VPS de Hetzner/Oracle es ARM (`arm64`), pero muchas VMs son `amd64`.
Construir SIEMPRE con buildx para ambos:

```bash
# Local (carga la imagen en Docker Desktop; requiere containerd image store para multi-arch)
docker buildx build --platform linux/arm64 -t agent-picoclaw:0.3.1 --load infra/docker/picoclaw

# Multi-arch a tar OCI (sin registry) o push a GHCR
docker buildx build --platform linux/amd64,linux/arm64 \
  -t agent-picoclaw:0.3.1 --output type=oci,dest=/tmp/agent-picoclaw-0.3.1.tar infra/docker/picoclaw

docker buildx build --platform linux/amd64,linux/arm64 \
  -t ghcr.io/<org>/agent-picoclaw:0.3.1 --push infra/docker/picoclaw
```

Verificar siempre: `docker buildx imagetools inspect <imagen>` debe listar `linux/amd64` y `linux/arm64`.

## Smoke test local

```bash
docker run --rm -e MODEL_PROVIDER=openrouter -e MODEL_ID=... -e OPENROUTER_API_KEY=... \
  agent-picoclaw:0.3.1 agent -m "2+2"
```
