import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { HARNESS_LIST, PROVIDER_LIST, formatMoney } from "@/lib/catalog";
import { Logo } from "@/components/logo";
import { CheckIcon } from "@/components/icons";
import { DemoButton } from "@/components/demo-button";

export const dynamic = "force-dynamic";

const FAQ = [
  {
    q: "¿Qué es Agent Factory exactamente?",
    a: "Un servicio para tener tu propio agente de IA corriendo 24/7 sin tocar una terminal. Vos elegís el motor open source (PicoClaw, ZeroClaw, OpenClaw o Hermes), el modelo (Google, Anthropic, OpenAI, OpenRouter, OpenCode o DeepSeek) y el canal (Telegram, WhatsApp, Discord). Nosotros levantamos el servidor, lo aseguramos y lo mantenemos.",
  },
  {
    q: "¿Necesito saber programar o tener una API key?",
    a: "No. Necesitás una API key de algún proveedor (Google, Anthropic, OpenAI, OpenRouter, OpenCode o DeepSeek), pero no tenés que saber programar: la pegás en el wizard y listo. Estamos trabajando para sumar créditos prepagos y que también puedas arrancar sin key.",
  },
  {
    q: "¿El precio incluye el consumo de los modelos?",
    a: "No, y es a propósito: el plan cubre la infraestructura y el soporte. El consumo del modelo lo pagás directo al proveedor con tu API key (BYOK), sin comisión nuestra. Más adelante vamos a sumar créditos prepagos con recargo y corte automático; mientras tanto, nunca vas a recibir una factura sorpresa.",
  },
  {
    q: "¿Puedo elegir más de un harness para el mismo agente?",
    a: "Cada agente corre un solo harness en su propio contenedor y volumen de datos aislado. Si querés probar otro, creás un segundo agente y elegís otro motor.",
  },
  {
    q: "¿Qué pasa si el agente se rompe al modificarse?",
    a: "No puede modificarse: el código corre sobre un sistema de archivos de solo lectura. Sólo su carpeta /data es escribible, y las skills están versionadas en git con rollback automático. Las actualizaciones se hacen reemplazando la imagen por una nueva versión testeada, no editando archivos adentro.",
  },
  {
    q: "¿Puede programar o cambiar código por mí?",
    a: "En planes Pro y Power, sí: el agente delega tareas de código a un worker OpenCode aislado que trabaja en su propio workspace y devuelve sólo el resumen final.",
  },
  {
    q: "¿Puedo cancelar cuando quiera?",
    a: "Sí, es mensual sin permanencia. Podés exportar tu configuración (docker-compose, .env y cloud-init) desde el panel y llevarte tu agente a donde quieras.",
  },
];

