"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CHANNELS,
  DEPLOY_STEPS,
  HARNESSES,
  PLANS,
  PROVIDERS,
  REGIONS,
  STEP_MS,
  formatMoney,
  type ChannelId,
  type HarnessId,
} from "@/lib/catalog";
import { HarnessPill, StatusBadge } from "./status-badge";
import { AlertIcon, CheckIcon, DownloadIcon, PlayIcon, RefreshIcon, StopIcon } from "./icons";

export interface AgentDetailData {
  id: string;
  name: string;
  harness: string;
  planTier: string;
  status: string;
  modelProvider: string;
  modelId: string;
  channel: string;
  region: string;
  serverType: string;
  imageTag: string;
  monthlyPriceCents: number;
  opencodeEnabled: boolean;
  webLauncher: boolean;
  webPort: number | null;
  publicIp: string | null;
  webUrl: string | null;
  pairingCode: string | null;
  deployStep?: number;
  notes: string | null;
  apiKeyHint: string | null;
  deployStartedAt: string;
  createdAt: string;
}

export interface AgentEventData {
  id: string;
  level: string;
  message: string;
  createdAt: string;
}

interface ConfigBundle {
  dockerCompose: string;
  envFile: string;
  cloudInit: string;
  terraformCmd: string;
  agentRunCmd: string;
}

