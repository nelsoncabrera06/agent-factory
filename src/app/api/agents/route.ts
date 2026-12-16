import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { hintSecret, encryptSecret } from "@/lib/crypto";
import { CHANNELS, HARNESSES, PROVIDERS, REGIONS, SUPPORTED_PROVIDER_IDS, type ChannelId, type HarnessId } from "@/lib/catalog";
import { syncAgents } from "@/lib/provisioner";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";

export async function GET() {
  return withErrors(async () => {
    const user = await requireUser();
    const agents = await prisma.agent.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: { events: { orderBy: { createdAt: "asc" } } },
    });
    const synced = await syncAgents(agents);
    return ok({ agents: synced });
  });
}

export async function POST(req: Request) {
  return withErrors(async () => {
    const user = await requireUser();
    const body = await readJson(req);

    const name = str(body.name, 60);
    const harnessId = str(body.harness, 20) as HarnessId;
    const providerId = str(body.modelProvider, 20);
    const modelId = str(body.modelId, 120);
    const channelId = (str(body.channel, 20) || "none") as ChannelId;
    const regionId = str(body.region, 30) || "hetzner-fsn1";
    const apiKey = str(body.apiKey, 300);
    const channelToken = str(body.channelToken, 300);
    const notes = str(body.notes, 500);
    const opencodeEnabled = body.opencodeEnabled !== false;

    const harness = HARNESSES[harnessId];
    if (!harness) return fail("Harness inválido");
    if (!name || name.length < 2) return fail("Ponele un nombre al agente");
    const provider = PROVIDERS[providerId];
    if (!provider || !SUPPORTED_PROVIDER_IDS.has(providerId)) {
      return fail("Ese proveedor todavía no está disponible. Elegí uno de la lista o pedinos que lo sumemos.");
    }
    if (!modelId) return fail("Elegí un modelo");
    const channel = CHANNELS[channelId];
    if (!channel) return fail("Canal inválido");
    const region = REGIONS.find((r) => r.id === regionId);
    if (!region) return fail("Región inválida");

    const isKnownModel = provider.models.some((m) => m.id === modelId);
    if (!provider.customModel && !isKnownModel) return fail("Modelo inválido para el proveedor elegido");

    if (!apiKey || apiKey.length < 12) return fail("Pegá una API key válida del proveedor elegido");
    if (provider.keyPrefix && !apiKey.startsWith(provider.keyPrefix)) {
      return fail(`La API key de ${provider.name} suele empezar con "${provider.keyPrefix}". Revisala.`);
    }
    if (channelId !== "none" && channelToken.length < 6) {
      return fail(`Falta el token de ${channel.name}`);
    }

    const agent = await prisma.agent.create({
      data: {
        userId: user.id,
        name,
        harness: harness.id,
        planTier: harness.tier,
        status: "queued",
        deployStartedAt: new Date(),
        deployStep: 0,
        modelProvider: provider.id,
        modelId,
        apiKeyEnc: provider.kind === "byok" ? encryptSecret(apiKey) : null,
        apiKeyHint: provider.kind === "byok" ? hintSecret(apiKey) : "af_l…gateway",
        channel: channel.id,
        channelTokenEnc: channelToken ? encryptSecret(channelToken) : null,
        region: region.id,
        serverType: harness.serverType,
        imageTag: "latest",
        monthlyPriceCents: harness.priceCents,
        opencodeEnabled,
        notes: notes || null,
        events: {
          create: {
            level: "info",
            message: `Solicitud recibida: ${harness.name} en ${region.label} · modelo ${provider.name} (${modelId}) · canal ${channel.name}`,
          },
        },
      },
      include: { events: true },
    });

    const period = new Date().toISOString().slice(0, 7);
    await prisma.invoice.create({
      data: {
        userId: user.id,
        agentId: agent.id,
        number: `AF-${period.replace("-", "")}-${String(Math.floor(Math.random() * 9000) + 1000)}`,
        description: `Plan ${harness.tier[0].toUpperCase()}${harness.tier.slice(1)} · ${name}`,
        amountCents: harness.priceCents,
        status: "paid",
        period,
      },
    });

    return ok({ agent }, 201);
  });
}
