# Agent Factory — plan del proyecto

> AaaS ("Vercel para agentes"): alojás agentes personales 24/7 open source, agnósticos al modelo, con deploy en ~2 min, soporte humano y una sola factura.
> Este archivo es la fuente de verdad para retomar en otra sesión. Actualizarlo al final de cada sesión.

## Idea de negocio (de `notas.txt` y `charla con gemini.txt`)

- Competencia: Muse (Meta), Grok Bot (xAI), hostings de OpenClaw/Hermes ($19–59/mes).
- Propuesta: harness open source + **cualquier modelo** (filosofía OpenCode) + soporte humano, desde ~$12–15/mes.
- **BYOK** (el cliente trae su API key: OpenRouter, DeepSeek, Gemini, Anthropic, OpenAI) **o créditos prepagos** vendidos por nosotros (gateway propio tipo LiteLLM con markup 20–30% y corte duro). Nunca incluir tokens ilimitados en el precio fijo.
- **Tiers**: Lite $12–15 (PicoClaw / ZeroClaw), Pro $24 (OpenClaw), Power $39 (Hermes + browser).
- **Enterprise** (idea gold): equipos de agentes por rol bajo una misma factura, dashboard de gastos, VPC/clúster dedicado. No implementado en el MVP; solo mencionado en landing.
- **Costos**: $0 sin clientes. Deploy real recién cuando entra el primer pago. VPS de prueba gratis: Oracle Cloud Always Free (ARM), GCP e2-micro. Producción: Hetzner CAX11/CPX11 (~€4/mes).
- **Seguridad**: runtime read-only, `/data` como único volumen escribible, skills versionadas en git con rollback, imagen por versión exacta (no `:latest` en prod), healthcheck antes de promover, canary.
- **Delegación a OpenCode**: el agente orquestador (OpenClaw/Hermes) no edita código; invoca un worker OpenCode aislado (`opencode run ...` con timeout) y recibe solo el resumen/diff.

## Decisiones tomadas con Nelson

1. **MVP full-stack local**: landing + auth + panel + wizard de deploy + API + DB. Todo corre local sin credenciales cloud (deploy **simulado** en modo demo). La infra real (Terraform/Docker/cloud-init/Actions) queda incluida como código listo para conectar tokens.
2. **Stack**: Next.js 15 (App Router) + TypeScript + Tailwind v4 + Prisma + **SQLite local**. Auth propia (cookie httpOnly + sesiones en DB, password con scrypt).
   - **DB en producción**: SQLite local es portable a **Turso** (SQLite, recomendado si querés seguir barato) o **Neon** (Postgres free). **Cloudflare D1 descartado** para este stack: solo corre en Cloudflare Workers y ata el deploy a Cloudflare. Vercel/otro host + Turso/Neon es la salida natural.
3. **Harnesses en el MVP**: PicoClaw, ZeroClaw, OpenClaw y **Hermes (prioridad / estrella del producto)**.
   - **Un agente = un harness = un contenedor/imagen = un volumen `/data`**. El cliente elige cuál desde la landing/wizard; NO se instalan los 4 juntos ni se ofrece multi-harness por instancia.
   - Imágenes: `agent-picoclaw`, `agent-zeroclaw`, `agent-openclaw`, `agent-hermes`.
   - Descartados por ahora: NanoClaw, Nanobot, Agent Zero, Letta (dispersan). Muse/Grok son propietarios, no se pueden revender. El agente "gratis" de Gemini es cerrado y de Google.
4. **Deploy**: simulado en la app local (job con pasos y estados `queued → provisioning → running/stopped`, derivado por tiempo, sin worker externo). Infra real incluida en `infra/` y `.github/workflows/`.
   - Landing/panel: Vercel free (o cualquier host Next.js).
   - VPS del agente: Hetzner (prod, barato) y Oracle Always Free (pruebas, $0). No AWS/GCP/Azure en prod por costo; GCP e2-micro sirve para probar.
5. **UI en español**, código/identificadores en inglés.

## Arquitectura del repo

```
prisma/schema.prisma        User, Session, Agent, AgentEvent, Invoice, Ticket, LedgerEntry
prisma/seed.ts              usuario demo: demo@agentfactory.dev / demo1234 + agentes de ejemplo
src/lib/catalog.ts          harnesses, planes, precios, regiones, proveedores/modelos, canales, pasos de deploy
src/lib/crypto.ts           AES-256-GCM para API keys, scrypt para passwords
src/lib/auth.ts             sesiones con cookie af_session
src/lib/provisioner.ts      máquina de estados del deploy simulado (avanza según timestamps)
src/lib/config-generator.ts docker-compose, .env, cloud-init y comando terraform por agente
src/app/                    landing (/), /login, /register, /dashboard/*, /api/*
src/components/             UI reutilizable (nav, sidebar, badges, wizard, polling, etc.)
infra/                      Terraform (Hetzner + Oracle), docker-compose template, cloud-init, GitHub Actions
docs/ARCHITECTURE.md        arquitectura técnica y ruta a producción real
```

## Modelo de datos (resumen)

- `Agent`: dueño, nombre, `harness`, `planTier`, `status`, `deployStep`, `deployStartedAt`, `modelProvider`, `modelId`, `apiKeyEnc` (AES-GCM) + `apiKeyHint`, `channel`, `channelTokenEnc`, `region`, `serverType`, `imageTag`, `monthlyPriceCents`, `opencodeEnabled`, `notes`.
- `AgentEvent`: log de deploy/acciones por agente.
- `Invoice`: facturas simuladas (se crea una al desplegar).
- `LedgerEntry` + `User.creditsCents`: créditos prepagos (topup mock).
- `Ticket`: soporte humano (mock: queda abierto, con respuesta automática).

## Qué debe tener la app (MVP)

