import { PrismaClient } from "@prisma/client";
import { PrismaLibSQL } from "@prisma/adapter-libsql";
import crypto from "crypto";

const prisma = process.env.TURSO_DATABASE_URL
  ? new PrismaClient({
      adapter: new PrismaLibSQL({
        url: process.env.TURSO_DATABASE_URL,
        authToken: process.env.TURSO_AUTH_TOKEN,
      }),
    })
  : new PrismaClient();
const SECRET = process.env.APP_SECRET ?? "dev-secret-change-me";

function encrypt(plain: string): string {
  const key = crypto.scryptSync(SECRET, "agent-factory-keys", 32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv.toString("base64"), cipher.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  return `${salt}:${crypto.scryptSync(password, salt, 64).toString("hex")}`;
}

const DEMO_EMAIL = "invitado@agentfactory.dev";

async function seedAccount(opts: {
  email: string;
  name: string;
  company: string;
  role: string;
  password: string;
  creditsCents: number;
}) {
  await prisma.user.deleteMany({ where: { email: opts.email } });

  const user = await prisma.user.create({
    data: {
      email: opts.email,
      name: opts.name,
      company: opts.company,
      role: opts.role,
      passwordHash: hashPassword(opts.password),
      creditsCents: opts.creditsCents,
    },
  });

  const past = (min: number) => new Date(Date.now() - min * 60_000);

  const hermes = await prisma.agent.create({
    data: {
      userId: user.id,
      name: "Hermes Ventas",
      harness: "hermes",
      planTier: "power",
      status: "running",
      deployStep: 6,
      deployStartedAt: past(60 * 24 * 3),
      modelProvider: "openrouter",
      modelId: "anthropic/claude-sonnet-4.5",
      apiKeyEnc: encrypt("sk-or-v1-demo-0000000000000000"),
      apiKeyHint: "sk-o…0000",
      channel: "telegram",
      channelTokenEnc: encrypt("123456789:AAFakeTokenDemoAgentFactory"),
      region: "hetzner-fsn1",
      serverType: "cax21",
      imageTag: "1.4.2",
      monthlyPriceCents: 3900,
      opencodeEnabled: true,
      notes: "Agente comercial con memoria de clientes y subagentes.",
      createdAt: past(60 * 24 * 3),
    },
  });

  await prisma.agentEvent.createMany({
    data: [
      { agentId: hermes.id, message: "Servidor creado en Hetzner Falkenstein (cax21, 2 vCPU / 4 GB)", level: "info", createdAt: past(60 * 24 * 3) },
      { agentId: hermes.id, message: "Runtime read-only + volumen /data + worker OpenCode desplegados", level: "info", createdAt: past(60 * 24 * 3 - 1) },
      { agentId: hermes.id, message: "Canal Telegram conectado · modelo anthropic/claude-sonnet-4.5 vía OpenRouter", level: "info", createdAt: past(60 * 24 * 3 - 2) },
      { agentId: hermes.id, message: "Agente online. 3 skills aprendidas, 2 subagentes activos.", level: "success", createdAt: past(60 * 24 * 3 - 2) },
      { agentId: hermes.id, message: "Deploy de imagen 1.4.2 promovido tras canary OK (healthcheck 10s)", level: "success", createdAt: past(60 * 20) },
    ],
  });

  const openclaw = await prisma.agent.create({
    data: {
      userId: user.id,
      name: "OpenClaw Soporte",
      harness: "openclaw",
      planTier: "pro",
      status: "running",
      deployStep: 6,
      deployStartedAt: past(60 * 24 * 8),
      modelProvider: "deepseek",
      modelId: "deepseek-chat",
      apiKeyEnc: encrypt("sk-demo-deepseek-0000000000000000"),
      apiKeyHint: "sk-d…0000",
      channel: "whatsapp",
      channelTokenEnc: encrypt("whatsapp-bridge-demo-token"),
      region: "hetzner-nbg1",
      serverType: "cax11",
      imageTag: "1.4.2",
      monthlyPriceCents: 2400,
      opencodeEnabled: true,
      notes: "Atención por WhatsApp; delega cambios de código a OpenCode.",
      createdAt: past(60 * 24 * 8),
    },
  });

  await prisma.agentEvent.createMany({
    data: [
      { agentId: openclaw.id, message: "Servidor creado en Hetzner Nuremberg (cax11, 2 vCPU / 2 GB)", level: "info", createdAt: past(60 * 24 * 8) },
      { agentId: openclaw.id, message: "Canal WhatsApp conectado · modelo deepseek-chat directo", level: "info", createdAt: past(60 * 24 * 8 - 1) },
      { agentId: openclaw.id, message: "Agente online.", level: "success", createdAt: past(60 * 24 * 8 - 2) },
    ],
  });

  const picoclaw = await prisma.agent.create({
    data: {
      userId: user.id,
      name: "PicoClaw Recordatorios",
      harness: "picoclaw",
      planTier: "lite",
      status: "stopped",
      deployStep: 6,
      deployStartedAt: past(60 * 24 * 12),
      modelProvider: "credits",
      modelId: "agent-factory/deepseek",
      apiKeyHint: "af_l…gateway",
      channel: "telegram",
      channelTokenEnc: encrypt("987654321:AAFakeTokenPicoDemo"),
      region: "hetzner-hel1",
      serverType: "cax11",
      imageTag: "1.3.0",
      monthlyPriceCents: 1200,
      opencodeEnabled: false,
      notes: "Cronjobs diarios de recordatorios. Detenido temporalmente.",
      createdAt: past(60 * 24 * 12),
    },
  });

  await prisma.agentEvent.createMany({
    data: [
      { agentId: picoclaw.id, message: "Agente online en Helsinki con créditos del gateway.", level: "success", createdAt: past(60 * 24 * 12) },
      { agentId: picoclaw.id, message: "Detenido por el usuario (el volumen /data se conserva).", level: "warn", createdAt: past(60 * 24 * 2) },
    ],
  });

  const invoiceData = [
    { number: "AF-2026-0012", description: "Plan Power · Hermes Ventas", amountCents: 3900, period: "2026-12", agentId: hermes.id, createdAt: past(60 * 24 * 3) },
    { number: "AF-2026-0011", description: "Plan Pro · OpenClaw Soporte", amountCents: 2400, period: "2026-12", agentId: openclaw.id, createdAt: past(60 * 24 * 8) },
    { number: "AF-2026-0010", description: "Plan Lite · PicoClaw Recordatorios", amountCents: 1200, period: "2026-12", agentId: picoclaw.id, createdAt: past(60 * 24 * 12) },
    { number: "AF-2026-0009", description: "Recarga de créditos gateway ($20 + 25% markup)", amountCents: 2500, period: "2026-11", agentId: null, createdAt: past(60 * 24 * 15) },
  ];
  for (const inv of invoiceData) {
    const number = opts.role === "demo" ? inv.number.replace("AF-2026-", "AF-DEMO-") : inv.number;
    await prisma.invoice.create({ data: { ...inv, number, userId: user.id } });
  }

  await prisma.ledgerEntry.createMany({
    data: [
      { userId: user.id, type: "topup", amountCents: 2500, description: "Recarga de créditos ($20 + 25% markup)", createdAt: past(60 * 24 * 15) },
      { userId: user.id, type: "usage", amountCents: -650, description: "Consumo gateway · PicoClaw Recordatorios", createdAt: past(60 * 24 * 4) },
    ],
  });

  await prisma.ticket.create({
    data: {
      userId: user.id,
      subject: "Conectar Hermes a un grupo de Telegram",
      body: "Quiero que el agente responda en un grupo y no sólo en privado. ¿Se puede configurar?",
      status: "resolved",
      reply: "Listo: habilitamos el grupo en TELEGRAM_ALLOWED_USERS y reiniciamos el contenedor. ¡Ya está respondiendo!",
      createdAt: past(60 * 30),
    },
  });

  return user;
}

async function main() {
  if (process.env.SEED_DEMO_ONLY !== "1") {
    await seedAccount({
      email: "demo@agentfactory.dev",
      name: "Nelson Cabrera",
      company: "Agent Factory Demo",
      role: "admin",
      password: "demo1234",
      creditsCents: 1850,
    });
  }
  await seedAccount({
    email: DEMO_EMAIL,
    name: "Visitante Demo",
    company: "Modo demo",
    role: "demo",
    password: "demo1234",
    creditsCents: 1850,
  });
  console.log("Seed listo:");
  console.log("  admin: demo@agentfactory.dev / demo1234");
  console.log("  demo (solo lectura):", DEMO_EMAIL, "/ demo1234");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
