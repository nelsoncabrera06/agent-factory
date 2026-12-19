# Worker Agent Factory (POCO X3 · Termux)

Proceso Node que corre 24/7 en el POCO y ejecuta los deploys reales pedidos desde el panel en Vercel.
El panel (Vercel, `DEPLOY_MODE=worker`) crea el `Agent` y encola un `Job` en Turso; el worker hace
polling cada 15 s (`WORKER_POLL_MS` para cambiarlo), ejecuta el deploy/acción/destroy y escribe estado y eventos en la DB.

## Qué hace

- `deploy`: llama a `launchHomelabDeploy` (POCO local con `TERMUX_LOCAL=1`, Moto G3 / homelab por SSH si están configurados).
- `action`: `start` / `stop` / `restart` de agentes homelab.
- `destroy`: elimina el agente del nodo (el registro en DB lo borra el panel al encolar).

## Instalación en el POCO (Termux)

Requisitos: Node.js (`pkg install nodejs`), `termux-wake-lock` (termux-tools), `cloudflared` (se instala solo en deploy).

Desde la Mac (con el POCO prendido y SSH `pepe` accesible):

```bash
# 1) compilar el worker (CJS portable, sin binarios nativos)
npm run build:worker

# 2) copiar archivos al POCO (layout ~/agent-factory-worker)
ssh pepe 'mkdir -p ~/agent-factory-worker/infra/docker'
rsync -az --delete .worker-dist/ pepe:agent-factory-worker/.worker-dist/
rsync -az worker/package.json worker/start.sh worker/stop.sh pepe:agent-factory-worker/
rsync -az infra/docker/picoclaw/entrypoint.sh pepe:agent-factory-worker/infra/docker/picoclaw/
rsync -az infra/docker/zeroclaw/entrypoint.sh pepe:agent-factory-worker/infra/docker/zeroclaw/
rsync -az infra/docker/openclaw/entrypoint.sh pepe:agent-factory-worker/infra/docker/openclaw/
rsync -az infra/docker/hermes/entrypoint.sh pepe:agent-factory-worker/infra/docker/hermes/

# 3) dependencias en el POCO + cliente Prisma generado (WASM, portable)
ssh pepe 'cd ~/agent-factory-worker && npm install --no-audit --no-fund'
rsync -az node_modules/.prisma/ pepe:agent-factory-worker/node_modules/.prisma/

# 4) .env del worker (crear localmente, no se commitea)
#    TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, APP_SECRET (mismo que Vercel), DEPLOY_MODE=worker, TERMUX_LOCAL=1
scp .env.worker pepe:agent-factory-worker/.env

# 5) arrancar
ssh pepe 'cd ~/agent-factory-worker && chmod +x start.sh stop.sh && ./start.sh && sleep 2 && tail -n 20 worker.log'
```

## Operación

```bash
ssh pepe 'cd ~/agent-factory-worker && tail -f worker.log'   # logs
ssh pepe 'cd ~/agent-factory-worker && ./stop.sh'            # detener
ssh pepe 'cd ~/agent-factory-worker && ./start.sh'           # arrancar
```

Para que sobreviva reinicios del teléfono: pendiente servicio `termux-services`/boot script.