- [x] Landing pública: hero, cómo funciona, 4 harnesses (elegís uno), modelos/BYOK vs créditos, precios (Lite/Pro/Power + Enterprise), FAQ, CTA registro.
- [x] Registro / login / logout (cookie httpOnly `af_session`, scrypt; registro regala $5 de créditos).
- [x] Dashboard resumen: agentes online, gasto mensual, facturado, créditos, actividad reciente, atajos.
- [x] Wizard nuevo agente (3 pasos): harness → modelo (BYOK o créditos) → canal + región + nombre + OpenCode → deploy.
- [x] Detalle de agente: progreso en vivo (polling 1 s), log de eventos, iniciar/detener/reiniciar/eliminar, cambio de modelo en caliente, config generada con copiar/descargar (docker-compose, .env, cloud-init, Terraform, OpenCode).
- [x] Facturación: saldo de créditos, packs de recarga (mock, 25% markup), facturas, movimientos.
- [x] Soporte: crear y listar tickets (mock).
- [x] Infra real: Terraform Hetzner (firewall, SSH, VM, cloud-init, watchdog) + Oracle Always Free, reglas de imágenes Docker, workflow GitHub Actions `provision-agent`.
- [x] README + docs/ARCHITECTURE.md con decisiones, costos y ruta a producción real.

## Estado actual (fin de sesión 1)

- **MVP completo y compilando** (`npm run build` OK). Probado end-to-end por API y páginas: login demo, registro, crear agente (Hermes), deploy simulado 6 pasos → `running`, config generada, stop/start, recarga de créditos, ticket, delete.
- Correr local: `npm install && npm run setup && npm run dev` → http://localhost:3000
- Demo: `demo@agentfactory.dev` / `demo1234`. Seed crea 3 agentes (Hermes running, OpenClaw running, PicoClaw stopped), facturas, ledger y 1 ticket.
- **Pendiente / no hecho**: todo lo de "Próximos pasos". El deploy es simulado (modo demo); las imágenes Docker reales, el gateway de créditos, los pagos reales y el `LiveProvisioner` están documentados pero no implementados. Terraform/Oracle no fueron aplicados contra cloud real (sin credenciales). El compose de ejemplo usa `/health` en puerto 18790 como placeholder: verificar puerto real de cada harness al construir las imágenes.

## Sesión 2 — rediseño de proveedores (pedido de Nelson)

- En el wizard, paso 2 pasó a llamarse **"Proveedor y modelo"**. Proveedores destacados arriba, en este orden: **Google** (AI Studio/Gemini), **Anthropic**, **OpenAI**, **OpenRouter**, **OpenCode (Go y Zen / Console)**. Todos **BYOK** (API key del usuario, sin comisión).
- Sección colapsada **"Ver más proveedores"**: DeepSeek (soportado, elegible) + 13 proveedores "a pedido / próximamente" (xAI/Grok, Mistral, Groq, Together, Fireworks, Cerebras, Azure OpenAI, Bedrock, Vertex AI, Perplexity, Cohere, Ollama, LM Studio).
- Input de texto **"¿Usás otro proveedor? Escribilo y lo analizamos"**: si se completa, el paso 3 no despliega; registra una `ProviderRequest` en DB (tabla nueva) y muestra confirmación. Las solicitudes se listan en **Soporte** ("Proveedores que pediste sumar"). API: `POST/GET /api/provider-requests`.
- **Créditos Agent Factory fuera del wizard**: se considera "próximamente" (requiere gateway de inferencia propio). El backend rechaza `modelProvider=credits` para agentes nuevos (`SUPPORTED_PROVIDER_IDS`). En Facturación el saldo quedó etiquetado como **simulado / próximamente** (el registro regala $5 y las recargas son mock). Los agentes demo viejos con `credits` siguen mostrándose.
- `PROVIDERS.opencode`: BYOK con `OPENAI_BASE_URL=https://opencode.ai/inference/openai/v1` y `OPENCODE_API_KEY`/`OPENAI_API_KEY`. Modelos actualizados a Dic-2026 según docs de OpenCode Console (deepseek-v4.1-flash, gpt-6.1-sol, claude-sonnet-5-5, gemini-4-neon, etc.) + input de modelo custom para OpenRouter y OpenCode. Revisar IDs exactos al construir las imágenes reales.
- Landing actualizada: 100% BYOK hoy, créditos prepagos marcados "próximamente".
- **Ojo con builds**: no correr `npm run build`/`next start` con el `npm run dev` del puerto 3000 activo (comparten `.next` y lo corrompe). `next.config.ts` ahora lee `NEXT_DIST_DIR`; para probar en paralelo usar `NEXT_DIST_DIR=.next-test npm run build && NEXT_DIST_DIR=.next-test npx next start -p 3123` (`.next-test` está en `.gitignore`).
- Pendiente de esta línea: sumar proveedores "a pedido" de verdad requiere implementar su env/config (hoy sólo se registra el pedido). Panel admin para ver `ProviderRequest` de todos los usuarios.

## Sesión 3 — Design.md, sin emojis y OpenCode Go vs Zen

- **`Design.md`** en la raíz: guía de diseño viva. Regla nº 1: prohibido usar emojis como diseño en la UI/copy. Se reemplazan por SVG (`src/components/icons.tsx`: `CheckIcon`, `ArrowRightIcon`, `DownloadIcon`, `RefreshIcon`, `PlayIcon`, `StopIcon`, `AlertIcon`, `AgentIcon`). Banderas de país eliminadas de `REGIONS` (`flag` ya no existe).
- Limpieza de emojis/símbolos en toda la UI: landing, dashboard (`Hola, X` sin 👋, empty state con `AgentIcon`), wizard (`✅`/`🚀`/`✓` → SVG), detalle de agente (`▶ ■ ↻ ↓ ⚠ ●` → SVG), soporte (`🚀` fuera).
- **OpenCode se dividió en dos proveedores** (investigado en docs oficiales de `opencode.ai/docs/console`):
  - `opencode-go` — "OpenCode Go": suscripción $10/mes, **sí tiene API**: Personal API key o service account key (`oc_sk_…`) del workspace suscripto a Go. Base URL OpenAI-compatible: `https://opencode.ai/inference/go/openai/v1`. Requiere header `x-opencode-session` (Hermes ≥ v0.21.6 y OpenClaw actual lo envían; PicoClaw/ZeroClaw puede fallar). Hay aviso en el wizard al elegirlo.
  - `opencode-zen` — "OpenCode Zen" (hoy OpenCode Console): pay-as-you-go contra el saldo del workspace. Misma key `oc_sk_…`. Base URL: `https://opencode.ai/inference/openai/v1`.
  - Las keys se crean en Console → Account → Personal API keys (no en el CLI). Los modelos `-free` sólo funcionan desde el cliente OpenCode (403 en otros harnesses): no se listan.
  - `config-generator.ts` arma `OPENCODE_API_KEY`, `OPENAI_API_KEY`, `OPENAI_BASE_URL` según el proveedor. Prefijo de key validado: `oc_sk_`.
