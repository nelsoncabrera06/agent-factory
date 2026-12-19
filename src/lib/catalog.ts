export type HarnessId = "picoclaw" | "zeroclaw" | "openclaw" | "hermes";
export type PlanTier = "lite" | "pro" | "power";
export type ChannelId = "telegram" | "whatsapp" | "discord" | "none";
export type Status = "queued" | "provisioning" | "running" | "stopped" | "failed";

export interface HarnessDef {
  id: HarnessId;
  name: string;
  language: string;
  tagline: string;
  description: string;
  ram: string;
  accent: string; // tailwind classes for badge
  tier: PlanTier;
  priceCents: number;
  vcpu: number;
  memoryMb: number;
  diskGb: number;
  serverType: string;
  image: string;
  repo: string;
  highlights: string[];
  defaultModel: string;
  badge?: string;
}

export const HARNESSES: Record<HarnessId, HarnessDef> = {
  picoclaw: {
    id: "picoclaw",
    name: "PicoClaw",
    language: "Go",
    tagline: "Ultra liviano, 24/7 sin esfuerzo",
    description:
      "Binario en Go de ~15 MB de RAM. Ideal para automatizaciones, cronjobs, scripts y bots de Telegram. Arranca en segundos y entra decenas de veces en un solo servidor.",
    ram: "~15 MB",
    accent: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    tier: "lite",
    priceCents: 1200,
    vcpu: 1,
    memoryMb: 512,
    diskGb: 10,
    serverType: "cax11",
    image: "ghcr.io/nelsoncabrera06/agent-picoclaw",
    repo: "https://github.com/sipeed/picoclaw",
    highlights: ["Arranque instantáneo", "Cronjobs y shell", "Telegram / Discord", "Bajo consumo"],
    defaultModel: "deepseek/deepseek-v4.1-flash",
  },
  zeroclaw: {
    id: "zeroclaw",
    name: "ZeroClaw",
    language: "Rust",
    tagline: "El primo hardcore en Rust",
    description:
      "Binario de ~4 MB y menos de 5 MB de RAM. Sistema de plugins por traits: cambiás proveedor, memoria o canal desde configuración sin recompilar.",
    ram: "~5 MB",
    accent: "bg-orange-500/15 text-orange-300 border-orange-500/30",
    tier: "lite",
    priceCents: 1200,
    vcpu: 1,
    memoryMb: 512,
    diskGb: 10,
    serverType: "cax11",
    image: "ghcr.io/nelsoncabrera06/agent-zeroclaw",
    repo: "https://github.com/zeroclaw-labs/zeroclaw",
    highlights: ["Plugins por traits", "Modelos locales o cloud", "Milisegundos de arranque"],
    defaultModel: "deepseek/deepseek-v4.1-flash",
  },
  openclaw: {
    id: "openclaw",
    name: "OpenClaw",
    language: "TypeScript / Node",
    tagline: "El estándar con más integraciones",
    description:
      "El ecosistema más grande de canales y skills (WhatsApp, Telegram, Discord, Slack). Corre con runtime sellado en solo lectura y puede delegar tareas de código a OpenCode.",
    ram: "~1–2 GB",
    accent: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    tier: "pro",
    priceCents: 2400,
    vcpu: 2,
    memoryMb: 2048,
    diskGb: 20,
    serverType: "cax11",
    image: "ghcr.io/nelsoncabrera06/agent-openclaw",
    repo: "https://github.com/openclaw/openclaw",
    highlights: ["WhatsApp / Telegram / Slack", "Skills y MCP", "Delegación a OpenCode", "Comunidad enorme"],
    defaultModel: "anthropic/claude-sonnet-5-5",
    badge: "Popular",
  },
  hermes: {
    id: "hermes",
    name: "Hermes Agent",
    language: "Python",
    tagline: "Memoria que evoluciona + subagentes",
    description:
      "El más avanzado técnicamente: memoria persistente, crea y mejora sus propias skills con el uso, ejecución paralela de subagentes y delegación de código a OpenCode.",
    ram: "~2–4 GB",
    accent: "bg-violet-500/15 text-violet-300 border-violet-500/30",
    tier: "power",
    priceCents: 3900,
    vcpu: 2,
    memoryMb: 4096,
    diskGb: 40,
    serverType: "cax21",
    image: "ghcr.io/nelsoncabrera06/agent-hermes",
    repo: "https://github.com/NousResearch/hermes-agent",
    highlights: ["Memoria persistente", "Skills auto-aprendidas", "Subagentes en paralelo", "OpenCode integrado", "Browser (Playwright)"],
    defaultModel: "anthropic/claude-sonnet-5-5",
    badge: "Estrella",
  },
};

