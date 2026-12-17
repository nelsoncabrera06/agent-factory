# Agent Factory — imagen real de OpenClaw.
# Usa la imagen oficial multi-arch de OpenClaw (ghcr.io/openclaw/openclaw) y agrega
# el entrypoint que traduce el contrato de env de Agent Factory a /data/.openclaw/openclaw.json.
FROM ghcr.io/openclaw/openclaw:2026.12.14

USER root

COPY --chown=node:node entrypoint.sh /usr/local/bin/af-entrypoint.sh
RUN chmod +x /usr/local/bin/af-entrypoint.sh

# El compose corre con cap_drop ALL: el proceso debe ser el uid 1000 (node), dueño
# de ./data en el host (bind mount), no root (sin CAP_DAC_OVERRIDE no puede escribir).
USER node

# Todo lo persistente y escribible vive bajo /data (único volumen del compose).
ENV HOME=/data \
    OPENCLAW_HOME=/data \
    OPENCLAW_STATE_DIR=/data/.openclaw \
    OPENCLAW_CONFIG_DIR=/data/.openclaw \
    OPENCLAW_CONFIG_PATH=/data/.openclaw/openclaw.json \
    OPENCLAW_WORKSPACE_DIR=/data/workspace \
    OPENCLAW_GATEWAY_PORT=18789 \
    OPENCLAW_DISABLE_BONJOUR=1 \
    TMPDIR=/tmp

EXPOSE 18789
ENTRYPOINT ["tini", "-s", "--", "/usr/local/bin/af-entrypoint.sh"]
CMD ["node", "openclaw.mjs", "gateway", "--bind", "lan", "--port", "18789"]
