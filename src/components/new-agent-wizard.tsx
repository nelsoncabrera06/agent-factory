"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CheckIcon, EyeIcon, EyeOffIcon } from "@/components/icons";
import {
  CHANNEL_LIST,
  FEATURED_PROVIDERS,
  HARNESS_LIST,
  HOMELAB_MOTO_REGION_ID,
  HOMELAB_TERMUX_REGION_ID,
  GCP_HARNESS_MACHINE,
  LOCAL_REGION_ID,
  MORE_PROVIDERS,
  PLANS,
  REGIONS,
  UPCOMING_PROVIDERS,
  formatMoney,
  type ChannelId,
  type HarnessDef,
  type HarnessId,
  type ProviderDef,
} from "@/lib/catalog";

const CUSTOM_MODEL = "__custom__";

export function NewAgentWizard({
  localMode = false,
  cloudMode = false,
  homelabMode = false,
  workerMode = false,
  role = "user",
}: {
  localMode?: boolean;
  cloudMode?: boolean;
  homelabMode?: boolean;
  workerMode?: boolean;
  role?: string;
}) {
  const router = useRouter();
  const demoMode = !localMode && !cloudMode && !homelabMode && !workerMode;
  const remoteMode = !demoMode;
  const isAdmin = role === "admin";
  const isDemoUser = role === "demo";
  const [step, setStep] = useState(1);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [requestDone, setRequestDone] = useState<{ providerName: string; modelId: string } | null>(null);

  const [harness, setHarness] = useState<HarnessId>(homelabMode ? "openclaw" : remoteMode ? "picoclaw" : "hermes");
  const [providerId, setProviderId] = useState("openrouter");
  const [modelId, setModelId] = useState(FEATURED_PROVIDERS.find((p) => p.id === "openrouter")!.models[0].id);
  const [customModel, setCustomModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [showToken, setShowToken] = useState(false);
  // "Otro proveedor": el texto escrito acá manda sobre la tarjeta seleccionada
  const [otherProvider, setOtherProvider] = useState("");
  const [otherModel, setOtherModel] = useState("");
  const [name, setName] = useState("");
  const [channel, setChannel] = useState<ChannelId>("telegram");
  const [channelToken, setChannelToken] = useState("");
  const [region, setRegion] = useState(
    workerMode
      ? HOMELAB_TERMUX_REGION_ID
      : localMode
        ? LOCAL_REGION_ID
        : homelabMode
          ? "homelab"
          : cloudMode
            ? "gcp-us-central1"
            : "hetzner-fsn1"
  );
  const [opencodeEnabled, setOpencodeEnabled] = useState(true);
  const [webLauncher, setWebLauncher] = useState(true);
  const [notes, setNotes] = useState("");

  const h = HARNESS_LIST.find((x) => x.id === harness)!;
  const isOther = otherProvider.trim().length > 0;
  const provider: ProviderDef | null = isOther ? null : FEATURED_PROVIDERS.concat(MORE_PROVIDERS).find((p) => p.id === providerId) ?? null;
  // Link de referido (si está configurado por env) o la página oficial para sacar la key.
  const referralUrl =
    provider?.id === "openrouter"
      ? process.env.NEXT_PUBLIC_OPENROUTER_REF_URL
      : provider?.id === "deepseek"
        ? process.env.NEXT_PUBLIC_DEEPSEEK_REF_URL
        : undefined;
  const keyUrl = provider ? referralUrl || provider.keysUrl : "#";
  const effectiveModel = isOther ? otherModel.trim() : modelId === CUSTOM_MODEL ? customModel.trim() : modelId;
  const channelDef = CHANNEL_LIST.find((c) => c.id === channel)!;
  // Todas las regiones visibles: las ya probadas (local, homelab, GCP) se pueden elegir
  // siempre; Hetzner/Oracle quedan grises (próximamente) salvo en modo demo simulado.
  const regionOptions = workerMode ? REGIONS.filter((r) => r.provider === "homelab") : REGIONS;
  const regionEnabled = (r: (typeof REGIONS)[number]) => {
    if (workerMode) return r.provider === "homelab" && isAdmin;
    if (r.provider === "local" || r.provider === "homelab" || r.provider === "gcp") return isAdmin;
    return demoMode; // Hetzner/Oracle: próximamente (salvo demo simulado)
  };
  const regionSupported = (regionId: string, harnessId: HarnessId) => {
    const provider = REGIONS.find((r) => r.id === regionId)?.provider ?? "hetzner";
    if (regionId === HOMELAB_MOTO_REGION_ID) return harnessId === "zeroclaw" || harnessId === "picoclaw";
    if (regionId === HOMELAB_TERMUX_REGION_ID) return harnessId === "hermes" || harnessId === "zeroclaw" || harnessId === "picoclaw" || harnessId === "openclaw";
    if (provider === "local") {
      return harnessId === "picoclaw" || harnessId === "zeroclaw" || harnessId === "openclaw";
    }
    if (provider === "homelab") {
      return harnessId === "picoclaw" || harnessId === "zeroclaw" || harnessId === "openclaw" || harnessId === "hermes";
    }
    if (provider === "gcp") return harnessId === "picoclaw" || harnessId === "zeroclaw" || harnessId === "openclaw" || harnessId === "hermes";
    return demoMode;
  };
  const regionDef = (REGIONS.find((r) => r.id === region) ?? regionOptions[0])!;
  const opencodeAvailable = harness === "openclaw" || harness === "hermes";

  const stepError = useMemo(() => {
    if (step === 1 && !regionEnabled(regionDef)) {
      return "Tu cuenta todavía no tiene regiones de producción habilitadas (Hetzner/Oracle próximamente). Las regiones de desarrollo son solo para administradores.";
    }
    if (step === 2) {
      if (isOther) return otherProvider.trim().length < 2 ? "Escribí el nombre del proveedor" : "";
      if (!effectiveModel) return "Elegí o escribí un modelo";
      if (apiKey.trim().length < 12) return `Pegá tu API key de ${provider?.name ?? "el proveedor"}`;
    }
    if (step === 3 && !isOther) {
      if (name.trim().length < 2) return "Ponele un nombre al agente";
      if (channel !== "none" && channelToken.trim().length < 6) return `Falta el token de ${channelDef.name}`;
    }
    return "";
  }, [step, isOther, otherProvider, effectiveModel, apiKey, provider, name, channel, channelToken, channelDef]);

  function next() {
    setError("");
    if (stepError) {
      setError(stepError);
      return;
    }
    setStep((s) => Math.min(3, s + 1));
  }

  function pickHarness(x: HarnessDef) {
    setHarness(x.id);
    setOpencodeEnabled(x.id === "openclaw" || x.id === "hermes");
  }

  function pickProvider(p: ProviderDef) {
    setProviderId(p.id);
    setModelId(p.models[0].id);
    setCustomModel("");
    setApiKey("");
    setShowKey(false);
    setOtherProvider("");
    setOtherModel("");
    setError("");
  }

  async function submit() {
    setError("");
    if (isDemoUser) {
      setError("Estás en modo demo: podés recorrer el wizard, pero no desplegar agentes ni enviar solicitudes.");
      return;
    }
    if (stepError) {
      setError(stepError);
      return;
    }
    setSubmitting(true);
    try {
      if (isOther) {
        const res = await fetch("/api/provider-requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            providerName: otherProvider.trim(),
            modelId: otherModel.trim() || undefined,
            harness,
            agentName: name.trim() || undefined,
            notes: notes.trim() || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error ?? "No se pudo enviar la solicitud");
          setSubmitting(false);
          return;
        }
        setRequestDone({ providerName: otherProvider.trim(), modelId: otherModel.trim() });
        setSubmitting(false);
        return;
      }

      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          harness,
          modelProvider: providerId,
          modelId: effectiveModel,
          apiKey: apiKey.trim(),
          channel,
          channelToken: channel !== "none" ? channelToken.trim() : undefined,
          region,
          opencodeEnabled: opencodeAvailable && opencodeEnabled,
          webLauncher:
            regionDef.provider === "local" &&
            (harness === "zeroclaw" || harness === "openclaw" ? true : harness === "picoclaw" ? webLauncher : false),
          notes: notes.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "No se pudo crear el agente");
        setSubmitting(false);
        return;
      }
      if (data.checkoutUrl) {
        setSubmitting(false);
        window.location.href = data.checkoutUrl as string;
        return;
      }
      const pairingQuery = data.pairingCode ? `?pairing=${encodeURIComponent(data.pairingCode)}` : "";
      router.push(`/dashboard/agents/${data.agent.id}${pairingQuery}`);
      router.refresh();
    } catch {
      setError("No se pudo conectar con el servidor");
      setSubmitting(false);
    }
  }

  if (requestDone) {
    return (
      <div className="card p-6 sm:p-8">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300"><CheckIcon className="h-5 w-5" /></div>
        <h2 className="mt-4 text-xl font-semibold text-white">Solicitud registrada</h2>
        <p className="mt-2 max-w-lg text-sm leading-relaxed text-zinc-400">
          Anotamos <span className="font-medium text-zinc-200">{requestDone.providerName}</span>
          {requestDone.modelId ? <> con el modelo <span className="font-mono text-xs text-zinc-200">{requestDone.modelId}</span></> : null} para analizarlo.
          Todavía no podemos desplegar agentes con ese proveedor; cuando lo sumemos te avisamos.
        </p>
        <p className="mt-2 text-sm text-zinc-500">Mientras tanto, podés crear tu agente con Google, Anthropic, OpenAI, OpenRouter, OpenCode o DeepSeek.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setRequestDone(null);
              setOtherProvider("");
              setOtherModel("");
              setError("");
              setStep(2);
            }}
          >
            Elegir otro proveedor
          </button>
          <Link href="/dashboard/support" className="btn btn-ghost">Ver mis solicitudes en Soporte</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {isDemoUser && (
        <div className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-sm text-amber-200">
          Modo demo: podés recorrer el wizard para ver cómo funciona, pero el despliegue está deshabilitado.
        </div>
      )}
      {/* Stepper */}
      <ol className="flex items-center gap-2 text-xs sm:gap-3 sm:text-sm">
        {[
          { n: 1, label: "Harness" },
          { n: 2, label: "Proveedor y modelo" },
          { n: 3, label: "Canal y deploy" },
        ].map((s, i) => (
          <li key={s.n} className="flex flex-1 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => s.n < step && setStep(s.n)}
              className={`flex items-center gap-2 rounded-full px-2.5 py-1 transition ${
                step === s.n
                  ? "bg-violet-500/20 font-medium text-violet-200"
                  : step > s.n
                    ? "text-emerald-300 hover:bg-white/5"
                    : "text-zinc-500"
              }`}
            >
              <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold ${step === s.n ? "bg-violet-500 text-white" : step > s.n ? "bg-emerald-500/20 text-emerald-300" : "bg-white/8"}`}>
                {step > s.n ? <CheckIcon className="h-3 w-3" /> : s.n}
              </span>
              {s.label}
            </button>
            {i < 2 && <span className="h-px flex-1 bg-white/8" />}
          </li>
        ))}
      </ol>

      <div className="card p-5 sm:p-6">
        {/* STEP 1 */}
        {step === 1 && (
          <div>
            <h2 className="text-lg font-semibold text-white">¿Qué harness querés?</h2>
            <p className="mt-1 text-sm text-zinc-400">Cada agente corre un solo motor, aislado en su propio contenedor.</p>
            {regionDef.provider === "local" && (
              <p className="mt-3 rounded-lg border border-violet-500/25 bg-violet-500/[0.08] px-3 py-2 text-xs text-violet-200/90">
                Docker local activo (esta Mac de desarrollo): imágenes reales de PicoClaw, ZeroClaw y OpenClaw. El contenedor se crea de verdad y podés verlo con <span className="font-mono">docker ps</span>.
              </p>
            )}
            {regionDef.provider === "homelab" && (
              <p className="mt-3 rounded-lg border border-violet-500/25 bg-violet-500/[0.08] px-3 py-2 text-xs text-violet-200/90">
                {regionDef.id === HOMELAB_MOTO_REGION_ID
                  ? "Moto G3 activo: deploy real por SSH a tu Moto G3 con postmarketOS/Linux nativo (sin Docker). Binarios nativos + datos persistentes en ./data + web UI por túnel Cloudflare. Solo ZeroClaw y PicoClaw (1 GB RAM; OpenClaw/Hermes no entran)."
                  : regionDef.id === HOMELAB_TERMUX_REGION_ID
                    ? "POCO X3 (Termux) activo: deploy real por SSH a Android sin root ni Docker. Soporta Hermes (APT oficial), ZeroClaw (binario estático), PicoClaw (binario Go vía termux-chroot) y OpenClaw (npm + Node de Termux). Config/datos aislados en ./data, proceso en background con termux-wake-lock y web UI publicada por túnel Cloudflare temporal (ZeroClaw/PicoClaw/OpenClaw). Sin navegador headless."
                    : "Homelab activo: deploy real por SSH a tu laptop/PC Linux (no esta Mac). Volumen persistente en ./data y web UI por túnel (ngrok/Cloudflare). PicoClaw, ZeroClaw, OpenClaw y Hermes (Hermes solo Telegram/CLI por ahora)."}
              </p>
            )}
            {regionDef.provider === "gcp" && (
              <p className="mt-3 rounded-lg border border-violet-500/25 bg-violet-500/[0.08] px-3 py-2 text-xs text-violet-200/90">
                GCP activo: deploy real con Terraform + Docker. PicoClaw/ZeroClaw en <span className="font-mono">e2-micro</span> (1 GB, Always Free); OpenClaw en <span className="font-mono">e2-medium</span> (4 GB, pago); Hermes en <span className="font-mono">e2-standard-2</span> (8 GB, pago).
              </p>
            )}
            {(regionDef.provider === "hetzner" || regionDef.provider === "oracle") && (
              <p className="mt-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-zinc-400">
                {isAdmin
                  ? "Hetzner/Oracle: próximamente (producción). Hoy usá Docker local, Homelab o GCP."
                  : "Hetzner/Oracle: próximamente (producción). Cuando estén listos vas a poder desplegar acá."}
              </p>
            )}
            {!isAdmin && (
              <p className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2 text-xs text-amber-200/90">
                Tu cuenta es de usuario: Docker local, Homelab y GCP son regiones de desarrollo solo para administradores.
              </p>
            )}
            <div className="mt-5 grid gap-3 md:grid-cols-2">
              {HARNESS_LIST.map((x) => {
                const active = harness === x.id;
                const localUnsupported = !regionSupported(regionDef.id, x.id);
                return (
                  <button
                    key={x.id}
                    type="button"
                    onClick={() => !localUnsupported && pickHarness(x)}
                    disabled={localUnsupported}
                    title={localUnsupported ? "En este entorno todavía no está la imagen real de ese harness" : undefined}
                    className={`rounded-xl border p-4 text-left transition ${
                      localUnsupported
                        ? "cursor-not-allowed border-white/5 bg-white/[0.01] opacity-40"
                        : active
                          ? "border-violet-500/60 bg-violet-500/10 ring-1 ring-violet-500/30"
                          : "border-white/8 bg-white/[0.02] hover:border-white/20"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white">{x.name}</span>
                        <span className="font-mono text-[11px] text-zinc-500">{x.language}</span>
                      </div>
                      {x.badge && (
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${x.id === "hermes" ? "bg-violet-500/20 text-violet-200" : "bg-white/10 text-zinc-300"}`}>
                          {x.badge}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs font-medium text-zinc-300">{x.tagline}</p>
                    <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-zinc-500">{x.description}</p>
                    <div className="mt-3 flex items-center justify-between text-xs">
                      <span className="text-zinc-500">RAM <span className="text-zinc-300">{x.ram}</span></span>
                      <span className="text-zinc-400">Plan {PLANS[x.tier].name} · <span className="font-semibold text-white">{formatMoney(x.priceCents)}/mes</span></span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* STEP 2 */}
        {step === 2 && (
          <div>
            <h2 className="text-lg font-semibold text-white">¿Qué proveedor de AI vas a usar con {h.name}?</h2>
            <p className="mt-1 text-sm text-zinc-400">
              Todos son <span className="font-medium text-zinc-300">BYOK</span>: pegás tu API key y los tokens se los pagás directo al proveedor.
              Nosotros no cobramos comisión sobre el consumo.
            </p>

            <p className="mt-5 text-xs font-semibold uppercase tracking-wider text-zinc-500">Los más populares</p>
            <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURED_PROVIDERS.map((p) => (
                <ProviderCard key={p.id} p={p} active={!isOther && providerId === p.id} onClick={() => pickProvider(p)} />
              ))}
            </div>

            {!isOther && provider && (
              <>
                {/* API KEY DEL PROVEEDOR (sección propia) */}
                <section className="mt-6 rounded-xl border border-white/8 bg-white/[0.02] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-white">API key de {provider.name}</h3>
                      <p className="mt-0.5 text-xs text-zinc-500">Se guarda cifrada (AES-256-GCM) y nunca se muestra de nuevo en el panel.</p>
                    </div>
                    <a href={keyUrl} target="_blank" rel="noreferrer" className="btn btn-ghost px-3 py-1.5 text-xs">
                      Obtener una ↗
                    </a>
                  </div>
                  <div className="mt-3 rounded-lg border border-white/8 bg-black/20 px-3 py-2.5 text-xs leading-relaxed text-zinc-400">
                    <p className="font-medium text-zinc-200">¿No tenés API key de {provider.name}?</p>
                    <ol className="mt-1 list-decimal space-y-0.5 pl-4">
                      <li>
                        Creá tu cuenta y generá una key en{" "}
                        <a href={keyUrl} target="_blank" rel="noreferrer" className="text-violet-300 hover:text-violet-200">
                          {provider.name} ↗
                        </a>
                        {provider.id === "deepseek" ? " (cargá saldo con tarjeta)" : " (cargá saldo si te lo pide)"}.
                      </li>
                      <li>Pegala acá abajo: se guarda cifrada y el agente la usa directo, sin comisión nuestra.</li>
                    </ol>
                  </div>
                  <div className="mt-3 max-w-xl">
                    <label htmlFor="provider-api-key" className="sr-only">API key de {provider.name}</label>
                    <div className="relative">
                      <input
                        id="provider-api-key"
                        className="input pr-10 font-mono text-xs"
                        type={showKey ? "text" : "password"}
                        placeholder={`${provider.keyPrefix}…`}
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                        autoComplete="off"
                        spellCheck={false}
                        autoCapitalize="off"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((v) => !v)}
                        aria-label={showKey ? "Ocultar API key" : "Mostrar API key"}
                        title={showKey ? "Ocultar API key" : "Mostrar API key"}
                        className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200"
                      >
                        {showKey ? <EyeOffIcon className="h-4 w-4" /> : <EyeIcon className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  {provider.id === "opencode-go" && (
                    <p className="mt-3 rounded-lg border border-amber-500/20 bg-amber-500/[0.06] px-3 py-2 text-[11px] leading-relaxed text-amber-200/85">
                      OpenCode Go usa el endpoint propio (<span className="font-mono">/inference/go</span>), distinto de Zen. Necesitás una Personal API key o una key de service account (<span className="font-mono">oc_sk_…</span>) de un workspace suscripto a Go. Hermes y OpenClaw ya envían el header <span className="font-mono">x-opencode-session</span> que Go pide; en PicoClaw o ZeroClaw puede fallar.
                    </p>
                  )}
                  {provider.id === "opencode-zen" && (
                    <p className="mt-3 rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2 text-[11px] leading-relaxed text-zinc-500">
                      Zen es el pay-as-you-go de OpenCode Console: la key (<span className="font-mono">oc_sk_…</span>) se crea en Console → Account → Personal API keys y consume del saldo del workspace. Los modelos gratuitos de OpenCode no funcionan desde otros harnesses.
                    </p>
                  )}
                </section>
              </>
            )}

            {/* Otro proveedor: input de texto siempre visible */}
            <div className="mt-4 rounded-xl border border-dashed border-white/12 bg-white/[0.015] p-3.5">
              <label className="block text-xs font-medium text-zinc-400">
                ¿Usás otro proveedor de AI que no está en la lista? <span className="font-normal text-zinc-500">Escribilo y lo analizamos para sumarlo.</span>
              </label>
              <input
                className={`input mt-2 ${isOther ? "border-violet-500/60 ring-1 ring-violet-500/30" : ""}`}
                placeholder="ej: xAI (Grok), Mistral, Groq, Together AI, Azure OpenAI…"
                value={otherProvider}
                onChange={(e) => {
                  setOtherProvider(e.target.value);
                  setError("");
                }}
                maxLength={80}
              />
              {isOther && (
                <input
                  className="input mt-2 font-mono text-xs"
                  placeholder="Modelo que usás (opcional) — ej: grok-4.7"
                  value={otherModel}
                  onChange={(e) => setOtherModel(e.target.value)}
                  maxLength={120}
                />
              )}
            </div>

            {/* Más proveedores (sección escondida) */}
            <div className="mt-4">
              <button
                type="button"
                onClick={() => setShowMore((v) => !v)}
                className="flex items-center gap-1.5 text-sm font-medium text-zinc-400 transition hover:text-zinc-200"
              >
                <span className={`inline-block transition ${showMore ? "rotate-90" : ""}`}>›</span>
                Ver más proveedores
                <span className="text-xs font-normal text-zinc-600">({MORE_PROVIDERS.length} disponible{MORE_PROVIDERS.length === 1 ? "" : "s"} · {UPCOMING_PROVIDERS.length} a pedido)</span>
              </button>
              {showMore && (
                <div className="mt-3 space-y-4 rounded-xl border border-white/8 bg-white/[0.02] p-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">También soportados</p>
                    <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {MORE_PROVIDERS.map((p) => (
                        <ProviderCard key={p.id} p={p} active={!isOther && providerId === p.id} onClick={() => pickProvider(p)} />
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">A pedido · todavía no integrados</p>
                    <p className="mt-1 text-xs text-zinc-500">Si usás alguno, escribilo arriba en “¿Usás otro proveedor?” y lo evaluamos.</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {UPCOMING_PROVIDERS.map((u) => (
                        <span key={u.id} className="rounded-lg border border-white/8 bg-white/[0.02] px-2.5 py-1 text-xs text-zinc-400" title={u.note}>
                          {u.name} <span className="text-zinc-600">· {u.note}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                  <p className="text-[11px] leading-relaxed text-zinc-600">
                    Próximamente: créditos prepagos Agent Factory para arrancar sin API key propia. Por ahora todos los agentes usan tu propia key (BYOK).
                  </p>
                </div>
              )}
            </div>

            {isOther && (
              <div className="mt-5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3.5 text-xs leading-relaxed text-zinc-400">
                <span className="font-medium text-amber-200">Todavía no está integrado.</span> Si seguís, registramos tu solicitud para
                analizar <span className="font-medium text-zinc-200">{otherProvider.trim()}</span> y no se despliega ningún agente ahora.
                Si querés desplegar ya, elegí uno de los proveedores de arriba.
              </div>
            )}

            {!isOther && provider && (
              <>
                {/* MODELO (sección propia) */}
                <section className="mt-4 rounded-xl border border-white/8 bg-white/[0.02] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-white">Modelo</h3>
                      <p className="mt-0.5 text-xs text-zinc-500">Qué modelo va a usar {h.name}. Podés cambiarlo después desde el panel sin reinstalar nada.</p>
                    </div>
                    {modelId !== CUSTOM_MODEL && <span className="rounded-md border border-white/8 bg-white/[0.03] px-2 py-1 font-mono text-[11px] text-zinc-400">{effectiveModel}</span>}
                  </div>
                  <div className="mt-3 max-w-xl">
                    <label htmlFor="provider-model" className="mb-1.5 block text-xs font-medium text-zinc-400">Modelo de {provider.name}</label>
                    <select id="provider-model" className="input" value={modelId} onChange={(e) => setModelId(e.target.value)}>
                      {provider.models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}{m.hint ? ` — ${m.hint}` : ""}
                        </option>
                      ))}
                      {provider.customModel && <option value={CUSTOM_MODEL}>Otro modelo de {provider.name}…</option>}
                    </select>
                    {modelId === CUSTOM_MODEL && (
                      <>
                        <input
                          className="input mt-2 font-mono text-xs"
                          placeholder="escribí el ID exacto del modelo"
                          value={customModel}
                          onChange={(e) => setCustomModel(e.target.value)}
                        />
                        <p className="mt-1.5 text-[11px] text-zinc-500">Usá el ID exacto tal como lo espera {provider.name}.</p>
                      </>
                    )}
                  </div>
                </section>
              </>
            )}
          </div>
        )}

        {/* STEP 3 */}
        {step === 3 && !isOther && (
          <div>
            <h2 className="text-lg font-semibold text-white">
              {regionDef.provider === "local"
                ? "Canal, nombre y deploy local"
                : regionDef.provider === "homelab"
                  ? regionDef.id === HOMELAB_MOTO_REGION_ID
                    ? "Canal, nombre y deploy en Moto G3"
                    : regionDef.id === HOMELAB_TERMUX_REGION_ID
                      ? "Canal, nombre y deploy en POCO X3 (Termux)"
                      : "Canal, nombre y deploy en homelab"
                  : regionDef.provider === "gcp"
                    ? "Canal, nombre y deploy en GCP"
                    : "Canal, nombre y servidor"}
            </h2>
            <p className="mt-1 text-sm text-zinc-400">Con esto ya lo desplegamos. Vas a ver el progreso en vivo.</p>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">Nombre del agente</label>
                <input className="input" placeholder="ej: Hermes Ventas" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">Canal</label>
                <select className="input" value={channel} onChange={(e) => setChannel(e.target.value as ChannelId)}>
                  {CHANNEL_LIST.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              {channel !== "none" && (
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                    {channel === "telegram" ? "Token del bot de Telegram" : channel === "discord" ? "Bot token de Discord" : "Token del bridge de WhatsApp"}
                  </label>
                  <div className="relative">
                    <input
                      className="input pr-10 font-mono text-xs"
                      type={showToken ? "text" : "password"}
                      placeholder={channelDef.hint}
                      value={channelToken}
                      onChange={(e) => setChannelToken(e.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                      autoCapitalize="off"
                    />
                    <button
                      type="button"
                      onClick={() => setShowToken((v) => !v)}
                      aria-label={showToken ? "Ocultar token" : "Mostrar token"}
                      title={showToken ? "Ocultar token" : "Mostrar token"}
                      className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200"
                    >
                      {showToken ? <EyeOffIcon className="h-4 w-4" /> : <EyeIcon className="h-4 w-4" />}
                    </button>
                  </div>
                  <p className="mt-1.5 text-[11px] text-zinc-500">{channelDef.hint}. Se guarda cifrado.</p>
                </div>
              )}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">Región del servidor</label>
                <select
                  className="input"
                  value={region}
                  onChange={(e) => {
                    const next = e.target.value;
                    setRegion(next);
                    if (!regionSupported(next, harness)) {
                      setHarness(
                        next === HOMELAB_MOTO_REGION_ID
                          ? "zeroclaw"
                          : next === HOMELAB_TERMUX_REGION_ID
                            ? "hermes"
                            : "picoclaw"
                      );
                    }
                  }}
                >
                  {regionOptions.map((r) => {
                    const enabled = regionEnabled(r);
                    return (
                      <option key={r.id} value={r.id} disabled={!enabled}>
                        {r.label}{r.note ? ` — ${r.note}` : ""}
                        {enabled
                          ? ""
                          : r.provider === "local" || r.provider === "homelab" || r.provider === "gcp"
                            ? " · solo admin"
                            : " · próximamente"}
                      </option>
                    );
                  })}
                </select>
                {!regionEnabled(regionDef) && (
                  <p className="mt-1.5 text-[11px] text-amber-300/80">Esa región todavía no está habilitada; elegí otra.</p>
                )}
                <p className="mt-1.5 text-[11px] text-zinc-500">
                  {regionDef.provider === "oracle"
                    ? "Oracle Always Free: ideal para probar a costo $0 (sujeto a disponibilidad de la región)."
                    : regionDef.provider === "local"
                      ? "Docker en esta máquina: contenedor real, sin costo ni VPS. El deploy queda en .af-deploy/ local."
                      : regionDef.provider === "gcp"
                        ? harness === "hermes"
                          ? "GCP e2-standard-2 (2 vCPU · 8 GB RAM) para Hermes: NO es Always Free (costo mensual alto) + IPv4 pública puede facturarse. Usar solo con cliente pago / presupuesto."
                          : harness === "openclaw"
                            ? "GCP e2-medium (2 vCPU · 4 GB RAM) para OpenClaw: NO es Always Free (costo mensual) + IPv4 pública puede facturarse. Usar solo con cliente pago / presupuesto."
                            : "GCP e2-micro Always Free (30 GB disco standard) para PicoClaw/ZeroClaw. Ojo: la IPv4 pública puede facturarse ~US$3,6/mes; tené alerta de presupuesto."
                        : regionDef.provider === "homelab"
                          ? regionDef.id === HOMELAB_MOTO_REGION_ID
                            ? "Moto G3 (postmarketOS, 1 GB RAM): deploy nativo por SSH sin Docker, solo ZeroClaw y PicoClaw. Web UI por túnel Cloudflare."
                            : regionDef.id === HOMELAB_TERMUX_REGION_ID
                              ? "POCO X3 (Android + Termux sin root): deploy nativo por SSH (Hermes/ZeroClaw/PicoClaw/OpenClaw), datos en ./data, gateway con termux-wake-lock y web UI por túnel Cloudflare (ZeroClaw/PicoClaw/OpenClaw). Sin Docker ni Playwright."
                              : "Homelab Linux por SSH con Docker Compose y volumen ./data persistente. Web UI por túnel."
                          : "Hetzner: producción estable, ~€4/mes de costo de infra."}
                </p>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">Notas <span className="text-zinc-600">(opcional)</span></label>
                <textarea className="input min-h-[72px]" placeholder="¿Para qué lo vas a usar?" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
              </div>
            </div>

            {localMode && harness === "picoclaw" && (
              <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-white/8 bg-white/[0.02] p-3.5">
                <input type="checkbox" className="mt-0.5 accent-violet-500" checked={webLauncher} onChange={(e) => setWebLauncher(e.target.checked)} />
                <span className="text-sm">
                  <span className="font-medium text-zinc-200">Web launcher (acceso desde la interfaz web)</span>
                  <span className="mt-1 block text-xs leading-relaxed text-zinc-400">
                    Levanta la Web Console de PicoClaw en un puerto libre de 127.0.0.1 (solo accesible desde este equipo) con login propio y chat gráfico. Si lo destildás, usa la imagen gateway más liviana (solo Telegram/CLI).
                  </span>
                </span>
              </label>
            )}
            {localMode && harness === "zeroclaw" && (
              <p className="mt-4 rounded-xl border border-white/8 bg-white/[0.02] p-3.5 text-xs leading-relaxed text-zinc-400">
                ZeroClaw incluye su dashboard web (chat, memoria, config) en la misma imagen. Se publica en un puerto libre de 127.0.0.1 (solo desde este equipo) y se entra con pairing code.
              </p>
            )}

            {opencodeAvailable && (
              <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-white/8 bg-white/[0.02] p-3.5">
                <input type="checkbox" className="mt-0.5 accent-violet-500" checked={opencodeEnabled} onChange={(e) => setOpencodeEnabled(e.target.checked)} />
                <span className="text-sm">
                  <span className="font-medium text-zinc-200">Delegar tareas de código a OpenCode</span>
                  <span className="mt-1 block text-xs leading-relaxed text-zinc-400">
                    OpenCode es un harness pensado específicamente para programar, y resuelve las tareas de código bastante mejor que {h.name}.
                  </span>
                  <span className="mt-1 block text-xs leading-relaxed text-zinc-500">
                    Con esto activado, {h.name} no edita archivos por su cuenta: cuando le pedís algo de código le pasa el trabajo a un worker OpenCode aislado (workspace propio y timeout de 15 minutos) y recibe sólo el resumen final y los cambios hechos. Así no se rompe su propio runtime ni se llena su contexto.
                  </span>
                </span>
              </label>
            )}

            <div className="mt-5 rounded-xl border border-white/8 bg-white/[0.02] p-4 text-sm">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-500">Resumen</p>
              <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                <Row k="Harness" v={`${h.name} (${h.language})`} />
                <Row k="Proveedor" v={provider?.name ?? ""} />
                <Row k="Modelo" v={effectiveModel} />
                <Row k="Canal" v={channelDef.name} />
                <Row k="Región" v={regionDef.label} />
                <Row
                  k="Recursos"
                  v={
                    regionDef.provider === "gcp"
                      ? `${GCP_HARNESS_MACHINE[h.id].machineType} · ${GCP_HARNESS_MACHINE[h.id].vcpu} vCPU · ${GCP_HARNESS_MACHINE[h.id].memoryMb} MB RAM · ${GCP_HARNESS_MACHINE[h.id].diskGb} GB`
                      : `${h.vcpu} vCPU · ${h.memoryMb} MB RAM · ${h.diskGb} GB`
                  }
                />
                <Row k="OpenCode" v={opencodeAvailable && opencodeEnabled ? "Incluido" : "No"} />
                {localMode && (harness === "picoclaw" || harness === "zeroclaw") && (
                  <Row
                    k="Web launcher"
                    v={
                      harness === "zeroclaw" || webLauncher
                        ? "Incluido (localhost)"
                        : "No (imagen gateway)"
                    }
                  />
                )}
              </dl>
              <div className="mt-3 flex items-center justify-between border-t border-white/8 pt-3">
                <span className="text-zinc-400">Plan {PLANS[h.tier].name} · mensual</span>
                <span className="text-lg font-semibold text-white">{formatMoney(h.priceCents)}<span className="text-xs font-normal text-zinc-500">/mes</span></span>
              </div>
              <p className="mt-1.5 text-[11px] text-zinc-500">+ tokens del modelo, que se los pagás directo a {provider?.name ?? "tu proveedor"} con tu API key. Cancelás cuando quieras.</p>
            </div>
          </div>
        )}

        {step === 3 && isOther && (
          <div>
            <h2 className="text-lg font-semibold text-white">Pedir que sumemos {otherProvider.trim()}</h2>
            <p className="mt-1 text-sm text-zinc-400">
              Este proveedor todavía no está integrado, así que no vamos a desplegar nada.
              Registramos tu pedido para analizarlo y, si lo sumamos, te avisamos.
            </p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <p className="text-xs text-zinc-500">Proveedor</p>
                <p className="mt-0.5 text-sm font-medium text-zinc-100">{otherProvider.trim()}{otherModel.trim() ? <span className="ml-2 font-mono text-xs text-zinc-400">{otherModel.trim()}</span> : null}</p>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">¿Para qué agente lo querías? <span className="text-zinc-600">(opcional)</span></label>
                <input className="input" placeholder={`ej: ${h.name} Ventas`} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">¿Por qué lo preferís? <span className="text-zinc-600">(opcional)</span></label>
                <input className="input" placeholder="ej: ya pago ese plan y me rinde" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</div>
        )}

        <div className="mt-6 flex items-center justify-between gap-3 border-t border-white/5 pt-5">
          {step > 1 ? (
            <button type="button" className="btn btn-ghost" onClick={() => { setError(""); setStep((s) => s - 1); }} disabled={submitting}>
              ← Atrás
            </button>
          ) : (
            <span />
          )}
          {step < 3 ? (
            <button type="button" className="btn btn-primary" onClick={next}>
              Continuar →
            </button>
          ) : isOther ? (
            <button type="button" className="btn btn-primary" onClick={submit} disabled={submitting}>
              {submitting ? "Enviando…" : "Enviar solicitud"}
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={submit} disabled={submitting || isDemoUser} title={isDemoUser ? "Modo demo: solo lectura" : undefined}>
              {submitting ? "Desplegando…" : isDemoUser ? "Desplegar (demo)" : `Desplegar ${h.name}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ProviderCard({ p, active, onClick }: { p: ProviderDef; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl border p-3.5 text-left transition ${
        active ? "border-violet-500/60 bg-violet-500/10 ring-1 ring-violet-500/30" : "border-white/8 bg-white/[0.02] hover:border-white/20"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-white">{p.name}</span>
        <span className="rounded bg-white/8 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-zinc-400">byok</span>
      </div>
      {p.sublabel && <p className="mt-1 text-xs text-zinc-500">{p.sublabel}</p>}
    </button>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-zinc-500">{k}</dt>
      <dd className="text-right font-medium text-zinc-200">{v}</dd>
    </div>
  );
}