export default async function LandingPage() {
  const user = await getCurrentUser();
  const ctaHref = user ? "/dashboard" : "/register";
  const ctaLabel = user ? "Ir a mi panel" : "Crear mi agente";

  return (
    <div className="min-h-screen bg-[#06070d] text-zinc-200">
      {/* NAV */}
      <header className="sticky top-0 z-40 border-b border-white/5 bg-[#06070d]/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Logo />
          <nav className="hidden items-center gap-7 text-sm text-zinc-400 md:flex">
            <a href="#harnesses" className="hover:text-white transition">Harnesses</a>
            <a href="#modelos" className="hover:text-white transition">Modelos</a>
            <a href="#como-funciona" className="hover:text-white transition">Cómo funciona</a>
            <a href="#precios" className="hover:text-white transition">Precios</a>
            <a href="#seguridad" className="hover:text-white transition">Seguridad</a>
          </nav>
          <div className="flex items-center gap-2">
            <DemoButton />
            <Link href="/login" className="btn btn-ghost">Ingresar</Link>
            {user ? (
              <Link href="/dashboard" className="btn btn-primary">Ir a mi panel</Link>
            ) : (
              <Link href="/register" className="btn btn-primary">Crear mi agente</Link>
            )}
          </div>
        </div>
      </header>

      {/* HERO */}
      <section className="bg-grid relative overflow-hidden border-b border-white/5">
        <div className="mx-auto grid max-w-6xl gap-12 px-5 py-20 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:py-28">
          <div>
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-xs font-medium text-violet-300">
              <span className="h-1.5 w-1.5 rounded-full bg-violet-400 pulse-dot" />
              AaaS · Agentes open source 24/7 con soporte humano
            </div>
            <h1 className="text-4xl font-semibold tracking-tight text-white sm:text-5xl lg:text-[3.4rem] lg:leading-[1.08]">
              Tu agente personal 24/7,
              <br />
              con <span className="bg-gradient-to-r from-violet-400 to-indigo-300 bg-clip-text text-transparent">el modelo que elijas</span>.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-zinc-400 sm:text-lg">
              Como Grok o Muse, pero abierto: elegís el motor (PicoClaw, ZeroClaw, OpenClaw o Hermes) y el cerebro
              (Google, Anthropic, OpenAI, OpenRouter, OpenCode, DeepSeek…). Nosotros lo desplegamos, lo
              aseguramos y te damos soporte humano.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href={ctaHref} className="btn btn-primary px-6 py-3 text-[15px]">
                {ctaLabel} <span aria-hidden>→</span>
              </Link>
              <a href="#precios" className="btn btn-ghost px-5 py-3 text-[15px]">Ver precios</a>
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-zinc-500">
              <li className="flex items-center gap-2"><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> Online en ~2 minutos</li>
              <li className="flex items-center gap-2"><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> BYOK: traé tu API key</li>
              <li className="flex items-center gap-2"><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> Runtime read-only con rollback</li>
            </ul>
          </div>

          {/* Fake terminal */}
          <div className="glow card overflow-hidden bg-[#0a0c16]/90">
            <div className="flex items-center gap-2 border-b border-white/5 px-4 py-3">
              <span className="h-2.5 w-2.5 rounded-full bg-red-400/70" />
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400/70" />
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/70" />
              <span className="ml-2 font-mono text-xs text-zinc-500">agent-factory — deploy</span>
            </div>
            <div className="space-y-2.5 p-5 font-mono text-[13px] leading-relaxed">
              <p className="text-zinc-500">$ af deploy hermes --model claude-sonnet --channel telegram</p>
              <p className="text-zinc-300"><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> Reservando servidor en Hetzner Falkenstein…</p>
              <p className="text-zinc-300"><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> Cloud-init: Docker, firewall y runtime read-only</p>
              <p className="text-zinc-300"><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> Descargando agent-hermes:latest + worker OpenCode</p>
              <p className="text-zinc-300"><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> Inyectando modelo y canal…</p>
              <p className="text-emerald-300"><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> Healthcheck OK — agente online</p>
              <div className="mt-4 rounded-xl border border-white/5 bg-white/[0.03] p-3.5 font-sans text-sm text-zinc-300">
                <span className="text-zinc-500">Telegram · Hermes</span>
                <p className="mt-1">Listo, ya registré los 3 gastos de ayer y armé el resumen semanal. ¿Lo mando al grupo?</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* HARNESSES */}
      <section id="harnesses" className="mx-auto max-w-6xl px-5 py-20">
        <div className="max-w-2xl">
          <p className="text-sm font-medium uppercase tracking-widest text-violet-400">Un agente, un motor</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">Elegí el harness. El cerebro lo ponés vos.</h2>
          <p className="mt-4 text-zinc-400">
            Cada agente corre un solo harness, en su propio contenedor y con su propio volumen de datos aislado.
            Podés tener varios agentes con motores distintos y verlos todos bajo una misma factura.
          </p>
        </div>
        <div className="mt-10 grid gap-5 md:grid-cols-2">
          {HARNESS_LIST.map((h) => (
            <div key={h.id} className={`card relative flex flex-col p-6 ${h.id === "hermes" ? "border-violet-500/30 bg-violet-500/[0.04]" : ""}`}>
              {h.badge && (
                <span className={`absolute right-5 top-5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${h.id === "hermes" ? "bg-violet-500/20 text-violet-200" : "bg-white/10 text-zinc-200"}`}>
                  {h.badge}
                </span>
              )}
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-semibold text-white">{h.name}</h3>
                <span className="font-mono text-xs text-zinc-500">{h.language}</span>
              </div>
              <p className="mt-1 text-sm font-medium text-zinc-300">{h.tagline}</p>
              <p className="mt-3 text-sm leading-relaxed text-zinc-400">{h.description}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {h.highlights.map((x) => (
                  <span key={x} className="rounded-md border border-white/8 bg-white/[0.03] px-2 py-0.5 text-xs text-zinc-400">{x}</span>
                ))}
              </div>
              <div className="mt-6 flex items-center justify-between border-t border-white/5 pt-4 text-sm">
                <span className="text-zinc-500">RAM <span className="text-zinc-300">{h.ram}</span></span>
                <span className="text-zinc-400">
                  Desde <span className="font-semibold text-white">{formatMoney(h.priceCents)}</span>/mes
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* MODELOS */}
      <section id="modelos" className="border-y border-white/5 bg-white/[0.015]">
        <div className="mx-auto grid max-w-6xl gap-12 px-5 py-20 lg:grid-cols-[0.95fr_1.05fr] lg:items-center">
          <div>
            <p className="text-sm font-medium uppercase tracking-widest text-violet-400">Agnóstico al modelo</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">Traé tu clave. Nada de lock-in.</h2>
            <p className="mt-4 text-zinc-400">
              Nosotros cobramos el plan y el soporte. El modelo lo pagás aparte, directo al proveedor y con tu propia API key
              (BYOK): sin comisión sobre tokens. Los créditos prepagos para arrancar sin key están en camino.
            </p>
            <div className="mt-7 grid gap-4 sm:grid-cols-2">
              <div className="card p-4">
                <p className="text-sm font-semibold text-white">BYOK</p>
                <p className="mt-1 text-sm text-zinc-400">Pegás tu API key de Google, Anthropic, OpenAI, OpenRouter, OpenCode o DeepSeek. Sin comisión sobre tokens.</p>
              </div>
              <div className="card p-4">
                <p className="text-sm font-semibold text-white">Créditos prepagos <span className="ml-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">próximamente</span></p>
                <p className="mt-1 text-sm text-zinc-400">Estamos armando el gateway para que pagues tokens desde el panel, con corte automático al llegar a cero. Por ahora, 100% BYOK.</p>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {PROVIDER_LIST.map((p) => (
              <div key={p.id} className="card flex items-center justify-between gap-2 p-4">
                <span className="text-sm font-medium text-zinc-200">{p.name}</span>
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${p.kind === "credits" ? "bg-emerald-500/15 text-emerald-300" : "bg-white/8 text-zinc-400"}`}>
                  byok
                </span>
              </div>
            ))}
            <div className="card col-span-2 p-4 sm:col-span-1">
              <p className="text-sm font-medium text-zinc-300">+ cualquier modelo de OpenRouter u OpenCode</p>
              <p className="mt-1 text-xs text-zinc-500">Cambiás de modelo desde el panel sin reinstalar nada.</p>
            </div>
          </div>
        </div>
      </section>

      {/* CÓMO FUNCIONA */}
      <section id="como-funciona" className="mx-auto max-w-6xl px-5 py-20">
        <div className="max-w-2xl">
          <p className="text-sm font-medium uppercase tracking-widest text-violet-400">Cómo funciona</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">Del pago al bot respondiendo en ~2 minutos.</h2>
        </div>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {[
            { n: "01", t: "Elegí tu agente", d: "Harness, modelo, canal y región. El wizard te muestra el costo mensual antes de confirmar." },
            { n: "02", t: "Desplegamos por vos", d: "Terraform levanta un servidor con Docker y cloud-init. El agente corre aislado, con runtime de solo lectura y volumen /data propio." },
            { n: "03", t: "Conectalo y usalo", d: "Pegás el token de Telegram o WhatsApp y ya está. Desde el panel lo reiniciás, cambiás el modelo, ves logs y pedís soporte." },
          ].map((s) => (
            <div key={s.n} className="card p-6">
              <span className="font-mono text-sm text-violet-400">{s.n}</span>
              <h3 className="mt-3 text-lg font-semibold text-white">{s.t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">{s.d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* PRECIOS */}
      <section id="precios" className="border-y border-white/5 bg-white/[0.015]">
        <div className="mx-auto max-w-6xl px-5 py-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-medium uppercase tracking-widest text-violet-400">Precios simples</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">Elegí el motor. El modelo lo decidís vos.</h2>
            <p className="mt-4 text-zinc-400">Mensual, sin permanencia. Tokens aparte: BYOK con tu API key, sin comisión (créditos prepagos, próximamente).</p>
          </div>
          <div className="mt-12 grid gap-5 lg:grid-cols-3">
            <div className="card flex flex-col p-6">
              <p className="text-sm font-semibold text-emerald-300">Lite</p>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-4xl font-semibold text-white">$12</span>
                <span className="text-zinc-500">– $15 / mes</span>
              </div>
              <p className="mt-2 text-sm text-zinc-400">Para automatizaciones livianas 24/7.</p>
              <ul className="mt-6 space-y-2.5 text-sm text-zinc-300">
                <li><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> PicoClaw ($12) o ZeroClaw ($15)</li>
                <li><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> 1 vCPU · 512 MB · 10 GB</li>
                <li><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> Telegram / Discord / WhatsApp</li>
                <li><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> BYOK con tu API key, sin comisión</li>
                <li><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> Soporte humano por ticket</li>
              </ul>
              <Link href={ctaHref} className="btn btn-ghost mt-7">Empezar con Lite</Link>
            </div>
            <div className="card relative flex flex-col border-violet-500/40 bg-gradient-to-b from-violet-500/[0.09] to-transparent p-6">
              <span className="absolute right-5 top-5 rounded-full bg-violet-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-violet-200">Más popular</span>
              <p className="text-sm font-semibold text-sky-300">Pro</p>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-4xl font-semibold text-white">$24</span>
                <span className="text-zinc-500">/ mes</span>
              </div>
              <p className="mt-2 text-sm text-zinc-400">El ecosistema completo de OpenClaw.</p>
              <ul className="mt-6 space-y-2.5 text-sm text-zinc-300">
                <li><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> OpenClaw (TypeScript)</li>
                <li><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> 2 vCPU · 2 GB RAM · 20 GB</li>
                <li><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> WhatsApp, Telegram, Discord, Slack</li>
                <li><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> Delegación de código a OpenCode</li>
                <li><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> Runtime read-only + rollback</li>
              </ul>
              <Link href={ctaHref} className="btn btn-primary mt-7">Empezar con Pro</Link>
            </div>
            <div className="card flex flex-col border-violet-500/25 p-6">
              <p className="text-sm font-semibold text-violet-300">Power</p>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-4xl font-semibold text-white">$39</span>
                <span className="text-zinc-500">/ mes</span>
              </div>
              <p className="mt-2 text-sm text-zinc-400">Hermes: memoria que aprende y subagentes.</p>
              <ul className="mt-6 space-y-2.5 text-sm text-zinc-300">
                <li><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> Hermes Agent (Python) — la estrella</li>
                <li><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> 2 vCPU · 4 GB RAM · 40 GB</li>
                <li><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> Memoria persistente y skills propias</li>
                <li><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> Navegador headless (Playwright)</li>
                <li><CheckIcon className="inline h-4 w-4 text-emerald-400 align-[-3px]" /> Worker OpenCode incluido</li>
              </ul>
              <Link href={ctaHref} className="btn btn-ghost mt-7">Empezar con Power</Link>
            </div>
          </div>

          <div className="card mt-6 flex flex-col items-start justify-between gap-4 border-white/10 bg-gradient-to-r from-violet-500/[0.08] to-transparent p-6 md:flex-row md:items-center">
            <div>
              <p className="text-sm font-semibold text-white">Enterprise · Equipos de agentes</p>
              <p className="mt-1 max-w-2xl text-sm text-zinc-400">
                Varios agentes por rol (soporte, ventas, operaciones) con cualquier harness, gasto centralizado por área,
                topes presupuestarios y una sola factura mensual. Entorno dedicado y soporte prioritario.
              </p>
            </div>
            <a href="mailto:hola@agentfactory.dev" className="btn btn-ghost shrink-0">Hablar con ventas</a>
          </div>
          <p className="mt-5 text-center text-xs text-zinc-500">
            Los precios no incluyen el consumo de tokens del modelo. Hoy es 100% BYOK: pagás directo al proveedor con tu API key y nosotros no cobramos comisión. Los créditos prepagos con recargo están en camino.
          </p>
        </div>
      </section>

      {/* SEGURIDAD */}
      <section id="seguridad" className="mx-auto max-w-6xl px-5 py-20">
        <div className="max-w-2xl">
          <p className="text-sm font-medium uppercase tracking-widest text-violet-400">Seguridad desde el día uno</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">Tu agente no puede romperse a sí mismo.</h2>
          <p className="mt-4 text-zinc-400">
            El problema clásico de los agentes que se auto-modifican y quedan caídos: acá el runtime está sellado.
          </p>
        </div>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { t: "Runtime read-only", d: "El código del agente vive en la imagen Docker montada como solo lectura. No hay forma de que edite su propio núcleo." },
            { t: "Volumen /data aislado", d: "Memoria, sesiones y credenciales viven en un volumen propio del cliente. Cada agente tiene su propio contenedor y su propio disco de datos." },
            { t: "Skills versionadas", d: "Todo lo extensible vive en /data/skills, versionado con git. Si algo falla, se revierte automáticamente." },
            { t: "Actualizaciones sin drama", d: "Actualizar es reemplazar el contenedor por una imagen nueva ya testeada. Si falla, volvés a la anterior en segundos." },
          ].map((b) => (
            <div key={b.t} className="card p-5">
              <div className="mb-3 flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/15 text-violet-300">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z" /></svg>
              </div>
              <h3 className="text-sm font-semibold text-white">{b.t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">{b.d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section className="border-t border-white/5 bg-white/[0.015]">
        <div className="mx-auto max-w-3xl px-5 py-20">
          <h2 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">Preguntas frecuentes</h2>
          <div className="mt-8 space-y-3">
            {FAQ.map((f) => (
              <details key={f.q} className="card group px-5 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-medium text-zinc-100">
                  {f.q}
                  <span className="text-zinc-500 transition group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 text-sm leading-relaxed text-zinc-400">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA FINAL */}
      <section className="relative overflow-hidden border-t border-white/5">
        <div className="bg-grid">
          <div className="mx-auto max-w-3xl px-5 py-20 text-center">
            <h2 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">Tu agente, tus reglas, tus modelos.</h2>
            <p className="mx-auto mt-4 max-w-xl text-zinc-400">
              Creá tu cuenta, elegí el harness y mirá cómo se despliega en tiempo real. Sin tarjeta para probar.
            </p>
            <Link href={ctaHref} className="btn btn-primary mt-8 px-7 py-3 text-[15px]">
              {ctaLabel} <span aria-hidden>→</span>
            </Link>
            {!user && (
              <p className="mt-4 text-xs text-zinc-500">
                Demo: <span className="font-mono text-zinc-400">demo@agentfactory.dev</span> / <span className="font-mono text-zinc-400">demo1234</span>
              </p>
            )}
          </div>
        </div>
      </section>

      <footer className="border-t border-white/5">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 py-8 text-sm text-zinc-500 sm:flex-row">
          <Logo />
          <p>Harnesses open source (MIT/Apache) · Hecho para ser dueño de tu agente.</p>
        </div>
      </footer>
    </div>
  );
}