- `next.config.ts` sigue usando `NEXT_DIST_DIR` para testear sin pisar `.next` del dev. Build verificado con `NEXT_DIST_DIR=.next-test`.
- Inputs de secretos del wizard (API key y token de canal) tienen botón de ojo (`EyeIcon`/`EyeOffIcon`) para mostrar/ocultar lo pegado. Documentado en `Design.md`.
- Copy del checkbox "Delegar tareas de código a OpenCode" ampliado: explica que OpenCode es un harness específico de código y suele rendir mejor que el harness orquestador, y que el agente no edita archivos por su cuenta (worker aislado + resumen final).
- Wizard paso 2 reordenado: "Los más populares" (6 cards) → sección propia "API key de {proveedor}" → input "¿Usás otro proveedor?" → colapsable "Ver más proveedores" → sección propia "Modelo" (al final). API key y Modelo no comparten fila.

## Sesión 4 — Docker Sandboxes, VMs vs contenedores y alcance del deploy demo

Contexto investigado (nov-2026) para decidir arquitectura de aislamiento. **No se implementa ahora, queda anotado.**

- Docker rebrand (19-nov-2026, "Built to Run on Trust", Moby nuevo): mensaje "los contenedores aíslan workloads; los agentes son actores". Los contenedores NO desaparecen; para agentes empujan **Docker Sandboxes**.
- **Docker Sandboxes** (lanza ene-2026; microVM desde abr-2026; Cloud Sandboxes sep-2026): una **microVM por sesión de agente**, kernel propio, Docker Engine privado adentro (sin montar `/var/run/docker.sock` ni privileged), red saliente por proxy del host con política deny-by-default, inyección de credenciales desde el host (la key real no entra a la VM), workspace montado read-write o clone mode, `sbx run claude|opencode|...`. Hipervisor propio sobre Hypervisor.framework / WHP / KVM.
- Caveats: el VMM de Docker es nuevo y sin auditoría independiente; el workspace compartido sigue siendo canal de ataque (git hooks, Makefile, scripts de `package.json`); la política de red es tan buena como se configure. Clientes: Claude Code, Codex, OpenCode, Copilot, Gemini CLI, Docker Agent, OpenClaw, NanoClaw.
- **Regla de arquitectura que adoptamos**: "Sandboxeá al agente (VM/microVM), containerizá lo que corre adentro".
  - Landing/panel, gateway, CI → contenedores (barato, denso, ecosistema).
  - Agente que ejecuta bash, instala paquetes y lee input no confiable → frontera externa VM/microVM + contenedor read-only adentro (`cap_drop`, `no-new-privileges`, sin Docker socket, `/data` único volumen, worker OpenCode aislado) + egress restringido + healthcheck/rollback.
- **Estado actual de la infra real**: 1 VM por agente en Hetzner (`cax11` Lite/Pro, `cax21` Power) con contenedores adentro → para Hermes/OpenClaw ya cumple "VM por agente". Si se densifica Lite (20–40 contenedores por nodo para margen >90%), se pierde el aislamiento por kernel/daemon; la versión correcta sería **microVM por agente** (Firecracker / Kata / Cloud Hypervisor) o Docker Sandboxes/Cloud Sandboxes en nodos grandes.
- **Deploy demo = 100% simulado** (aclarado con Nelson): el botón "Desplegar" NO levanta VPS, contenedor, ni valida la API key; tampoco conecta Telegram/WhatsApp. Solo crea el registro en SQLite, factura simulada, y anima 6 pasos por timestamp. Lo único real hoy es la config generada y descargable (compose, `.env`, cloud-init, Terraform) y la lógica de auth/billing/tickets/DB.
- **Ideas pendientes (no hechas, para cuando se retome)**:
  1. `DEPLOY_MODE=local-docker`: que "Desplegar" cree de verdad un contenedor de prueba en la Mac con el `docker-compose.yml` generado (imagen dummy con `/health`, volumen, env, labels `agent_id`), visible con `docker ps`, y que "Detener/Reiniciar/Eliminar" ejecute `docker compose stop/restart/down`. No habilita Telegram real salvo que se corra un harness real con token real.
  2. Sandbox local con `sbx run opencode` para el desarrollo de Nelson (no correr OpenCode directo en el host).
  3. Deploy real de un agente de prueba en Oracle Always Free (o Hetzner ~€4, destruir después) con imagen real del harness (build desde upstream) + token de Telegram real de @BotFather → ahí sí se prueba Telegram end-to-end.
  4. A futuro: microVM por agente para planes Lite densificados / sandbox de código OpenCode (microVM efímera por tarea).

## Sesión 5 (próxima) — deploy REAL de prueba en Oracle Cloud Always Free

Elegido por Nelson como opción más cercana a la realidad (en lugar de local-docker dummy, aunque Docker 29.9.2 ya está instalado en su Mac de 8 GB y sirve de fallback).

Entorno verificado en su Mac: `docker` OK, `terraform` NO instalado, `oci` CLI NO instalado, `brew` OK (instalar con `brew install terraform oci-cli`).