export const HARNESS_LIST: HarnessDef[] = [HARNESSES.hermes, HARNESSES.openclaw, HARNESSES.picoclaw, HARNESSES.zeroclaw];

export const PLANS: Record<PlanTier, { name: string; priceCents: number; limits: string }> = {
  lite: { name: "Lite", priceCents: 1200, limits: "1 vCPU · 512 MB · 10 GB" },
  pro: { name: "Pro", priceCents: 2400, limits: "2 vCPU · 2 GB · 20 GB" },
  power: { name: "Power", priceCents: 3900, limits: "2 vCPU · 4 GB · 40 GB · Browser" },
};

export interface RegionDef {
  id: string;
  label: string;
  provider: "hetzner" | "oracle" | "local" | "gcp" | "homelab";
  note: string;
}

export const LOCAL_REGION_ID = "local-docker";
export const HOMELAB_REGION_ID = "homelab";
export const HOMELAB_MOTO_REGION_ID = "homelab-moto";
export const HOMELAB_TERMUX_REGION_ID = "homelab-termux";
export const GCP_DEFAULT_REGION_ID = "gcp-us-central1";

/**
 * Puertos de healthcheck / gateway web por harness.
 * PicoClaw gateway: 18790 · ZeroClaw gateway+dashboard: 42617 · OpenClaw gateway+Control UI: 18789.
 */
export function healthPortFor(harness: string): number {
  if (harness === "zeroclaw") return 42617;
  if (harness === "openclaw" || harness === "hermes") return 18789;
  return 18790;
}

/** VM GCP por harness: solo e2-micro (Pico/ZeroClaw) es Always Free. */
export const GCP_HARNESS_MACHINE: Record<HarnessId, { machineType: string; vcpu: number; memoryMb: number; diskGb: number }> = {
  picoclaw: { machineType: "e2-micro", vcpu: 1, memoryMb: 1024, diskGb: 30 },
  zeroclaw: { machineType: "e2-micro", vcpu: 1, memoryMb: 1024, diskGb: 30 },
  openclaw: { machineType: "e2-medium", vcpu: 2, memoryMb: 4096, diskGb: 30 },
  hermes: { machineType: "e2-standard-2", vcpu: 2, memoryMb: 8192, diskGb: 30 },
};

/** Mapeo región de catálogo → región/zona reales de GCP. */
export const GCP_REGION_MAP: Record<string, { region: string; zone: string }> = {
  "gcp-us-central1": { region: "us-central1", zone: "us-central1-a" },
  "gcp-us-west1": { region: "us-west1", zone: "us-west1-a" },
  "gcp-us-east1": { region: "us-east1", zone: "us-east1-b" },
};

/**
 * Regiones de deploy. Hay tres entornos de desarrollo $0 bien distintos:
 * - local-docker: Docker de ESTA Mac (M1), solo para desarrollo rápido del stack.
 * - homelab: laptops/equipos Linux por SSH (testing real de agentes, 24/7 mientras están prendidas).
 * - gcp: VMs e2-micro Always Free (la IPv4 puede facturarse aparte).
 * Las demás son VPS reales de producción.
 */
