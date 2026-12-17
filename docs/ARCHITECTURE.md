# Arquitectura — Agent Factory

## Visión general

```
                       ┌──────────────────────────────────────────────┐
                       │  Landing + Panel (Next.js) — Vercel free     │
                       │  registro/login · wizard · agentes · billing │
                       │  soporte · config generada                   │
                       └───────────────┬──────────────────────────────┘
                                       │ Prisma
                                       ▼
                          ┌────────────────────────┐
                          │ DB (SQLite local)      │
                          │ → Turso o Neon en prod │
                          └────────────────────────┘
                                       │
              ┌────────────────────────┴─────────────────────────┐
              │ Provisioner (hoy DEMO, mañana live)              │
              │  demo: máquina de estados por timestamp          │
              │  live: GitHub Actions workflow_dispatch →        │
              │        Terraform apply (Hetzner / Oracle)        │
              └────────────────────────┬─────────────────────────┘
                                       ▼
        ┌──────────────────────────────────────────────────────────────┐
        │ VPS del agente (1 por agente, 1 harness por VPS)             │
        │  cloud-init: Docker, UFW, fail2ban, watchdog                 │
        │  contenedor harness (read_only, cap_drop ALL) + /data        │
        │  [Pro/Power] contenedor opencode aislado + /workspaces       │
        └──────────────────────────────────────────────────────────────┘
                                       │ HTTPS (saliente, por polling)
                                       ▼
             Telegram / WhatsApp / Discord  +  OpenRouter / DeepSeek /
             Gemini / Anthropic / OpenAI  (o gateway propio de créditos)
```

## Decisiones y por qué

- **Un agente = un harness = un contenedor = un volumen `/data`.** El cliente elige el harness en el wizard; no se mezclan motores en una instancia. Las imágenes son independientes (`agent-picoclaw`, `agent-zeroclaw`, `agent-openclaw`, `agent-hermes`).
- **Costo $0 sin clientes.** En local nada requiere credenciales cloud: el provisioner demo simula el deploy con pasos y eventos. Recién con el primer cliente pago se configura `HCLOUD_TOKEN` y se usa la infra real.
- **Cloud-agnostic de verdad.** El contrato es "un contenedor Docker con `.env` en una VM Linux". Hetzner es la opción barata de producción; Oracle Always Free es el laboratorio gratuito. La app no depende de ningún SDK de nube.
- **DB portable.** Prisma + SQLite local. Para producción:
  - **Turso** (libSQL, SQLite-compatible): cambio mínimo de adapter (`@prisma/adapter-libsql`), buena opción si querés seguir con SQLite.
  - **Neon** (Postgres free): cambiar `provider = "postgresql"` y `DATABASE_URL`.
  - **Cloudflare D1**: descartado para este stack (solo Workers, ata el deploy a Cloudflare).
- **BYOK + créditos.** Las API keys BYOK se guardan cifradas con AES-256-GCM (`src/lib/crypto.ts`). Con créditos, el `.env` del agente apunta a `https://gateway.agentfactory.dev/v1` con una virtual key por agente; el gateway (LiteLLM Proxy o similar, aún no implementado) mide consumo por `agent_id`, aplica markup 25% y corta en $0.
- **Seguridad del runtime.** Read-only rootfs, `/data` único volumen, git en `/data/skills`, worker OpenCode aislado con timeout, healthcheck antes de promover y rollback cambiando `IMAGE_TAG`.

## Flujo de deploy (live, a implementar sobre lo ya hecho)

1. Cliente completa wizard → `POST /api/agents` crea `Agent` (status `queued`) + factura simulada.
2. Backend genera `.env` + `docker-compose.yml` con `generateAgentConfig(agent)`.
3. Dispara `repository_dispatch` (tipo `provision-agent`) al repo con `agent_id`, `harness`, `image`, `server_type`, `location` y los archivos generados (como secrets efímeros o en un bucket cifrado).
4. `.github/workflows/provision.yml` corre `terraform apply` en `infra/terraform/hetzner` (o `oracle` para pruebas).
5. Un webhook de Actions actualiza `Agent.status` (`provisioning` → `running`), `deployStep` y agrega `AgentEvent`s. Los mismos estados que hoy simula `src/lib/provisioner.ts`.
6. Para destruir: workflow `destroy-agent` con `terraform destroy` usando el state por `agent_id` (state remoto en R2/S3 o cifrado en el repo privado).

### Interfaz sugerida para el provisioner live

```ts
interface Provisioner {
  provision(agent: Agent, config: AgentConfigBundle): Promise<void>; // crea VM + arranca compose
  stop(agent: Agent): Promise<void>;    // docker compose stop (conserva /data)
  start(agent: Agent): Promise<void>;   // docker compose up -d
  destroy(agent: Agent): Promise<void>; // terraform destroy
  status(agent: Agent): Promise<"queued" | "provisioning" | "running" | "stopped" | "failed">;
}
```

`DemoProvisioner` = `src/lib/provisioner.ts` actual. `LiveProvisioner` = llamadas a GitHub API + lectura de webhooks.

## Modelo de negocio y números