**Avance (Sesión 5 en curso)**:
- Imagen real `infra/docker/picoclaw/` creada: `FROM sipeed/picoclaw:v0.3.1` + `entrypoint.sh` que traduce el contrato de env de Agent Factory a `/data/config.json` (PicoClaw usa `model_list`/`channel_list`, no `MODEL_PROVIDER`).
- Probada en local (Docker Desktop, linux/arm64): `agent -m` respondió `ok` vía OpenRouter (`deepseek/deepseek-v4.1-flash`). Gateway con `--read-only --cap-drop ALL --security-opt no-new-privileges` levanta y `GET :18790/health` da `{"status":"ok"}`.
- Build multi-arch verificado (`linux/amd64` + `linux/arm64`) con `docker buildx build --platform linux/amd64,linux/arm64 --output type=oci,...`.
- OpenCode Go probado en PicoClaw: fallaba con `MissingSessionID` (400). Fix en `entrypoint.sh`: `custom_headers: {"x-opencode-session": "af-<AGENT_ID>"}` para `opencode-go`/`opencode-zen`. Verificado con `deepseek-v4.1-flash` → respondió `ok`. Key leída de `API_KEY_OPENCODEGO` en `.env`.
- Telegram real probado OK: contenedor con `TELEGRAM_BOT_TOKEN` del `.env` conectó como `@neo121289_bot` (polling) y respondió en el chat real (PicoClaw + OpenCode Go `deepseek-v4.1-flash`). Nota: `allow_from` vacío = acepta a cualquiera; falta definir allowlist por usuario.
- Implementado `DEPLOY_MODE=local-docker`: el wizard crea el contenedor real (PicoClaw) con `.env` + `docker-compose.yml` generados en `.af-deploy/<id>`, espera `/health`, y stop/start/restart/delete y cambio de modelo ejecutan `docker compose` real. En local se desactiva el worker OpenCode y solo PicoClaw tiene imagen. Probado end-to-end por API: crear → running healthy + Telegram conectado → stop → start → delete.
- Probado desde la UI/landing: crear agente PicoClaw → contenedor real → Telegram responde. Audio sin STT todavía (da error esperable). `max_tool_iterations` se puede subir.
- Segunda imagen: `infra/docker/picoclaw/Dockerfile.launcher` (`agent-picoclaw-launcher:0.3.1`, ~102 MB vs ~63 MB la gateway) con Web Console en :18800. Wizard paso 3 (modo local + PicoClaw) tiene checkbox **"Web launcher"** default ON: publica `127.0.0.1:<puerto libre>` en vez de la gateway; el detalle muestra botón "Abrir webchat". Campos nuevos `Agent.webLauncher`/`Agent.webPort`. Probado por API (imagen launcher healthy, puerto responde 302) y limpiado.
- `REGIONS` ahora incluye `local-docker` ("Este equipo (Docker local)") visible solo con `DEPLOY_MODE=local-docker`; wizard arranca en PicoClaw y deshabilita el resto de harnesses en local. ZeroClaw bajado a $12 (mismo tier Lite que PicoClaw).
- Seguridad: Telegram y LLM son solo salida (polling HTTPS); no hay puertos de entrada por defecto; el launcher agrega puerta de entrada 18800 → bindear a 127.0.0.1 y en prod iría detrás de reverse proxy con HTTPS+auth (Caddy/Traefik/Authelia/Cloudflare Access) o Tailscale. Egress abierto hoy; para prod, proxy de salida con allowlist.
- **ZeroClaw v0.9.1 integrado y probado**: imagen `infra/docker/zeroclaw/` basada en el binario musl oficial del release (descargado en build con SHA256, sin compilar Rust en la Mac). Imagen `agent-zeroclaw:0.9.1` (~178 MB vs ~63 MB PicoClaw), multi-arch `linux/amd64` + `linux/arm64` verificada. `entrypoint.sh` traduce env de Agent Factory a `/data/.zeroclaw/config.toml` (`schema_version = 4`, provider `custom.default` OpenAI-compatible con `native_tools = true` + header `x-opencode-session`, `agents.default`, `risk_profiles.default`, `runtime_profiles.default`, `gateway` en 42617 con `require_pairing = true` y dashboard web, canal Telegram + `peer_groups.default` con `external_peers = ["*"]`). OpenCode Go `deepseek-v4.1-flash` respondió OK por CLI; daemon + /health + dashboard + pairing code OK. Integrado en local-docker: `localImageFor("zeroclaw")`, healthcheck en :42617, wizard habilita PicoClaw y ZeroClaw, ZeroClaw siempre publica su dashboard en local (misma imagen, sin checkbox); PicoClaw mantiene el checkbox Web launcher (default ON) que elige launcher vs gateway. "Abrir webchat" en detalle. Pairing code de ZeroClaw: el POST de deploy lo lee del contenedor y lo devuelve una vez (`pairingCode`); el wizard redirige con `?pairing=` y el detalle muestra un banner "se muestra una sola vez" con botón Copiar/Cerrar (sin comando manual). Eventos ok ahora con tilde verde. Probado por API y limpiado.
- **GHCR**: workflow `.github/workflows/build-images.yml` construye y pushea multi-arch (amd64+arm64) `agent-picoclaw:0.3.1`, `agent-picoclaw-launcher:0.3.1` y `agent-zeroclaw:0.9.1` (+ `:latest`) a `ghcr.io/nelsoncabrera06/...` usando `GITHUB_TOKEN`; `catalog.ts`, `config-generator.ts` y Terraform apuntan a `ghcr.io/nelsoncabrera06/...`.
- Falta: correr el workflow (push), verificar packages y visibilidad pública o login GHCR en VPS, allowlist de Telegram (ZeroClaw peer_groups ya tiene `external_peers = ["*"]` fijo, falta UI), STT para audios, Oracle, OpenClaw/Hermes reales.

Checklist para arrancar:
1. Cuenta Oracle Cloud con Always Free. Instalar `oci` CLI y correr `oci setup config` (genera `~/.oci/config` + API key). Obtener `compartment_id` (OCID) y `availability_domain`.
2. Generar o usar SSH keypair del operador (`ssh-keygen -t ed25519`) para `ssh_public_key`.
3. Revisar/probar `infra/terraform/oracle` (borrador nunca aplicado): shape `VM.Standard.A1.Flex` (ARM Always Free hasta 4 OCPU / 24 GB sumando; para Hermes/OpenClaw usar 1-2 OCPU / 6-8 GB). Ojo "Out of host capacity" en A1: reintentar distintas ADs/horarios o caer a `VM.Standard.E2.1.Micro` para una prueba mínima. Revisar `oci_core_images` (Ubuntu 24.04 ARM), subnet/security list (egress abierto; sin ingress extra) y `cloud-init.yaml.tftpl`.
4. Imagen Docker REAL del harness: hoy no existe. Opciones: (a) construir local con Docker (Mac 8 GB, ok para PicoClaw/Hermes liviano) y pushear a GHCR (`docker buildx --platform linux/arm64`); (b) build en GitHub Actions y push a `ghcr.io/<user>/agent-<harness>:<tag>` (mejor para Mac chica, requiere repo). Empezar por **PicoClaw** (más liviano y simple de levantar) o **Hermes** si el build es viable. Verificar puerto real de `/health` (el compose de la app usa 18790 como placeholder).
5. Para probar Telegram de verdad: token de @BotFather + API key real del proveedor elegido (OpenRouter/OpenCode/DeepSeek…). Armar `.env` y `docker-compose.yml` reales, cloud-init los escribe, `docker compose up -d` en la VPS y chatear con el bot.
6. Al terminar la prueba: `terraform destroy` (no dejar recursos; Always Free no cobra pero evita sorpresas).
7. Si funciona, recién ahí conectar el botón "Desplegar" de la app a este flujo real (`LiveProvisioner` + workflow `provision.yml` + state remoto).