export const REGIONS: RegionDef[] = [
  { id: LOCAL_REGION_ID, label: "Esta Mac (Docker local · dev)", provider: "local", note: "Desarrollo en este equipo · $0" },
  { id: HOMELAB_REGION_ID, label: "Homelab (laptop Linux · Docker)", provider: "homelab", note: "Testing real en hardware propio · $0" },
  { id: HOMELAB_MOTO_REGION_ID, label: "Moto G3 (postmarketOS · nativo)", provider: "homelab", note: "Mi infra · ZeroClaw/PicoClaw nativo · $0" },
  { id: HOMELAB_TERMUX_REGION_ID, label: "POCO X3 (Termux · nativo)", provider: "homelab", note: "Mi infra · Android sin root · $0" },
  { id: "gcp-us-central1", label: "GCP Iowa (us-central1)", provider: "gcp", note: "" },
  { id: "gcp-us-west1", label: "GCP Oregon (us-west1)", provider: "gcp", note: "" },
  { id: "gcp-us-east1", label: "GCP South Carolina (us-east1)", provider: "gcp", note: "" },
  { id: "hetzner-fsn1", label: "Hetzner Falkenstein", provider: "hetzner", note: "Alemania · producción" },
  { id: "hetzner-nbg1", label: "Hetzner Nuremberg", provider: "hetzner", note: "Alemania · producción" },
  { id: "hetzner-hel1", label: "Hetzner Helsinki", provider: "hetzner", note: "Finlandia · producción" },
  { id: "oracle-arm", label: "Oracle Always Free (ARM)", provider: "oracle", note: "Pruebas · costo $0" },
];

export interface ProviderDef {
  id: string;
  name: string;
  sublabel?: string;
  kind: "byok" | "credits";
  group: "featured" | "more" | "hidden";
  customModel?: boolean;
  baseUrl?: string;
  keyPrefix: string;
  keysUrl: string;
  models: { id: string; label: string; hint?: string }[];
}

/**
 * Proveedores ordenados: primero los más populares (Google, Anthropic, OpenAI,
 * OpenRouter y OpenCode), y en "más proveedores" los soportados que no van arriba
 * (DeepSeek) más una lista de futuros a pedido.
 */