- Lite: PicoClaw $12 / ZeroClaw $15 → 1 vCPU, 512 MB, 10 GB (Hetzner `cax11` ~€3.79/mes).
- Pro: OpenClaw $24 → 2 vCPU, 2 GB, 20 GB (+ worker OpenCode).
- Power: Hermes $39 → 2 vCPU, 4 GB, 40 GB, 4 GB RAM límite contenedor, browser Playwright (`cax21` ~€7.5/mes o `cax11` con cuidado).
- Enterprise: equipos de agentes, factura consolidada, entorno dedicado. A medida.
- Tokens siempre aparte: BYOK sin comisión o créditos prepagos con 25% de markup y corte en $0.
- Pruebas: Oracle Cloud Always Free (ARM: hasta 4 OCPU / 24 GB en total) o GCP e2-micro. **Destruir la instancia al terminar** (`terraform destroy`) para no gastar.
- Densidad: hoy el Terraform crea 1 VM `cax11` por agente (~€3.79 → margen ~60–70% en Lite). A escala, los planes Lite (PicoClaw/ZeroClaw ~15 MB) se pueden empaquetar 20–40 contenedores por nodo con red/volúmenes aislados y llevar el margen a >90%; Pro/Power siguen dedicados.

## Mapa del código

| Archivo | Rol |
|---|---|
| `src/lib/catalog.ts` | Catálogo: harnesses, planes, precios, regiones, proveedores/modelos, canales, pasos de deploy. |
| `src/lib/crypto.ts` | AES-256-GCM para secretos; scrypt para contraseñas. |
| `src/lib/auth.ts` | Sesiones por cookie `af_session` (httpOnly) en DB. |
| `src/lib/provisioner.ts` | Deploy simulado: `syncAgent()` avanza pasos/eventos según `deployStartedAt`. |
| `src/lib/config-generator.ts` | Genera `docker-compose.yml`, `.env`, `cloud-init`, comando Terraform y comando OpenCode. |
| `src/app/api/*` | Auth, agentes (CRUD + acciones + config), billing, tickets. |
| `src/components/new-agent-wizard.tsx` | Wizard 3 pasos (harness → modelo → canal/región). |
| `src/components/agent-detail.tsx` | Progreso en vivo con polling, acciones, cambio de modelo, log y config descargable. |
| `infra/terraform/hetzner` | Terraform real: firewall, SSH, VM + cloud-init con compose/env b64 y watchdog. |
| `infra/terraform/oracle` | Variante Always Free para pruebas. |
| `.github/workflows/provision.yml` | Disparador de `terraform apply` por agente. |

## Deuda técnica conocida / para producción

- Gateway de créditos real (LiteLLM/Portkey) + virtual keys por agente + descuento de saldo.
- Pagos reales con webhook → creación de agente.
- Provisioner live + state remoto de Terraform por agente + workflow de destroy.
- Imágenes Docker reales y smoke tests en CI; healthcheck real (hoy el compose de ejemplo usa puerto 18790 genérico).
- Rate limiting y verificación de email en auth; rotación de `APP_SECRET`.
- Panel admin (clientes, nodos, capacidad).
- Tests automatizados.

## Entornos de deploy (dic-2026)

| Modo (`DEPLOY_MODE`) | Dónde corre | Para qué | Costo |
|---|---|---|---|
| `demo` | Simulado (sin contenedor) | UI, demo, tests de estado | $0 |
| `local-docker` | Docker de **esta Mac M1** | Desarrollo rápido del stack y del wizard | $0 |
| `homelab` | Laptop/PC Linux propia por **SSH** (`HOMELAB_SSH_HOST`, default alias `linux`) + Docker Engine | Testing real de agentes, 24/7 mientras el equipo esté prendido | $0 |
| `gcp` | VM GCP e2-micro (Terraform) | Pruebas puntuales en cloud; la IPv4 pública puede facturarse (~US$3,65/mes) | ~$0–4/mes |
| `hetzner` / `oracle` | VPS (Terraform, a futuro) | Producción cuando haya clientes pagos | €4–8/mes |

Regla: `local-docker` = esta Mac (dev). `homelab` = otra máquina (testing real). No mezclarlas.

## Agent Instance: imagen, volumen y secretos

- **Imagen** (`agent-<harness>:<tag>`): solo código y dependencias; se puede bajar en cualquier host (GHCR, multi-arch amd64/arm64).
- **Volumen persistente**: bind mount `./data` → `/data` dentro del directorio del agente (`/home/nelson/agent-factory/<agentId>/data` en homelab, `.af-deploy/<id>/data` en local). Ahí viven config generada, memoria, conversaciones y workspaces. Recrear el contenedor no borra nada; migrar = copiar el directorio + levantar el compose en el destino.
- **Secretos**: `.env` (`0600`) en el directorio del agente, inyectado por `env_file`; nunca dentro de la imagen. En DB las API keys van cifradas (AES-256-GCM).
- **Networking**: ningún puerto se publica a internet. En homelab el web UI se publica solo en `127.0.0.1` del host y se expone por túnel Cloudflare; Telegram usa long polling (solo salida). No hace falta IPv4 pública.

## URL estable de webchat

El panel expone `/dashboard/agents/<id>/webchat`: valida sesión + dueño del agente y redirige (302) a `Agent.webUrl` (la URL actual del túnel). Si el agente migra de máquina y cambia el túnel, se actualiza `webUrl` y la URL que ve el cliente no cambia.

## Aprobación de navegadores OpenClaw

OpenClaw exige aprobar cada navegador que abre el Control UI (`openclaw devices approve <id>`), y siempre es manual para clientes operadores. Como el cliente no tiene acceso a la VPS, `src/lib/openclaw-devices.ts` ejecuta `devices approve --latest` en el contenedor del agente (local-docker, homelab por SSH o GCP por SSH) automáticamente cada vez que el dueño entra por `/dashboard/agents/<id>/webchat`. Así se aprueba el navegador sin exponer comandos ni terminal al cliente. A futuro: el cliente usará directamente nuestro webchat y no el Control UI interno.
