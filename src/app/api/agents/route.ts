import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { hintSecret, encryptSecret } from "@/lib/crypto";
import { CHANNELS, DEPLOY_STEPS, GCP_DEFAULT_REGION_ID, HARNESSES, LOCAL_REGION_ID, PROVIDERS, REGIONS, SUPPORTED_PROVIDER_IDS, type ChannelId, type HarnessId } from "@/lib/catalog";
import { syncAgents } from "@/lib/provisioner";
import { allocateLocalPort, containerName, deployLocalAgent, getZeroClawPairingCode, isLocalDockerMode, localImageFor, localImageForAgent } from "@/lib/local-docker";
import { gcpSupportedHarness, isGcpMode, launchGcpDeploy } from "@/lib/gcp-provisioner";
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
    const localMode = isLocalDockerMode();
    const gcpMode = isGcpMode();
    const regionId =
      str(body.region, 30) || (localMode ? LOCAL_REGION_ID : gcpMode ? GCP_DEFAULT_REGION_ID : "hetzner-fsn1");
    const apiKey = str(body.apiKey, 300);
    const channelToken = str(body.channelToken, 300);
    const notes = str(body.notes, 500);
    const opencodeEnabled = body.opencodeEnabled !== false;
    const wantsWebLauncher = body.webLauncher !== false;

    const harness = HARNESSES[harnessId];
    if (!harness) return fail("Harness inválido");
    if (localMode && !localImageFor(harness.id)) {
      return fail(`En modo local-docker por ahora solo está la imagen real de PicoClaw. Elegí PicoClaw o volvé a DEPLOY_MODE=demo.`);
    }
    if (gcpMode && !gcpSupportedHarness(harness.id)) {
      return fail("En modo GCP (e2-micro, 1 GB RAM) por ahora solo están soportados PicoClaw y ZeroClaw.");
    }
    if (!name || name.length < 2) return fail("Ponele un nombre al agente");
    const provider = PROVIDERS[providerId];
    if (!provider || !SUPPORTED_PROVIDER_IDS.has(providerId)) {
      return fail("Ese proveedor todavía no está disponible. Elegí uno de la lista o pedinos que lo sumemos.");
    }
    if (!modelId) return fail("Elegí un modelo");
    const channel = CHANNELS[channelId];
    if (!channel) return fail("Canal inválido");
    let region = REGIONS.find((r) => r.id === regionId);
    if (!region) return fail("Región inválida");
    if (localMode && region.provider !== "local") {
      // Wizard viejo en caché o cliente que manda región cloud: en modo local
      // el deploy siempre va a Docker local.
      region = REGIONS.find((r) => r.id === LOCAL_REGION_ID) ?? region;
    }
    if (gcpMode && region.provider !== "gcp") {
      region = REGIONS.find((r) => r.id === GCP_DEFAULT_REGION_ID) ?? region;
    }

    const isKnownModel = provider.models.some((m) => m.id === modelId);
    if (!provider.customModel && !isKnownModel) return fail("Modelo inválido para el proveedor elegido");

    if (!apiKey || apiKey.length < 12) return fail("Pegá una API key válida del proveedor elegido");
    if (provider.keyPrefix && !apiKey.startsWith(provider.keyPrefix)) {
      return fail(`La API key de ${provider.name} suele empezar con "${provider.keyPrefix}". Revisala.`);
    }
    if (channelId !== "none" && channelToken.length < 6) {
      return fail(`Falta el token de ${channel.name}`);
    }

    // Web launcher (PicoClaw Launcher): solo tiene efecto en modo local-docker por ahora.
    // ZeroClaw siempre publica su dashboard en local (misma imagen); PicoClaw elige
    // entre imagen gateway liviana o launcher.
    const webLauncher = localMode && (harness.id === "zeroclaw" || (harness.id === "picoclaw" && wantsWebLauncher));
    const webPort = webLauncher ? await allocateLocalPort() : null;

    const agent = await prisma.agent.create({
      data: {
        userId: user.id,
        name,
        harness: harness.id,
        planTier: harness.tier,
        status: gcpMode ? "provisioning" : "queued",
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
        imageTag: gcpMode ? (harness.id === "zeroclaw" ? "0.9.1" : "0.3.1") : "latest",
        monthlyPriceCents: harness.priceCents,
        // En local-docker/GCP todavía no existe la imagen del worker OpenCode.
        opencodeEnabled: localMode || gcpMode ? false : opencodeEnabled,
        webLauncher,
        webPort,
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

    if (localMode) {
      const image = localImageForAgent(agent) ?? localImageFor(harness.id)!;
      const logs: string[] = [];
      const push = (level: string, message: string) => {
        logs.push(message);
        return { agentId: agent.id, level, message };
      };
      const pendingEvents = [
        push("info", "Modo local-docker: generando .env y docker-compose.yml en .af-deploy/"),
        push("info", `Levantando contenedor real en Docker local (imagen ${image})`),
        ...(webLauncher && webPort
          ? [
              push(
                "info",
                harness.id === "zeroclaw"
                  ? `Webchat/dashboard activado en http://localhost:${webPort} (solo 127.0.0.1)`
                  : `Web launcher activado en http://localhost:${webPort} (solo 127.0.0.1)`
              ),
            ]
          : []),
        push("info", `Esperando healthcheck /health en :${harness.id === "zeroclaw" ? 42617 : 18790}`),
      ];
      if (opencodeEnabled) {
        pendingEvents.push(
          push("warn", "Worker OpenCode no disponible en modo local todavía: se desactivó para este agente.")
        );
      }

      const deployed = await deployLocalAgent(agent);
      if (deployed.ok) {
        pendingEvents.push(
          push(
            "success",
            `Agente "${agent.name}" online en Docker local. Contenedor ${containerName(agent)} · healthcheck OK · volumen /data persistente.${webLauncher && webPort ? ` Webchat: http://localhost:${webPort}` : ""}`
          )
        );
        const updated = await prisma.agent.update({
          where: { id: agent.id },
          data: {
            status: "running",
            deployStep: (DEPLOY_STEPS[harness.id] ?? DEPLOY_STEPS.picoclaw).length,
            events: { create: pendingEvents.map(({ level, message }) => ({ level, message })) },
          },
          include: { events: { orderBy: { createdAt: "asc" } } },
        });
        // ZeroClaw: el pairing code se genera al arrancar el gateway; lo devolvemos una
        // sola vez en la respuesta del deploy para mostrarlo en el panel.
        const pairingCode = agent.harness === "zeroclaw" ? await getZeroClawPairingCode(agent) : null;
        return ok({ agent: updated, pairingCode }, 201);
      }

      pendingEvents.push(
        push("error", `Deploy local falló: ${deployed.error ?? "error desconocido"}${deployed.logs ? `\n${deployed.logs}` : ""}`)
      );
      const failed = await prisma.agent.update({
        where: { id: agent.id },
        data: {
          status: "failed",
          events: { create: pendingEvents.map(({ level, message }) => ({ level, message })) },
        },
        include: { events: { orderBy: { createdAt: "asc" } } },
      });
      return ok({ agent: failed }, 201);
    }

    if (gcpMode) {
      // Deploy real asíncrono: el detalle hace polling de GET /api/agents/[id].
      await prisma.agentEvent.create({
        data: {
          agentId: agent.id,
          level: "info",
          message: `Modo GCP: deploy real en VM e2-micro (${region.label}, imagen ${harness.image}:${agent.imageTag}).`,
        },
      });
      void launchGcpDeploy(agent.id);
      return ok({ agent }, 201);
    }

    return ok({ agent }, 201);
  });
}