export const PROVIDERS: Record<string, ProviderDef> = {
  google: {
    id: "google",
    name: "Google",
    sublabel: "AI Studio · Gemini",
    kind: "byok",
    group: "featured",
    keyPrefix: "AIza",
    keysUrl: "https://aistudio.google.com/apikey",
    models: [
      { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", hint: "rápido" },
      { id: "gemini-4-neon", label: "Gemini 4 Neon", hint: "potente" },
      { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite", hint: "económico" },
    ],
  },
  anthropic: {
    id: "anthropic",
    name: "Anthropic",
    sublabel: "Claude",
    kind: "byok",
    group: "featured",
    keyPrefix: "sk-ant-",
    keysUrl: "https://console.anthropic.com/settings/keys",
    models: [
      { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", hint: "código" },
      { id: "claude-opus-5-5", label: "Claude Opus 5.5", hint: "potente" },
      { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", hint: "rápido" },
    ],
  },
  openai: {
    id: "openai",
    name: "OpenAI",
    sublabel: "GPT",
    kind: "byok",
    group: "featured",
    keyPrefix: "sk-",
    keysUrl: "https://platform.openai.com/api-keys",
    models: [
      { id: "gpt-6.1-sol", label: "GPT 6.1 Sol", hint: "generalista" },
      { id: "gpt-6-luna", label: "GPT 6 Luna", hint: "económico" },
      { id: "gpt-5.4-mini", label: "GPT 5.4 Mini", hint: "económico" },
    ],
  },
  openrouter: {
    id: "openrouter",
    name: "OpenRouter",
    sublabel: "Un mar de modelos con una sola key",
    kind: "byok",
    group: "featured",
    customModel: true,
    keyPrefix: "sk-or-",
    keysUrl: "https://openrouter.ai/keys",
    models: [
      { id: "anthropic/claude-sonnet-5-5", label: "Claude Sonnet 5.5", hint: "código" },
      { id: "google/gemini-3.8-flash", label: "Gemini 3.8 Flash", hint: "rápido" },
      { id: "openai/gpt-6.1-sol", label: "GPT 6.1 Sol", hint: "generalista" },
      { id: "deepseek/deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash", hint: "económico" },
      { id: "x-ai/grok-4.7", label: "Grok 4.7", hint: "generalista" },
    ],
  },
  "opencode-go": {
    id: "opencode-go",
    name: "OpenCode Go",
    sublabel: "Suscripción $10/mes · API incluida",
    kind: "byok",
    group: "featured",
    customModel: true,
    baseUrl: "https://opencode.ai/inference/go/openai/v1",
    keyPrefix: "oc_sk_",
    keysUrl: "https://opencode.ai/console",
    models: [
      { id: "deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash", hint: "económico" },
      { id: "kimi-k3", label: "Kimi K3", hint: "contexto largo" },
      { id: "kimi-k3.1-pro", label: "Kimi K3.1 Pro", hint: "potente" },
      { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", hint: "rápido" },
      { id: "gemini-4-argon", label: "Gemini 4 Argon", hint: "potente" },
      { id: "grok-4.7", label: "Grok 4.7", hint: "generalista" },
      { id: "gpt-6-luna", label: "GPT 6 Luna", hint: "económico" },
      { id: "glm-5.3", label: "GLM 5.3", hint: "económico" },
      { id: "qwen3.8-max", label: "Qwen3.8 Max", hint: "potente" },
      { id: "minimax-m3", label: "MiniMax M3", hint: "económico" },
    ],
  },
  "opencode-zen": {
    id: "opencode-zen",
    name: "OpenCode Zen",
    sublabel: "Console pay-as-you-go · crédito prepago",
    kind: "byok",
    group: "featured",
    customModel: true,
    baseUrl: "https://opencode.ai/inference/openai/v1",
    keyPrefix: "oc_sk_",
    keysUrl: "https://opencode.ai/console",
    models: [
      { id: "deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash", hint: "económico" },
      { id: "gpt-6.1-sol", label: "GPT 6.1 Sol", hint: "generalista" },
      { id: "gpt-5.4-mini", label: "GPT 5.4 Mini", hint: "económico" },
      { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", hint: "código" },
      { id: "claude-opus-5-5", label: "Claude Opus 5.5", hint: "potente" },
      { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", hint: "rápido" },
      { id: "gemini-4-neon", label: "Gemini 4 Neon", hint: "potente" },
      { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", hint: "rápido" },
      { id: "grok-4.7", label: "Grok 4.7", hint: "generalista" },
      { id: "kimi-k3", label: "Kimi K3", hint: "contexto largo" },
      { id: "glm-5.3", label: "GLM 5.3", hint: "económico" },
      { id: "qwen3.8-max", label: "Qwen3.8 Max", hint: "potente" },
      { id: "mistral-large-4", label: "Mistral Large 4", hint: "generalista" },
      { id: "minimax-m3", label: "MiniMax M3", hint: "económico" },
    ],
  },
  deepseek: {
    id: "deepseek",
    name: "DeepSeek",
    sublabel: "API directa",
    kind: "byok",
    group: "more",
    keyPrefix: "sk-",
    keysUrl: "https://platform.deepseek.com/api_keys",
    models: [
      { id: "deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash", hint: "económico" },
      { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro", hint: "potente" },
    ],
  },
  credits: {
    // Todavía NO es un proveedor ofrecido: nos falta meternos en inferencia/gateway.
    // Se deja definido para no romper agentes demo viejos creados con créditos.
    id: "credits",
    name: "Créditos Agent Factory",
    kind: "credits",
    group: "hidden",
    keyPrefix: "",
    keysUrl: "",
    models: [
      { id: "agent-factory/auto", label: "Auto (rutea al mejor modelo)", hint: "sin API key" },
      { id: "agent-factory/deepseek", label: "DeepSeek vía gateway", hint: "económico" },
      { id: "agent-factory/claude", label: "Claude vía gateway", hint: "código" },
      { id: "agent-factory/gemini", label: "Gemini vía gateway", hint: "rápido" },
    ],
  },
};

/** Los que se muestran siempre arriba en el wizard (en este orden). */
export const FEATURED_PROVIDERS: ProviderDef[] = [
  PROVIDERS.google,
  PROVIDERS.anthropic,
  PROVIDERS.openai,
  PROVIDERS.openrouter,
  PROVIDERS["opencode-go"],
  PROVIDERS["opencode-zen"],
];

/** Más proveedores ya soportados, escondidos en "Ver más proveedores". */
export const MORE_PROVIDERS: ProviderDef[] = [PROVIDERS.deepseek];

/** Todos los proveedores que se pueden elegir hoy (BYOK). */
export const PROVIDER_LIST: ProviderDef[] = [...FEATURED_PROVIDERS, ...MORE_PROVIDERS];

export const SUPPORTED_PROVIDER_IDS = new Set(PROVIDER_LIST.map((p) => p.id));

/** Proveedores que todavía no integramos, listados como "a pedido / próximamente". */
export const UPCOMING_PROVIDERS: { id: string; name: string; note: string }[] = [
  { id: "xai", name: "xAI (Grok)", note: "API directa" },
  { id: "mistral", name: "Mistral AI", note: "Europa" },
  { id: "groq", name: "Groq", note: "ultra rápido" },
  { id: "together", name: "Together AI", note: "open source" },
  { id: "fireworks", name: "Fireworks AI", note: "open source" },
  { id: "cerebras", name: "Cerebras", note: "ultra rápido" },
  { id: "azure-openai", name: "Azure OpenAI", note: "empresas" },
  { id: "bedrock", name: "Amazon Bedrock", note: "empresas" },
  { id: "vertex", name: "Google Vertex AI", note: "empresas" },
  { id: "perplexity", name: "Perplexity", note: "búsqueda web" },
  { id: "cohere", name: "Cohere", note: "empresas" },
  { id: "ollama", name: "Ollama", note: "modelos locales" },
  { id: "lmstudio", name: "LM Studio", note: "modelos locales" },
];

export const CHANNELS: Record<ChannelId, { id: ChannelId; name: string; hint: string }> = {
  telegram: { id: "telegram", name: "Telegram", hint: "Token de @BotFather" },
  whatsapp: { id: "whatsapp", name: "WhatsApp", hint: "Número de WhatsApp Business / bridge" },
  discord: { id: "discord", name: "Discord", hint: "Bot token del Developer Portal" },
  none: { id: "none", name: "Solo web / CLI", hint: "Lo conectás después" },
};

export const CHANNEL_LIST = Object.values(CHANNELS);

export const DEPLOY_STEPS: Record<HarnessId, string[]> = {
  picoclaw: [
    "Validando credenciales y cuota del plan",
    "Reservando servidor con Terraform apply",
    "Cloud-init: instalando Docker, firewall y usuario sin privilegios",
    "Descargando imagen agent-picoclaw y montando volumen /data",
    "Inyectando configuración del modelo y canal",
    "Healthcheck /health OK — agente conectado",
  ],
  zeroclaw: [
    "Validando credenciales y cuota del plan",
    "Reservando servidor con Terraform apply",
    "Cloud-init: instalando Docker, firewall y usuario sin privilegios",
    "Descargando imagen agent-zeroclaw y montando volumen /data",
    "Inyectando configuración del modelo y canal",
    "Healthcheck /health OK — agente conectado",
  ],
  openclaw: [
    "Validando credenciales y cuota del plan",
    "Reservando servidor con Terraform apply (2 vCPU / 2 GB)",
    "Cloud-init: Docker, firewall y runtime read-only",
    "Descargando agent-openclaw + OpenCode worker en volumen separado",
    "Inyectando configuración del modelo y canal",
    "Healthcheck /health OK — gateway y canal conectados",
  ],
  hermes: [
    "Validando credenciales y cuota del plan",
    "Reservando servidor con Terraform apply (2 vCPU / 4 GB)",
    "Cloud-init: Docker, firewall, Playwright y runtime read-only",
    "Descargando agent-hermes + OpenCode worker + browser headless",
    "Inyectando configuración del modelo, memoria y canal",
    "Healthcheck /health OK — subagentes y canal listos",
  ],
};

export const STEP_MS = 2200;

export function planForHarness(harness: HarnessId): PlanTier {
  return HARNESSES[harness].tier;
}

export function regionLabel(id: string): string {
  return REGIONS.find((r) => r.id === id)?.label ?? id;
}

export function formatMoney(cents: number): string {
  const v = cents / 100;
  return v % 1 === 0 ? `$${v}` : `$${v.toFixed(2)}`;
}
