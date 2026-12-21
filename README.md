# Agent Factory

AaaS ("agentes como servicio"): tu agente personal open source 24/7 en la nube, con el modelo que elijas (BYOK o créditos), desplegado en ~2 minutos. MVP full-stack local con deploy simulado + infraestructura real incluida para cuando llegue el primer cliente.

> Plan de trabajo y estado actual: [`plan.md`](./plan.md) · Arquitectura técnica: [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) · Guía de diseño: [`Design.md`](./Design.md)

## Probarlo local

```bash
npm install
npm run setup     # prisma generate + db push + seed (demo)
npm run dev       # http://localhost:3000
```

Requiere Node 20+.

**Cuenta demo:** `invitado@agentfactory.dev` / `demo1234` (botón demo en el login, solo lectura).

### Qué podés hacer

- Landing pública con harnesses, modelo, precios y FAQ.
- Registro/login propio (cookie `af_session`, contraseñas con scrypt).
- Elegir **un harness** (Hermes, OpenClaw, PicoClaw o ZeroClaw) en el wizard de 3 pasos, elegir proveedor y modelo (BYOK: Google, Anthropic, OpenAI, OpenRouter, OpenCode Go o Zen, DeepSeek — o pedir que sumemos otro), canal, región y desplegar.
- Ver el deploy en vivo (6 pasos, ~13 s en demo), logs, iniciar/detener/reiniciar/eliminar, cambiar modelo en caliente y descargar `docker-compose.yml` / `cloud-init` / `.env` / comando Terraform.
- Ver facturas, saldo de créditos (pagos con Paddle y recargas: próximamente) y abrir tickets de soporte o pedir proveedores nuevos.

## Estructura

```
prisma/                 schema + seed (SQLite)
src/app/                landing, auth, dashboard, API routes
src/lib/                catálogo, crypto, auth, provisioner demo, generador de config
src/components/         UI
infra/terraform/        Hetzner (producción) + Oracle Always Free (pruebas)
infra/docker/           reglas de imágenes por harness
infra/scripts/          render de archivos para el workflow
.github/workflows/      provision-agent (Terraform apply por agente)
docs/ARCHITECTURE.md    arquitectura, decisiones y ruta a producción
plan.md                 plan vivo del proyecto
```

## Deploy real (cuando haya cliente)

1. Crear las imágenes `agent-picoclaw`, `agent-zeroclaw`, `agent-openclaw`, `agent-hermes` (+ `agent-opencode`) según `infra/docker/README.md` y publicarlas en GHCR con tags exactos.
2. Configurar secrets en GitHub: `HCLOUD_TOKEN`, `OPERATOR_SSH_PUBLIC_KEY`.
3. Implementar el `LiveProvisioner` (dispara `provision.yml` y escucha el resultado) detrás de la misma interfaz que el demo.
4. Cambiar DB a Turso o Neon, setear un `APP_SECRET` fuerte y deployar el panel en Vercel.

Costos de referencia: Hetzner `cax11` ~€3.79/mes · Oracle Always Free $0 para pruebas (destruir con `terraform destroy`).