- **Deploy real en GCP e2-micro (Always Free) — ZeroClaw OK**: proyecto `agent-factory-nc-2026` (billing vinculado, Compute API), región `us-central1-a`, VM `af-zeroclaw-gcp00001` IP `136.80.51.41` (usuario `ubuntu`, SSH con `~/.ssh/id_ed25519`). Terraform en `infra/terraform/gcp/` (e2-micro, Ubuntu 24.04 amd64, disco pd-standard 30 GB, firewall solo SSH 22, startup-script instala docker.io + compose v2 y levanta la imagen pública `ghcr.io/nelsoncabrera06/agent-zeroclaw:0.9.1` con `.env`/compose generados en `terraform.tfvars` gitignored). Contenedor healthy, Telegram conectado. Destruir con `terraform destroy` en `infra/terraform/gcp`.
- Oracle quedó bloqueado por rechazo de tarjetas virtuales/prepagas; GCP e2-micro es la alternativa $0 para harness lite (1 GB RAM). Hermes/OpenClaw requieren laptop Linux o VPS pago.

- **Deploy GCP conectado al botón de la app (`DEPLOY_MODE=gcp`)**: `src/lib/gcp-provisioner.ts` prepara `.af-gcp/<id>/` (copia `main.tf`/`variables.tf`/startup-script + `terraform.tfvars` con `.env` y compose generados, imagen `ghcr.io/nelsoncabrera06/...:versión`), corre `terraform init/apply` async, parsea `public_ip`, espera contenedor healthy por SSH y actualiza estado/eventos en DB (el detalle hace polling). Regiones GCP en `catalog.ts` (`gcp-us-central1`, `gcp-us-west1`, `gcp-us-east1`, `GCP_REGION_MAP`). `Agent.publicIp` nuevo; detalle muestra IP. Stop/start/restart vía SSH `docker compose`; delete ejecuta `terraform destroy` (y borra `.af-gcp/<id>`). Wizard en modo GCP muestra solo GCP + PicoClaw/ZeroClaw, sin web launcher. Probado por API end-to-end: crear → provisioning → events → running healthy IP → DELETE destroy (1 min) OK; VM destruida, nada corriendo. Firewall TF ahora incluye agent_id en el nombre para evitar colisiones entre agentes del mismo harness.
- **Webchat automático en GCP**: al terminar el deploy de ZeroClaw, `launchGcpDeploy` lee el pairing code del contenedor (se guarda en `Agent.pairingCode`, el detalle lo muestra una vez con botón Cerrar que lo borra), levanta automáticamente un contenedor `cloudflare/cloudflared` en la VM (`--network host --url http://127.0.0.1:42617`) y guarda la URL `*.trycloudflare.com` en `Agent.webUrl`; el detalle muestra "Abrir webchat" con esa URL pública temporal. Stop/start del agente también detiene/inicia el túnel. Compose de ZeroClaw en GCP publica 42617 solo en loopback de la VM. Probado end-to-end por API: deploy → running + URL trycloudflare (HTTP 200) + pairing code → DELETE destruye VM. Sin comandos manuales para el usuario.
- Costo GCP: e2-micro + 30 GB pd-standard Always Free; IPv4 externa puede facturar ~US$3,65/mes (1 h gratis/mes) — avisar y usar alerta de presupuesto. Por eso a largo plazo conviene Oracle/Hetzner o laptop+Cloudflare.

## Notas de producto / mejoras a futuro (charla Dic-2026)

- **Confiabilidad del deploy**: healthchecks, logs accesibles, rollback a versión anterior, secretos bien manejados.
- **Seguridad**: microVM o sandbox más fuerte por agente para clientes reales, egress restringido con proxy/allowlist.
- **Operación**: pagos reales, soporte, allowlist de Telegram por usuario, métricas de costo por agente, límites de uso.
- **Validación comercial**: el valor vs. "yo mismo corro OpenClaw en un VPS de $4" es ahorrarle el trabajo técnico al no técnico + soporte; validar disposición a pagar.
- **Escala**: Kubernetes/k3s/Nomad o microVM recién cuando haya muchos agentes o densificación; no sumar orquestación antes de tener usuarios.

## Próximos pasos (post-MVP)

1. Deploy real: implementar `TerraformProvisioner` (llamada a GitHub Actions `repository_dispatch` → `terraform apply`) detrás de la misma interfaz que el provisioner simulado; `DEPLOY_MODE=live`.
2. Imágenes Docker reales de cada harness + smoke test en CI y tags por versión exacta.
3. Gateway LiteLLM propio para créditos con límites por `org_id`/`agent_id` y facturación.
4. Pagos reales: Stripe / Lemon Squeezy / Mercado Pago (webhook → provisionamiento).
5. Migrar DB a Turso o Neon para producción; setear `APP_SECRET` fuerte.
6. Delegación OpenCode real (skill + wrapper con timeout y webhook de retorno).
7. Panel admin (ver todos los clientes, nodos, capacidad por servidor).
8. Enterprise: multi-agente por empresa, VPC dedicada, dashboard de gasto consolidado.

## Credenciales demo

- `demo@agentfactory.dev` / `demo1234` (seed). Cualquier registro nuevo también sirve.
- Deploy simulado: ~13 s (6 pasos × 2.2 s). Se avanza al consultar la API/página.


## Sesión 6 — Homelab + OpenClaw (dic-2026)

