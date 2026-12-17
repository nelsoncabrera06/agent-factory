# Agent Factory — imagen real de PicoClaw.
# Base: imagen oficial multi-arch (amd64/arm64/riscv64) con versión exacta fijada.
# Encima agregamos el entrypoint que traduce el contrato de env de Agent Factory
# a /data/config.json (PicoClaw no lee MODEL_PROVIDER/MODEL_ID directo).
FROM docker.io/sipeed/picoclaw:v0.3.1

ENV HOME=/data \
    DATA_DIR=/data \
    PICOCLAW_HOME=/data \
    PICOCLAW_CONFIG=/data/config.json \
    TMPDIR=/tmp

COPY entrypoint.sh /usr/local/bin/af-entrypoint.sh
RUN chmod +x /usr/local/bin/af-entrypoint.sh

ENTRYPOINT ["/usr/local/bin/af-entrypoint.sh"]
CMD ["gateway"]