const TABS = [
  { id: "compose", label: "docker-compose.yml" },
  { id: "env", label: ".env" },
  { id: "cloudinit", label: "cloud-init" },
  { id: "terraform", label: "Terraform" },
  { id: "opencode", label: "OpenCode (delegación)" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function AgentDetail({
  initialAgent,
  initialEvents,
  initialPairingCode = null,
  readOnly = false,
}: {
  initialAgent: AgentDetailData;
  initialEvents: AgentEventData[];
  initialPairingCode?: string | null;
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [agent, setAgent] = useState(initialAgent);
  const [events, setEvents] = useState(initialEvents);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [tab, setTab] = useState<TabId>("compose");
  const [config, setConfig] = useState<ConfigBundle | null>(null);
  const [configLoading, setConfigLoading] = useState(false);
  const [copied, setCopied] = useState("");
  const [selectedModel, setSelectedModel] = useState(initialAgent.modelId);
  const [savingModel, setSavingModel] = useState(false);
  const [pairingCode, setPairingCode] = useState<string | null>(initialPairingCode ?? initialAgent.pairingCode ?? null);
  const [pendingDevices, setPendingDevices] = useState<
    { requestId: string; clientId?: string; platform?: string; remoteIp?: string }[]
  >([]);
  const [approvingDevice, setApprovingDevice] = useState("");
  const [payBusy, setPayBusy] = useState(false);

  useEffect(() => {
    if (agent.pairingCode) setPairingCode(agent.pairingCode);
  }, [agent.pairingCode]);
  const logRef = useRef<HTMLDivElement>(null);

  const harness = HARNESSES[agent.harness as HarnessId] ?? HARNESSES.picoclaw;
  const provider = PROVIDERS[agent.modelProvider];
  const channel = CHANNELS[agent.channel as ChannelId] ?? CHANNELS.none;
  const region = REGIONS.find((r) => r.id === agent.region);
  const steps = DEPLOY_STEPS[agent.harness as HarnessId] ?? DEPLOY_STEPS.picoclaw;
  const pending = agent.status === "queued" || agent.status === "provisioning";

  const isNativeSsh = region?.provider === "homelab";
  const elapsed = Math.max(0, Date.now() - new Date(agent.deployStartedAt).getTime());
  const percent =
    agent.status === "running" || agent.status === "stopped"
      ? 100
      : Math.min(97, Math.max(3, Math.round((elapsed / (steps.length * STEP_MS)) * 100)));
  const isTermux = region?.id === "homelab-termux";
  const nativeTermuxSteps =
    agent.harness === "hermes"
      ? [
          "Conectando por SSH y preparando carpeta en Termux",
          "Generando configuración aislada (config.yaml / .env / scripts)",
          "Instalando/verificando Hermes Agent (APT oficial)",
          "Arrancando gateway en background y esperando proceso",
          "Verificando respuesta real del modelo",
          "Agente online y listo",
        ]
      : [
          "Conectando por SSH y preparando carpeta en Termux",
          "Generando configuración aislada (.env / entrypoint / scripts)",
          "Instalando/verificando runtime del harness",
          "Arrancando gateway nativo en background",
          "Healthcheck /health OK",
          "Levantando túnel Cloudflare y verificando la Web UI",
        ];
  const displaySteps = isTermux ? nativeTermuxSteps : steps;
  const completedSteps =
    agent.status === "running" || agent.status === "stopped"
      ? displaySteps.length
      : isTermux
        ? Math.max(0, Math.min(displaySteps.length, agent.deployStep ?? 0))
        : Math.max(0, Math.min(steps.length - 1, Math.floor(elapsed / STEP_MS)));
  const lastEvent = events.length > 0 ? events[events.length - 1] : null;

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/agents/${agent.id}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setAgent((prev) => ({ ...prev, ...data.agent }));
    setEvents(data.events);
    if (data.agent.status !== "queued" && data.agent.status !== "provisioning") {
      router.refresh();
    }
  }, [agent.id, router]);

  const waitPay = agent.status === "pending_payment";
  useEffect(() => {
    if (!pending && !waitPay) return;
    const t = setInterval(refresh, pending ? 1000 : 4000);
    return () => clearInterval(t);
  }, [pending, waitPay, refresh]);

  // OpenClaw: escanear navegadores esperando aprobación mientras el agente corre.
  useEffect(() => {
    if (readOnly || agent.harness !== "openclaw" || agent.status !== "running") {
      setPendingDevices([]);
      return;
    }
    let cancel = false;
    const load = async () => {
      if (document.hidden) return;
      const res = await fetch(`/api/agents/${agent.id}/devices`, { cache: "no-store" }).catch(() => null);
      if (!res || !res.ok) return;
      const data = await res.json().catch(() => null);
      if (!cancel && Array.isArray(data?.pending)) setPendingDevices(data.pending);
    };
    void load();
    // Cada `devices list` levanta un CLI Node de OpenClaw (~100 MB): polling espaciado.
    const t = setInterval(load, 20_000);
    window.addEventListener("focus", load);
    return () => {
      cancel = true;
      clearInterval(t);
      window.removeEventListener("focus", load);
    };
  }, [agent.id, agent.harness, agent.status]);

  async function approveDevice(requestId: string) {
    setError("");
    setApprovingDevice(requestId);
    try {
      const res = await fetch(`/api/agents/${agent.id}/devices`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "No se pudo aprobar el navegador");
        return;
      }
      setPendingDevices((prev) => prev.filter((d) => d.requestId !== requestId));
    } finally {
      setApprovingDevice("");
    }
  }

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [events.length]);

  useEffect(() => {
    let cancel = false;
    setConfigLoading(true);
    fetch(`/api/agents/${agent.id}/config`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancel && d) setConfig(d);
      })
      .catch(() => {})
      .finally(() => !cancel && setConfigLoading(false));
    return () => {
      cancel = true;
    };
  }, [agent.id]);

  async function act(action: "start" | "stop" | "restart") {
    if (readOnly) return;
    setError("");
    setBusy(action);
    try {
      const res = await fetch(`/api/agents/${agent.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "No se pudo ejecutar la acción");
        return;
      }
      await refresh();
    } finally {
      setBusy("");
    }
  }

  async function pay() {
    if (readOnly) return;
    setError("");
    setPayBusy(true);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId: agent.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setError(data.error ?? "No se pudo iniciar el pago");
        setPayBusy(false);
        return;
      }
      window.location.href = data.url as string;
    } catch {
      setError("No se pudo conectar con el servidor");
      setPayBusy(false);
    }
  }

  async function remove() {
    if (readOnly) return;
    if (!window.confirm(`¿Eliminar "${agent.name}"? Se borra el servidor y el volumen /data. No se puede deshacer.`)) return;
    setError("");
    setBusy("delete");
    try {
      const res = await fetch(`/api/agents/${agent.id}`, { method: "DELETE" });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.error ?? "No se pudo eliminar");
        setBusy("");
        return;
      }
      router.push("/dashboard/agents");
      router.refresh();
    } finally {
      setBusy("");
    }
  }

  async function saveModel() {
    if (readOnly || selectedModel === agent.modelId) return;
    setError("");
    setSavingModel(true);
    try {
      const res = await fetch(`/api/agents/${agent.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelId: selectedModel }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "No se pudo cambiar el modelo");
        return;
      }
      setAgent((prev) => ({ ...prev, modelId: data.agent.modelId }));
      await refresh();
    } finally {
      setSavingModel(false);
    }
  }

  async function copy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      /* ignore */
    }
  }

  const configText = config
    ? {
        compose: config.dockerCompose,
        env: config.envFile,
        cloudinit: config.cloudInit,
        terraform: config.terraformCmd,
        opencode: config.agentRunCmd,
      }[tab]
    : "";

  return (
    <div className="space-y-6">
      <div>
        <Link href="/dashboard/agents" className="text-sm text-zinc-500 hover:text-zinc-300">← Agentes</Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight text-white">{agent.name}</h1>
              <StatusBadge status={agent.status} pulse />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <HarnessPill harness={agent.harness} />
              <span className="rounded-full border border-white/8 bg-white/[0.03] px-2.5 py-0.5 text-xs text-zinc-400">
                {provider?.name ?? agent.modelProvider} · <span className="font-mono text-[11px]">{agent.modelId}</span>
              </span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {agent.status === "running" && (agent.webUrl || (agent.webLauncher && agent.webPort)) && (
              <a
                className="btn btn-primary"
                href={agent.webUrl ? `/dashboard/agents/${agent.id}/webchat` : `http://localhost:${agent.webPort}/`}
                target="_blank"
                rel="noreferrer"
              >
                Abrir webchat ↗
              </a>
            )}
            {agent.status === "running" && !readOnly && (
              <>
                <button className="btn btn-ghost" onClick={() => act("restart")} disabled={!!busy}>
                  <RefreshIcon className="h-4 w-4" />
                  {busy === "restart" ? "Reiniciando…" : "Reiniciar"}
                </button>
                <button className="btn btn-ghost" onClick={() => act("stop")} disabled={!!busy}>
                  <StopIcon className="h-4 w-4" />
                  {busy === "stop" ? "Deteniendo…" : "Detener"}
                </button>
              </>
            )}
            {agent.status === "stopped" && !readOnly && (
              <>
                <button className="btn btn-primary" onClick={() => act("start")} disabled={!!busy}>
                  <PlayIcon className="h-4 w-4" />
                  {busy === "start" ? "Iniciando…" : "Iniciar"}
                </button>
                <button className="btn btn-ghost" onClick={() => act("restart")} disabled={!!busy}>
                  <RefreshIcon className="h-4 w-4" />
                  Recrear contenedor
                </button>
              </>
            )}
            {!pending && !readOnly && (
              <button className="btn btn-danger" onClick={remove} disabled={!!busy}>
                {busy === "delete" ? "Eliminando…" : "Eliminar"}
              </button>
            )}
          </div>
        </div>
      </div>

      {agent.status === "pending_payment" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] p-4">
          <div>
            <p className="text-sm font-semibold text-amber-200">Pago pendiente</p>
            <p className="mt-0.5 text-xs text-amber-200/80">
              {PLANS[agent.planTier as keyof typeof PLANS]?.name ?? agent.planTier} · {formatMoney(agent.monthlyPriceCents)}/mes vía Paddle. El deploy arranca apenas se confirme el pago.
            </p>
          </div>
          {!readOnly && (
            <button className="btn btn-primary" onClick={pay} disabled={payBusy}>
              {payBusy ? "Redirigiendo…" : "Pagar y activar"}
            </button>
          )}
        </div>
      )}

      {!readOnly && pendingDevices.length > 0 && (
        <div className="card border-amber-500/30 bg-amber-500/[0.06] p-4">
          <p className="text-sm font-medium text-amber-200">Navegador esperando aprobación para el Control UI</p>
          <p className="mt-1 text-xs text-zinc-400">
            Abriste el webchat en un navegador nuevo. Aprobalo acá y esa pestaña se conecta sola (no hace falta correr comandos).
          </p>
          <div className="mt-3 space-y-2">
            {pendingDevices.map((d) => (
              <div key={d.requestId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/8 bg-black/20 px-3 py-2">
                <div className="min-w-0 text-xs text-zinc-400">
                  <span className="font-medium text-zinc-200">{d.clientId ?? "navegador"}</span>
                  {d.platform ? ` · ${d.platform}` : ""}
                  {d.remoteIp ? ` · IP ${d.remoteIp}` : ""}
                  <span className="block font-mono text-[11px] text-zinc-600">{d.requestId}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-primary px-3 py-1.5 text-xs"
                  disabled={approvingDevice === d.requestId}
                  onClick={() => approveDevice(d.requestId)}
                >
                  {approvingDevice === d.requestId ? "Aprobando…" : "Aprobar navegador"}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {pairingCode && (
        <div className="card border-emerald-500/30 bg-emerald-500/[0.06] p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-emerald-200">
                {agent.harness === "openclaw" ? "Gateway token de OpenClaw (se muestra una sola vez, guardalo)" : "Pairing code del dashboard (se muestra una sola vez, guardalo)"}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="rounded-md border border-emerald-500/20 bg-black/30 px-3 py-1.5 font-mono text-base tracking-wider text-emerald-100">
                  {pairingCode}
                </code>
                <button
                  type="button"
                  className="btn btn-ghost px-3 py-1.5 text-xs"
                  onClick={() => {
                    navigator.clipboard?.writeText(pairingCode);
                    setCopied("pairing");
                    setTimeout(() => setCopied(""), 1500);
                  }}
                >
                  {copied === "pairing" ? "Copiado" : "Copiar"}
                </button>
              </div>
              <p className="mt-2 text-xs text-zinc-400">
                Abrilo desde <span className="font-mono">Abrir webchat</span> y pegalo en la pantalla de login.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost px-3 py-1.5 text-xs"
              onClick={async () => {
                if (agent.pairingCode) {
                  await fetch(`/api/agents/${agent.id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ clearPairing: true }),
                  }).catch(() => {});
                  setAgent((prev) => ({ ...prev, pairingCode: null }));
                }
                setPairingCode(null);
                router.replace(`/dashboard/agents/${agent.id}`);
              }}
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</div>
      )}

      {/* DEPLOY PROGRESS */}
      {pending && (
        <section className="card border-violet-500/30 bg-violet-500/[0.05] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-violet-300/30 border-t-violet-300" aria-hidden />
              <div>
                <h2 className="text-base font-semibold text-white">Desplegando {harness.name}…</h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {isNativeSsh
                    ? `Deploy real por SSH en ${region?.label ?? "homelab"} (instalación/arranque nativo; puede tardar). El paso actual se actualiza abajo.`
                    : "Terraform → cloud-init → Docker → healthcheck. No cierres esta pestaña si querés verlo en vivo (igual sigue solo)."}
                </p>
              </div>
            </div>
            {isNativeSsh ? (
              <span className="font-mono text-xs font-medium text-violet-200">en curso…</span>
            ) : (
              <span className="font-mono text-lg font-semibold text-violet-200">{percent}%</span>
            )}
          </div>
          <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-white/8">
            {isNativeSsh ? (
              <div className="h-full w-full animate-pulse rounded-full bg-gradient-to-r from-violet-500/40 via-indigo-400 to-violet-500/40" />
            ) : (
              <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-indigo-400 transition-all duration-700" style={{ width: `${percent}%` }} />
            )}
          </div>
          {lastEvent && (
            <p className="mt-3 rounded-lg border border-white/8 bg-black/20 px-3 py-2 text-xs text-zinc-300">
              <span className="font-medium text-violet-200">Paso actual:</span> {lastEvent.message.split("\n")[0]}
            </p>
          )}
          {(!isNativeSsh || isTermux) && (
          <ol className="mt-5 space-y-2.5">
            {displaySteps.map((s, i) => {
              const done = i < completedSteps || agent.status === "running";
              const current = i === completedSteps && agent.status !== "running";
              const label = s.replace("{image}", `${harness.image}:${agent.imageTag}`);
              return (
                <li key={s} className="flex items-start gap-2.5 text-sm">
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                      done ? "bg-emerald-500/25 text-emerald-300" : current ? "bg-violet-500/25 text-violet-200" : "bg-white/8 text-zinc-600"
                    }`}
                  >
                    {done ? <CheckIcon className="h-3 w-3" /> : current ? <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-violet-300" /> : i + 1}
                  </span>
                  <span className={done ? "text-zinc-300" : current ? "font-medium text-white" : "text-zinc-600"}>{label}</span>
                </li>
              );
            })}
          </ol>
          )}
        </section>
      )}

      {/* INFO GRID */}
      <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="card p-5">
          <h2 className="text-base font-semibold text-white">Detalles</h2>
          <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            <Info k="Plan" v={`${harness.tier[0].toUpperCase()}${harness.tier.slice(1)} · ${formatMoney(agent.monthlyPriceCents)}/mes`} />
            <Info k="Recursos" v={`${harness.vcpu} vCPU · ${harness.memoryMb} MB · ${harness.diskGb} GB`} />
            <Info k="Región" v={region?.label ?? agent.region} />
            {agent.publicIp && <Info k="IP pública" v={agent.publicIp} mono />}
            <Info k="Tipo de servidor" v={agent.serverType} mono />
            <Info k="Imagen" v={`${harness.image}:${agent.imageTag}`} mono />
            <Info k="Canal" v={channel.name} />
            <Info k="API key" v={agent.apiKeyHint ?? "—"} mono />
            <Info k="Registro" v={new Date(agent.createdAt).toLocaleDateString("es-AR", { day: "2-digit", month: "short", year: "numeric" })} />
            <Info k="OpenCode" v={agent.opencodeEnabled ? "Delegación activa" : "No incluido"} />
            <Info k="Runtime" v="Read-only · /data persistente" />
          </dl>
          {agent.notes && <p className="mt-4 rounded-lg border border-white/5 bg-white/[0.02] p-3 text-sm text-zinc-400">{agent.notes}</p>}

          {agent.status !== "queued" && agent.status !== "provisioning" && agent.status !== "pending_payment" && provider && provider.models.length > 0 && (
            <div className="mt-5 border-t border-white/5 pt-4">
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">Cambiar modelo (en caliente, sin reinstalar)</label>
              <div className="flex flex-wrap gap-2">
                <select className="input max-w-xs flex-1" value={selectedModel} onChange={(e) => setSelectedModel(e.target.value)} disabled={readOnly}>
                  {!provider.models.some((m) => m.id === agent.modelId) && (
                    <option value={agent.modelId}>{agent.modelId} (actual)</option>
                  )}
                  {provider.models.map((m) => (
                    <option key={m.id} value={m.id}>{m.label} — {m.id}</option>
                  ))}
                </select>
                {!readOnly && (
                  <button className="btn btn-ghost" onClick={saveModel} disabled={savingModel || selectedModel === agent.modelId}>
                    {savingModel ? "Guardando…" : "Aplicar"}
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        <section className="card flex flex-col p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Log de eventos</h2>
            <span className="text-xs text-zinc-500">{events.length} eventos</span>
          </div>
          <div ref={logRef} className="scroll-thin mt-4 max-h-80 min-h-[140px] flex-1 space-y-2.5 overflow-y-auto pr-1">
            {events.map((e) => (
              <div key={e.id} className="flex gap-2.5 text-xs">
                {e.level === "error" || e.level === "warn" ? (
                  <AlertIcon
                    className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${e.level === "error" ? "text-red-400" : "text-amber-400"}`}
                  />
                ) : (
                  <span className="mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
                    <CheckIcon className="h-2.5 w-2.5" />
                  </span>
                )}
                <div className="min-w-0">
                  <p className="text-zinc-300">{e.message}</p>
                  <p className="mt-0.5 font-mono text-[10px] text-zinc-600">
                    {new Date(e.createdAt).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* CONFIG */}
      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-white">Configuración generada</h2>
            <p className="mt-0.5 text-xs text-zinc-500">Lo mismo que usa el provisioner para levantar tu agente. Llevátelo a donde quieras.</p>
          </div>
          <div className="flex gap-2">
            <a className="btn btn-ghost text-xs" href={`/api/agents/${agent.id}/config?file=compose`}>
              <DownloadIcon className="h-3.5 w-3.5" /> docker-compose
            </a>
            <a className="btn btn-ghost text-xs" href={`/api/agents/${agent.id}/config?file=cloud-init`}>
              <DownloadIcon className="h-3.5 w-3.5" /> cloud-init
            </a>
          </div>
        </div>
        <div className="flex flex-wrap gap-1 border-b border-white/5 px-3 py-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                tab === t.id ? "bg-violet-500/15 text-violet-200" : "text-zinc-500 hover:bg-white/5 hover:text-zinc-300"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="relative">
          <button
            className="btn btn-ghost absolute right-3 top-3 z-10 px-2.5 py-1 text-[11px]"
            onClick={() => configText && copy(tab, configText)}
            disabled={!configText}
          >
            {copied === tab ? "¡Copiado!" : "Copiar"}
          </button>
          {configLoading && !config ? (
            <div className="p-5 font-mono text-xs text-zinc-500">Generando configuración…</div>
          ) : (
            <pre className="scroll-thin max-h-[420px] overflow-auto p-5 pr-16 font-mono text-[12px] leading-relaxed text-zinc-300">
              {configText || "—"}
            </pre>
          )}
        </div>
        {tab === "env" && (
          <p className="border-t border-white/5 bg-amber-500/[0.06] px-5 py-2.5 text-xs text-amber-200/80">
            <span className="inline-flex items-center gap-1.5">
              <AlertIcon className="h-4 w-4 shrink-0" /> Este archivo contiene tus claves descifradas. Tratalo como un secreto.
            </span>
          </p>
        )}
      </section>
    </div>
  );
}

function Info({ k, v, mono = false }: { k: string; v: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-zinc-500">{k}</dt>
      <dd className={`mt-0.5 break-words text-zinc-200 ${mono ? "font-mono text-[12px]" : ""}`}>{v}</dd>
    </div>
  );
}