Decisiones (brainstorming con ChatGPT):
- **Tres entornos $0 separados**: `local-docker` (esta Mac M1, dev) · `homelab` (laptops/PCs Linux propias por SSH, testing real) · `gcp` (e2-micro, pruebas puntuales). `homelab` implementado en `src/lib/homelab.ts` (`DEPLOY_MODE=homelab`, `HOMELAB_SSH_HOST=linux`, `HOMELAB_DIR=/home/nelson/agent-factory`). Usa Docker/Compose del host remoto, volumen `./data`, túnel Cloudflare temporal para web UI, actions stop/start/restart/delete por SSH. Probado SSH contra `Nelson-laptop-Dell` (x86_64, 7.6 GB RAM, Docker 29.10 + Compose 5.8, usuario en grupo docker).
- **Persistencia**: compose generado ahora usa bind mount `./data:/data` (y `./workspaces:/workspaces`); se acabó el volumen nombrado. Migrar = copiar directorio del agente.
- **URL estable de webchat**: ruta `/dashboard/agents/<id>/webchat` redirige a `Agent.webUrl`; "Abrir webchat" usa esa ruta. Cambia el túnel en una migración sin cambiar la URL del cliente.
- **OpenClaw**: imagen `infra/docker/openclaw/` (base oficial `ghcr.io/openclaw/openclaw:2026.12.14`, entrypoint a `/data/.openclaw/openclaw.json`, gateway `:18789`, Telegram polling `dmPolicy: open` para dev, healthcheck Node). Soporte en local-docker/homelab/wizard (OpenClaw habilitado en ambos; GCP sigue solo PicoClaw/ZeroClaw). Agregado a matriz de `build-images.yml`.
- Probado end-to-end en `Nelson-laptop-Dell`: deploy OpenClaw por API → compose remoto, contenedor healthy (gateway :18789 bootea ~20-25s, ~1 GB RSS), Telegram polling `@neo121289_bot` conectado, webUrl trycloudflare + `/webchat` 307 a la URL, DELETE destruye contenedor+túnel+directorio. Fixes: OpenClaw corre como usuario `node` (uid 1000, dueño de `./data`), `allowFrom: ["*"]` con `dmPolicy: open`, cloudflared con `--protocol http2`. El túnel quedó registrado pero el hostname trycloudflare no resolvía DNS al momento de la prueba (demora/problema de Cloudflare, no del deploy); probar de nuevo.
- `.env` local quedó en `DEPLOY_MODE=homelab`, `HOMELAB_DIR=/home/nelson/agent-factory`. Imagen `agent-openclaw:2026.12.14` construida en la laptop (ghcr push falló con token de `gh` por scope `write:packages`; usar el workflow de Actions al pushear a main).
- Próximos: Hermes en homelab (4-8 GB), allowlist Telegram por usuario (OpenClaw hoy `dmPolicy: open`), named tunnel con dominio propio, backup de `./data`, flujo de migración homelab→Hetzner (copiar dir + compose + actualizar webUrl).

## Sesión 7 — Roles, cuenta y multi-usuario (dic-2026)

- `User.role` (`admin` | `user`, default `user`); `demo@agentfactory.dev` quedó admin (seed actualizado). `prisma db push` aplicado en `prisma/dev.db`.
- Gating por rol: `src/lib/roles.ts` + backend `POST /api/agents` rechaza 403 regiones de desarrollo (`local`, `homelab`, `gcp`) para `user`; el wizard (`role` prop) las muestra grises "solo admin" y Hetzner/Oracle siguen "próximamente".
- `/dashboard/account`: perfil (email, nombre, empresa, rol, créditos, plan/suscripción, facturas), editar datos, cambiar contraseña, borrar cuenta (primeor destruye agentes reales por región; requiere contraseña).
- `/dashboard/admin` (solo admin): lista usuarios con rol, agentes, créditos y alta; toggle admin/user (no podés quitarte admin a vos mismo). APIs `/api/admin/users` y `/api/account`.
- Pendiente: DB de producción (Turso/Neon), worker de deploy fuera de Vercel, billing real, límites/cuotas y admin sobre agentes de otros usuarios.

### Limitaciones conocidas de túneles (anotado dic-2026)

- `NGROK_DOMAIN` es un único dominio estático de la cuenta free: en homelab todos los agentes compartirían URL → solo sirve para pruebas con un agente a la vez. En producción: un subdominio por agente (ej. `elvis.agentfactory.dev`) con Cloudflare named tunnel por agente o reverse proxy propio (Caddy/Traefik) en el nodo + registros DNS, o Tailscale/otro.
- En GCP se usa `cloudflare/cloudflared` quick tunnel (`trycloudflare.com`, `--protocol http2`): URL random y DNS a veces tarda; también migrar a named tunnel/subdominio por agente en producción.
- La URL estable para el cliente es siempre `/dashboard/agents/<id>/webchat` (redirige a `Agent.webUrl`).

### GCP e2-micro con OpenClaw (dic-2026)

- OpenClaw habilitado en GCP (`gcpSupportedHarness`), puerto 18789 en loopback + túnel cloudflared, gateway token como pairing code. Startup script agrega swap 2 GB, `chown 1000 /opt/agent/data`, healthcheck OpenClaw tolerante.
- Tiempos reales en e2-micro (muy lento): apt + Docker ~6 min, pull+extracción imagen OpenClaw (~700 MB) ~9-13 min, boot del gateway ~5-10 min → total ~20-30 min. El timeout de espera era 10 min → subido a 35 min. Para pruebas más rápidas en GCP: imagen slim o machine_type e2-small; para venta real: Hetzner.


## Sesión 8 — Hermes Agent en homelab (dic-2026)

