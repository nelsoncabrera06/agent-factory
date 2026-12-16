# Design.md — guía de diseño de Agent Factory

Guía viva para mantener una UI profesional y coherente. **Leer antes de tocar cualquier pantalla.**

## Regla número uno: sin emojis como diseño

- **Prohibido usar emojis en la interfaz**: ni decorativos, ni en títulos, botones, estados vacíos, alerts, toasts, labels, ni en copy de producto. Nada de `🤖 👋 ✅ 🚀 ⚠️ 🇩🇪 🆓` ni similares. Queda "muy AI", poco profesional y además se renderiza distinto en cada sistema.
- **Reemplazos**:
  - Iconos: SVG inline con `stroke="currentColor"`, trazo 1.8–2.2, `aria-hidden`. Reusar los de `src/components/icons.tsx` (`CheckIcon`, `ArrowRightIcon`, `DownloadIcon`, `RefreshIcon`, `PlayIcon`, `StopIcon`, `AlertIcon`, `AgentIcon`). Si falta uno, se agrega ahí.
  - Banderas de países: no van. Usar el nombre de la región + nota ("Hetzner Falkenstein · Alemania").
  - Checkmarks decorativos: `CheckIcon`, no el carácter `✓`/`✔`.
  - Flechas de texto (`←`, `→`, `↗`): permitidas como tipografía en links y navegación; en botones con acción usar `ArrowRightIcon`/ícono.
  - Emojis en logs/eventos generados por el sistema: tampoco. Los estados se comunican con color + texto (`level: info | success | warn | error`).
- Excepción única: contenido escrito por el usuario (notas, tickets) no se sanitiza ni se prohíbe.

## Paleta y superficies

- Fondo base: `#06070d`. Paneles: `rgba(255,255,255,0.025)` con borde `rgba(255,255,255,0.08)` (clase `.card`).
- Acento primario: violeta→índigo (`#7c3aed` → `#4f46e5`) para CTAs, foco, selección. No usar el acento para todo: es jerarquía, no decoración.
- Semántica de estados: esmeralda = online/éxito, ámbar = en progreso/atención, rojo = error, zinc = neutro/detenido.
- Harnesses: cada uno tiene su color de badge (PicoClaw esmeralda, ZeroClaw naranja, OpenClaw celo, Hermes violeta).
- Sin gradientes de fondo estridentes ni sombras de colores múltiples. Un solo `glow` violeta en el hero.

## Tipografía y copy

- Tipografía del sistema (`ui-sans-serif`), títulos `font-semibold tracking-tight`, cuerpo `text-sm text-zinc-400`, labels `text-xs font-medium text-zinc-400`, IDs/comandos/código `font-mono text-xs`.
- Español rioplatense, directo y sin vueltas ("Elegí", "Pegá", "Desplegá"). Sin signos de admiración ni entusiasmo forzado.
- Botones: verbo + objeto ("Crear mi agente", "Desplegar Hermes", "Enviar solicitud"). Nunca "¡Vamos!" ni "Hacé magia".
- No narrar lo que se ve: labels cortos, sin subtítulos redundantes.
- Errores: qué pasó + qué hacer, en una línea ("La API key de Google suele empezar con \"AIza\". Revisala.").

## Componentes y patrones

- **Botones** (`.btn`): `btn-primary` (acción principal, una por vista), `btn-ghost` (secundaria), `btn-danger` (destructiva, pide confirmación). Tamaño normal `px-4 py-2.5`, compacto `px-2.5 py-1 text-xs` para acciones inline.
- **Inputs** (`.input`): borde sutil, foco violeta con ring de 3px. Selects nativos estilizados. Secretos siempre `type="password"` + aviso de cifrado, con botón de ojo (`EyeIcon`/`EyeOffIcon`) dentro del campo para mostrarlos y revisar lo pegado.
- **Una decisión por sección**: en el wizard, elegir proveedor, pegar la API key y elegir el modelo van en bloques separados y en ese orden (proveedor → API key → modelo). No mezclar credenciales con selección de modelo en la misma fila.
- **Cards**: `.card p-5` (o `p-6` en landings). Títulos de sección `text-base font-semibold text-white`.
- **Badges/estados**: pill `rounded-full border px-2.5 py-0.5 text-xs font-medium`. Online lleva punto esmeralda; en progreso, punto ámbar animado (`pulse-dot`).
- **Progreso de deploy**: barra + lista de pasos numerados; hecho = `CheckIcon`, actual = indicador pulsante, pendiente = número atenuado.
- **Empty states**: un icono SVG en contenedor `rounded-xl bg-violet-500/15`, título, una línea de explicación, un CTA. Sin emoji ni ilustraciones gigantes.
- **Sidebar**: 240px, activo con fondo `violet-500/15` y texto `violet-200`. En mobile, barra superior con menú desplegable.
- **Tablas**: header `text-xs text-zinc-500`, filas con borde inferior sutil, montos alineados a la derecha, `font-mono` para IDs/números.
- **Config/código**: bloque `pre` oscuro, `font-mono text-[12px]`, botón "Copiar" flotante arriba a la derecha, aviso ámbar cuando el contenido incluye secretos.
- **Wizard**: stepper numerado de 3 pasos, selección con borde violeta + ring. Secciones avanzadas ("Ver más proveedores") colapsadas por defecto.
- **Landing**: una idea por sección, máx. 6–8 secciones, contraste claro de jerarquía, sin carruseles ni animaciones llamativas.

## Accesibilidad y calidad

- Contraste mínimo AA sobre fondo oscuro: texto principal `zinc-100`, secundario `zinc-400` (nunca `zinc-600` para texto informativo).
- Todo control clickeable debe ser `<button>` o `<Link>` con texto visible; iconos decorativos con `aria-hidden`.
- Estado de foco visible (ring violeta) en inputs y botones.
- Textos de botones en estado de carga: "Desplegando…", "Guardando…", "Enviando…". Nunca dejar el botón sin feedback.
- Nada de `alert()`/`confirm()` estéticos: los errores van inline en la vista (el `confirm` nativo solo para confirmar borrado).
- Responsive: mobile-first en el panel; sidebar colapsa a menú; grids pasan a 1 columna por debajo de `sm`.

## Checklist antes de dar una pantalla por terminada

1. `grep` de emojis en `src/` no devuelve nada en UI ni copy.
2. No hay `✓`, `✔`, 🚀, 👋, ✅, ⚠️, banderas ni iconos emoji sueltos.
3. Una sola acción primaria por vista; estados de carga y error contemplados.
4. Copy en español rioplatense, sin redundancia.
5. Responsive verificado en 375px y 1280px.
