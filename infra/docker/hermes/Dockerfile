# Agent Factory — imagen real de Hermes Agent.
# Base: imagen oficial multi-arch de Nous Research (v1.0.6), que ya trae Python 3.14,
# Node, Chromium/Playwright y la supervisión s6. Agregamos el entrypoint que traduce
# el contrato de env de Agent Factory a /opt/data/config.yaml antes de arrancar el gateway.
FROM nousresearch/hermes-agent:v1.0.6

USER root
COPY --chmod=0755 entrypoint.sh /usr/local/bin/af-entrypoint.sh

ENV HERMES_HOME=/opt/data \
    HERMES_WRITE_SAFE_ROOT=/opt/data

EXPOSE 9119
ENTRYPOINT ["/usr/local/bin/af-entrypoint.sh"]
CMD ["gateway", "run"]