- Imagen `infra/docker/hermes/` sobre `nousresearch/hermes-agent:v1.0.6` + entrypoint a `/opt/data/config.yaml`; probada CLI (`chat -q` → `ok` vía OpenCode Go) y deploy real en homelab: contenedor `af-hermes-<id>` healthy, Telegram responde (probado por Nelson). Usa ~5 GB RAM del host (laptop 7.6 GB), arranque lento (~40-60s plugin scan + gateway).
- Compose: volumen `./data:/opt/data`, `HERMES_UID/GID=1000`, sin read_only/cap_drop, healthcheck `pgrep -f 'from hermes_cli.main import main'`, tag `1.0.6`. Habilitado solo en Homelab en wizard/backend. `TELEGRAM_HOME_CHANNEL` opcional para evitar aviso `/sethome`.
- GCP OpenClaw: prueba fallida (e2-micro 1 GB no aguanta; load 15, thrashing; timeout de deploy subido a 35 min y swap 2 GB igual no alcanza). Conclusión: OpenClaw en nube requiere e2-small/Hetzner; en GCP quedó habilitado por código pero no recomendado.
- Agregado `agent-hermes:1.0.6` a `build-images.yml`; falta push + correr workflow para publicar en GHCR.

## Backlog priorizado (pedido por Nelson, dic-2026)

- **ZeroClaw + OpenCode CLI (santo grial)**: construir la imagen `agent-opencode` (worker aislado con `sst/opencode`, `/workspaces`, timeout, solo diff/resumen) y conectarla a ZeroClaw como skill/herramienta de delegación de código. Recién después extender a PicoClaw/OpenClaw/Hermes. Hoy OpenCode solo existe como proveedor de modelos (Go/Zen); `opencodeEnabled` está forzado a false en local/homelab/GCP y `agent-opencode` nunca se construyó.
- Otros: Hetzner como proveedor de producción (terraform + provisioner), DB Turso/Neon + backend 24/7 fuera de Vercel, billing real, dashboards web para Hermes (con auth), named tunnel/dominio propio o subdominio por agente, allowlist de Telegram por usuario, STT para audios.

## Sesión 9 — Homelab multi-equipo y hosting del panel (dic-2026)

- Inventario completo de hardware y plan de pruebas en [`docs/HOMELAB.md`](./docs/HOMELAB.md): POCO X3 NFC (6 GB, Termux sin root), Moto G3 con Linux nativo (1 GB, root total), netbook 2 GB (Windows 10, apagada), otros Android viejos con Termux y laptop Dell (x86_64, Docker, apagada).
- Pruebas a hacer hoy: ZeroClaw/PicoClaw nativos en Termux (sin Docker), OpenCode CLI en POCO, Hermes en Termux (nativo o `proot-distro`), medir RAM en Moto G3; evaluar migración a VPS copiando `./data` + contrato de env.
- Hosting del panel: opción rápida Vercel + Turso (adapter libSQL), opción completa VPS chico con SQLite (incluye deploy real), túnel temporal ya probado.
- **`homelab-moto` implementado y probado**: región nueva "Moto G3 (postmarketOS · nativo)" en wizard; deploy ZeroClaw por SSH sin Docker (`src/lib/homelab-moto.ts`): binarios estáticos en `~/agent-factory/_cache` (ZeroClaw v0.9.1 aarch64 + cloudflared), scripts PID/nohup, entrada `run.sh` reutiliza `entrypoint.sh` (gateway en 127.0.0.1 + `ZEROCLAW_WEB_DIST_DIR`), túnel quick Cloudflare para webchat (`Agent.webUrl` se actualiza al reiniciar), pairing code, stop/start/restart/delete y destroy por nodo. Probado end-to-end: crear → provisioning → running, URL trycloudflare HTTP 200, webchat 307, stop/start, delete limpia y conserva cache (130 MB). Pendiente: servicio OpenRC al boot (requiere sudo) y soporte PicoClaw en Moto. Queda pendiente adapter para Termux/POCO.

## Sesión 10 — Producción: Vercel + Turso + worker en POCO (dic-2026)

- **Panel hosteado en Vercel** (`https://agenteya.vercel.app`, proyecto `agent-factory`): `next.config.ts` con `serverExternalPackages` para libsql y `outputFileTracingIncludes` para el wasm de Prisma (`engineType = "client"`).
- **DB en producción: Turso (libSQL)**. Prisma con `@prisma/adapter-libsql` + `driverAdapters` + `engineType = "client"` (WASM portable). `src/lib/db.ts` usa Turso si `TURSO_DATABASE_URL` está seteada; si no, SQLite local. `prisma/seed.ts` y `npm run db:seed` actualizados (carga `.env`). Schema pusheado a Turso (9 tablas).
- **Schema**: `User.role` admite `user | admin | demo`; `User.company` (opcional, indexado, vacío = usuario final / mismo company = grupo); `User.googleId` (OAuth); tabla `Job` (cola del worker).
- **Login con Google OAuth** (`/api/auth/google` + callback, botón "Continuar con Google" en login/register): crea/vincula usuario por email verificado; `ADMIN_EMAILS` promueve a admin. Cuenta real de Nelson: `nelsoncabrera06@gmail.com` (admin). Se borró `demo@agentfactory.dev`; queda solo `invitado@agentfactory.dev` (demo solo lectura) y el botón demo de `/login` usa esa cuenta.
- **Worker en el POCO** (`~/agent-factory-worker/`): `DEPLOY_MODE=worker` en Vercel → el panel encola `Job` (`deploy | action | destroy`) en Turso; el worker (Node en Termux, `TERMUX_LOCAL=1`, polling 15 s configurable con `WORKER_POLL_MS`) los ejecuta y actualiza agente/eventos. Código: `worker/worker.ts`, `worker/bootstrap.ts` (carga `.env`, cliente libSQL web por HTTP), `src/lib/jobs.ts`. Build con `npm run build:worker` (`.worker-dist/`). `start.sh`/`stop.sh`/`worker.log` en el POCO. En POCO corre local sin SSH; Moto/homelab por SSH (se configuró `~/.ssh/config` en el POCO con `Host moto` usando key `~/.ssh/pmos_moto` y `Host linux`).
- **Probado end-to-end desde Vercel**: deploy real de ZeroClaw y PicoClaw en el POCO y PicoClaw en Moto G3, respondiendo por Telegram/webchat. Túnel actual: `trycloudflare.com` temporal (redirige desde `/dashboard/agents/<id>/webchat`).
- **Pendientes anotados (no hechos)**:
  - **IDs cortos / slugs** por usuario y agente (`/dashboard/agents/3` o `/u/1/a/4`) — idea aprobada para futuro; conservar y **mostrar el `agentId` (cuid) en Detalles** si sale de la URL.
  - **Túnel Cloudflare named con dominio propio** por agente/nodo (reemplazar `trycloudflare` temporal); por ahora se deja el provisorio.
  - **Billing real** (próximo hito antes de salir a buscar clientes).
  - Worker autostart al reiniciar el POCO (`termux-services`/boot script); aprobación de navegadores OpenClaw en modo worker (hoy deshabilitada); limpieza del POCO (sesión aparte).

