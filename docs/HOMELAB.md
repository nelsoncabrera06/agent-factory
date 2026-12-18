# Homelab — inventario de hardware (dic-2026)

La "nube casera" no es solo la laptop Linux: es un conjunto de equipos heterogéneos.
Objetivo: usarlos como nodos de prueba / deploy real $0 de agentes, y como posible hosting del panel.

## Equipos

### Xiaomi POCO X3 NFC (candidato principal a server 24/7)
- SoC Snapdragon 732G, **6 GB RAM**, Android.
- **Termux, sin root**.
- Es el equipo más potente de los que pueden quedar prendidos todo el tiempo.
- Sin root → **no Docker / no contenedores**. Solo procesos nativos en Termux (`$PREFIX`).
- Candidatos: **ZeroClaw** (binario estático musl aarch64), **PicoClaw**, **OpenCode CLI** como worker de código.
- **Hermes**: probable pero a probar (Python tiene wheels manylinux, no Android/bionic → puede requerir compilar con `clang`/`rust` o usar `proot-distro` Ubuntu con glibc; Playwright/navegador headless descartado).
- Cuidados: `termux-wake-lock`, sacar optimización de batería de Termux, dejarlo enchufado; el rendimiento térmico sostenido es la duda a largo plazo.

### Motorola Moto G3 (Linux nativo, súper root)
- **1 GB RAM**.
- Ya no es Android: le cambiaron el SO a **Linux** (postmarketOS / Linux custom, root total).
- Interfaz gráfica propia hecha en C, sin extras.
- SSH en `~/.ssh/config` como `moto` (`192.168.0.109`, user `nelson`, key `~/.ssh/pmos_moto`).
- Candidatos: **PicoClaw** o **ZeroClaw** nativo y liviano (medir RAM real). Descartar OpenClaw, Hermes y OpenCode por RAM/CPU.

### Netbook vieja (guardada en el clóset)
- **2 GB RAM**, hoy Windows 10 (apagada).
- Idea: borrar Windows e instalar Linux liviano (Debian/Alpine) como nodo de agentes Lite.
- Descartada para Hermes/OpenClaw/OpenCode.

### Otros Android viejos guardados
- Similares al Moto G3, con Termux sin root.
- Reserva para más nodos ligeros (PicoClaw/ZeroClaw nativos).

### Laptop Linux (Dell, x86_64)
- ~7.6 GB RAM, Docker 29 + Compose 5.8. SSH `linux` (`192.168.0.222`).
- **Actualmente apagada.**
- Hoy es el único entorno del homelab que corrió OpenClaw y Hermes reales (contenedores).

## SSH configurado en la Mac (verificar mapeo con Nelson)

| Alias | Host | Puerto | User | Notas |
|---|---|---|---|---|
| `pepe` | 192.168.0.106 | 8022 | u0_a252 | Termux (¿cuál de los teléfonos?) |
| `redmi` | 192.168.0.37 | 8022 | u0_a500 | Termux |
| `motog1` | 192.168.0.6 | 8022 | u0_a101 | Termux |
| `tv` | 192.168.0.253 | 8022 | u0_a12 | Termux |
| `linux` | 192.168.0.222 | 22 | nelson | laptop Dell (apagada) |
| `moto` | 192.168.0.109 | 22 | nelson | Moto G3 Linux (key `pmos_moto`) |

Al momento de escribir esto (18-dic-2026) ninguno respondió: hay que prenderlos y levantar `sshd` en Termux (`pkg install openssh`; `sshd`; `whoami` para confirmar usuario).

## Preguntas a responder con pruebas

- ¿ZeroClaw corre nativo en Termux del POCO? (binario musl aarch64 + config.toml + canal Telegram + gateway)
- ¿OpenCode CLI corre en Termux y ZeroClaw lo puede invocar como skill de delegación de código?
- ¿Hermes corre en Termux (nativo o vía `proot-distro`)? ¿Sin navegador headless?
- ¿PicoClaw o ZeroClaw caben cómodos en los 1 GB del Moto G3 Linux?
- Migración Termux/Moto → VPS real: **no debería ser de cero** si se mantiene `./data` (memoria/sesiones/skills) + contrato de env; el target `homelab-moto` ya implementado mantiene ese layout.
- **Moto G3 implementado** (`src/lib/homelab-moto.ts`, región `homelab-moto`): ZeroClaw estático aarch64 + cloudflared en `~/agent-factory/_cache`, proceso `nohup` sin root, config vía `entrypoint.sh` modificado (host gateway 127.0.0.1 + `ZEROCLAW_WEB_DIST_DIR`), túnel quick Cloudflare para webchat, stop/start/restart/delete por PID. Probado end-to-end desde la API del panel (crear → running + webUrl 200 + pairing code → stop/start → delete). Pendiente: servicio OpenRC al boot (requiere sudo/root) y target Termux aparte.

## Integración con la app (pendiente)

- El modo `homelab` actual (`src/lib/homelab.ts`) asume SSH a un host Linux + **Docker Compose** + cloudflared. En Termux y Moto G3 no hay Docker.
- Patrón del adapter nativo ya implementado en `homelab-moto` (Moto G3). Para Termux (puerto 8022, `$PREFIX`): falta otro adapter con la misma idea (SSH + binario estático + nohup/termux-services + cloudflared + `./data`).

## Hosting del panel / front-end (ideas anotadas)

1. **Vercel + Turso (libSQL)** — camino documentado para producción: Next.js en Vercel, Prisma con `@prisma/adapter-libsql`, seed, envs. Sirve para ver la interfaz online con login/registro/wizard (deploy de agentes reales queda para un worker fuera de Vercel).
2. **VPS chico + SQLite** — mantiene todo como está (incluye SSH/deploys reales), cuesta ~€4/mes (Hetzner `cax11`). Más simple técnicamente a futuro.
3. **Túnel desde la Mac/homelab** — solo demo temporal (ya probado con `cloudflared tunnel --url http://localhost:3000`).
