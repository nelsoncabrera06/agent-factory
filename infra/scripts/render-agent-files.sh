#!/usr/bin/env bash
# Escribe los archivos generados por Agent Factory (desde secrets/inputs del workflow)
# en /tmp/af-agent para pasarlos a Terraform. En producción el backend puede hacer esto
# directamente con la API de GitHub o guardar los archivos en un bucket cifrado.
set -euo pipefail
mkdir -p /tmp/af-agent
printf '%s' "${ENV_CONTENT:?falta AGENT_ENV_FILE}" > /tmp/af-agent/.env
printf '%s' "${COMPOSE_CONTENT:?falta AGENT_COMPOSE_FILE}" > /tmp/af-agent/docker-compose.yml
chmod 600 /tmp/af-agent/.env
echo "Archivos escritos en /tmp/af-agent"