### Seguridad — deploy público a hardware de casa (anotado dic-2026, a pensar antes de abrir a clientes)

- Hoy las regiones POCO/Moto/Homelab/GCP/local son **solo admin** (`canUseProvider` → 403 para `user`); un usuario común no puede desplegar a nada. Mantener ese gating hasta tener billing/cuotas/auditoría.
- Riesgos a revisar: cuenta admin (2FA Google, `ADMIN_EMAILS` mínimo, sesiones revocables); worker confía en `Job` de Turso (quien tenga token de DB puede encolar → validar payload/región/rol, rotar token); mismo usuario Unix en POCO (agentes + worker comparten `u0_a252`: un agente comprometido puede leer `.env` con token Turso/`APP_SECRET` y `~/.ssh/pmos_moto` → pivote a DB/Moto; sandbox/allowlist Telegram/keys SSH con `from=`/`command=`/no keys al laptop); acceso a LAN desde agentes (`192.168.0.x`, firewall/segmentación); rate limiting en `/api/agents` y jobs; logs/auditoría del worker.


## Sesión 11 — Definiciones de billing y etapa 1 (dic-2026)

Decisiones acordadas con Nelson para la primera etapa (antes de cobrar):
- **Pagos: Paddle como Merchant of Record.** Nelson cobra como persona física (sin LLC ni monotributo; Paddle hace de vendedor legal, factura y maneja impuestos). Comisión ~5% + US$0.50. Stripe no se usa (no hay cuentas merchant locales en AR; Atlas implicaría LLC en EE.UU.). Alternativa futura: Polar (~4% + 40¢). Mercado Pago recién cuando haya volumen y monotributo.
- **Sin crédito de bienvenida.** El registro ya no regala $5. Los créditos de prueba los otorga un admin a dedo (con motivo y vencimiento, auditado en `LedgerEntry` tipo `grant`).
- **Tokens: nivel 0 = 100% BYOK.** El cliente trae su API key; si no tiene, el wizard muestra guía de 2 pasos + links a OpenRouter/DeepSeek (referidos configurables por `NEXT_PUBLIC_OPENROUTER_REF_URL` / `NEXT_PUBLIC_DEEPSEEK_REF_URL`). Créditos prepago con gateway quedan para futuro (nivel 1: OpenRouter provisioning API; nivel 2: LiteLLM/Vertex).
- **Cobro por agente** (suscripción mensual según `planTier`).

Implementado en esta sesión:
- Registro y login con Google ya no acreditan $5 ni crean `LedgerEntry`.
- Se eliminó el endpoint mock `POST /api/billing` y las recargas simuladas del panel; Facturación muestra saldo a favor, precios de planes, facturas y movimientos (con vencimiento de créditos de prueba).
- `LedgerEntry` suma `expiresAt` y `createdBy` (schema + SQLite local + Turso).
- Admin (`/dashboard/admin`): modal por usuario con "Crédito de prueba" (monto, motivo, vence en días, últimos otorgados); API `POST /api/admin/credits` (solo admin, valida montos, bloquea cuenta demo).
- Wizard: guía "¿No tenés API key?" con 2 pasos y link al proveedor (referido por env si está configurado).
- Pendiente inmediato: integración Paddle (checkout suscripción por agente + webhook + activar deploy tras pago), gate de suscripción vencida y enforcement de vencimiento de créditos de prueba.

## Sesión 12 — Billing Paddle sandbox completo (dic-2026)

Implementado y probado end-to-end en sandbox:
- `src/lib/paddle.ts` (API, firma webhook, cancelar suscripción), `POST /api/billing/checkout`, `POST /api/paddle/webhook` (firma `Paddle-Signature`, idempotencia con `PaddleEvent`), `POST /api/billing/subscription/cancel`.
- Schema: `Subscription`, `PaddleEvent`, `Invoice.externalId` (SQLite local + Turso). `Agent` puede quedar `pending_payment`; webhook `transaction.completed`/`subscription.activated` lo pasa a `queued` y crea factura pagada; `subscription.canceled` detiene el agente. Gate: `start`/`restart` de no-admin exige suscripción activa.
- UI: wizard redirige a checkout Paddle; detalle de agente muestra "Pago pendiente · Pagar y activar"; billing lista Suscripciones con modal "Editar" (Cancelar al vencer / Cancelar ahora con confirmación) y PaddleLoader (Paddle.js) para abrir overlay `?_ptxn=`; cuenta muestra suscripción real. En sandbox cualquier usuario logueado ve "Probar Lite/Pro/Power" (suscripción sin agente).
- Aprendizajes: `PADDLE_NOTIFICATION_SECRET` debe ser el completo (`pdl_ntfset_...`, 70 chars). Emails sandbox se redirigen al email de la cuenta Paddle; en live van al pagador. No vincular customer por email de cuenta: Paddle pide el email del pagador en checkout (atribución por `custom_data.userId`).
- Probado con admin y con `test@nelson.com` (pagador `elincorrectook@gmail.com`): suscripción + factura en Turso y cancelación sincronizada. Pendiente probar agente `pending_payment` → pago → deploy con usuario común (hoy bloqueado: regiones de producción solo-admin).

Próximos pasos:
1. **Paddle live:** KYC vendedor persona física, website approval (`agenteya.vercel.app`), producto/precios live, API key/client token live, destination live (secret completo), envs en Vercel, default payment link live.
2. **Legal:** páginas `/terms`, `/privacy`, `/refunds` + contacto y links en footer (Paddle suele pedirlas para aprobar).
3. **Deploy para usuarios comunes:** habilitar región/provisioner real (GCP multi-tenant o Hetzner).
4. **Orquestador de infra:** anotado en `agent-plan/todo-orquestador-infra.md` (tabla `Node`, mapeo agentId→nodo/contenedor, capacidad/costos). 1 VM con N contenedores; GCP dedicado por agente pierde plata en Pro/Power a precios actuales.
