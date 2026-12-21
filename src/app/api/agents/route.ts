import { prisma } from "@/lib/db";
import { requireUser, requireWritableUser } from "@/lib/auth";
import { hintSecret, encryptSecret } from "@/lib/crypto";
import { CHANNELS, DEPLOY_STEPS, GCP_DEFAULT_REGION_ID, HARNESSES, HOMELAB_REGION_ID, LOCAL_REGION_ID, PROVIDERS, REGIONS, SUPPORTED_PROVIDER_IDS, healthPortFor, type ChannelId, type HarnessId } from "@/lib/catalog";
import { syncAgents } from "@/lib/provisioner";
import { allocateLocalPort, containerName, deployLocalAgent, getZeroClawPairingCode, isLocalDockerMode, localImageFor, localImageForAgent } from "@/lib/local-docker";
import { gcpMachineType, gcpSupportedHarness, isGcpMode, launchGcpDeploy } from "@/lib/gcp-provisioner";
import { homelabImageTag, homelabSupportedHarness, isHomelabMode, launchHomelabDeploy } from "@/lib/homelab";
import { enqueueJob, isWorkerMode } from "@/lib/jobs";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";
import { canUseProvider, isAdminRole } from "@/lib/roles";
import { createPaddleCheckout } from "@/lib/paddle";

function formatPlanPrice(cents: number): string {
  return `$${(cents / 100).toFixed(0)}`;
}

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
    const user = await requireWritableUser();
    const body = await readJson(req);

    const name = str(body.name, 60);
    const harnessId = str(body.harness, 20) as HarnessId;
    const providerId = str(body.modelProvider, 20);
    const modelId = str(body.modelId, 120);
    const channelId = (str(body.channel, 20) || "none") as ChannelId;
    // DEPLOY_MODE solo define la región por defecto; el destino real lo elige la región.
    const localMode = isLocalDockerMode();
    const gcpMode = isGcpMode();
    const homelabMode = isHomelabMode();
    const regionId =
      str(body.region, 30) ||
      (localMode ? LOCAL_REGION_ID : homelabMode ? HOMELAB_REGION_ID : gcpMode ? GCP_DEFAULT_REGION_ID : LOCAL_REGION_ID);
    const apiKey = str(body.apiKey, 300);
    const channelToken = str(body.channelToken, 300);
    const notes = str(body.notes, 500);
    const opencodeEnabled = body.opencodeEnabled !== false;
    const wantsWebLauncher = body.webLauncher !== false;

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
    const deployProvider = region.provider;
    // Gating por rol: las regiones de desarrollo usan credenciales del admin.
    if (!canUseProvider(user.role, deployProvider)) {
      return fail("Las regiones Docker local, Homelab y GCP son solo para administradores. Próximamente vas a poder desplegar en producción.", 403);
    }
    // Validación por proveedor de la región elegida (no por DEPLOY_MODE).
    if (isWorkerMode() && (deployProvider === "local" || deployProvider === "gcp")) {
      return fail("Con el worker en el POCO solo se puede deployar en POCO X3, Moto G3 o Homelab.");
    }
    if (deployProvider === "hetzner" || deployProvider === "oracle") {
      if (process.env.DEPLOY_MODE !== "demo") {
        return fail("Hetzner/Oracle todavía no están habilitados (próximamente en producción). Elegí Homelab, GCP o Docker local.");
      }
    } else if (deployProvider === "local" && !localImageFor(harness.id)) {
      return fail(`En Docker local no hay imagen para ${harness.name}. Elegí PicoClaw, ZeroClaw u OpenClaw.`);
    } else if (deployProvider === "gcp" && !gcpSupportedHarness(harness.id)) {
      return fail("En GCP están soportados PicoClaw/ZeroClaw (e2-micro), OpenClaw (e2-medium 4 GB) y Hermes (e2-standard-2 8 GB).");
    } else if (deployProvider === "homelab" && !homelabSupportedHarness(harness.id, region.id)) {
      return fail(
        region.id === "homelab-moto"
          ? "En el Moto G3 (1 GB RAM, postmarketOS nativo) solo están soportados ZeroClaw y PicoClaw (OpenClaw/Hermes no entran)."
          : region.id === "homelab-termux"
            ? "En el POCO X3 (Termux sin root) están soportados Hermes, ZeroClaw, PicoClaw y OpenClaw."
            : "En Homelab están soportados PicoClaw, ZeroClaw, OpenClaw y Hermes."
      );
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

    // Web launcher: solo en modo local-docker (en homelab/GCP el web UI va por túnel).
    // ZeroClaw y OpenClaw siempre traen web UI en su imagen; PicoClaw elige launcher o gateway.
    const webLauncher =
      deployProvider === "local" &&
      (harness.id === "zeroclaw" || harness.id === "openclaw" || (harness.id === "picoclaw" && wantsWebLauncher));
    const webPort = webLauncher ? await allocateLocalPort() : null;

    // Los usuarios comunes pagan la suscripción del agente vía Paddle; los admins (entorno de desarrollo/pruebas) no.
    const needsPayment = !isAdminRole(user.role);

    const agent = await prisma.agent.create({
      data: {
        userId: user.id,
        name,
        harness: harness.id,
        planTier: harness.tier,
        status: needsPayment ? "pending_payment" : deployProvider === "gcp" || deployProvider === "homelab" ? (isWorkerMode() ? "queued" : "provisioning") : "queued",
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
        imageTag: deployProvider === "gcp" || deployProvider === "homelab" ? homelabImageTag(harness.id) : "latest",
        monthlyPriceCents: harness.priceCents,
        // En local-docker/homelab/GCP todavía no existe la imagen del worker OpenCode.
        opencodeEnabled:
          deployProvider === "local" || deployProvider === "gcp" || deployProvider === "homelab" ? false : opencodeEnabled,
        webLauncher,
        webPort,
        notes: notes || null,
        events: {
          create: {
            level: "info",
            message: needsPayment
              ? `Solicitud recibida: ${harness.name} en ${region.label} · modelo ${provider.name} (${modelId}) · canal ${channel.name}. Esperando pago de la suscripción.`
              : `Solicitud recibida: ${harness.name} en ${region.label} · modelo ${provider.name} (${modelId}) · canal ${channel.name}`,
          },
        },
      },
      include: { events: true },
    });

    if (needsPayment) {
      let checkoutUrl: string | null = null;
      try {
        const checkout = await createPaddleCheckout({ planTier: harness.tier, userId: user.id, agentId: agent.id });
        checkoutUrl = checkout.url;
        await prisma.agentEvent.create({
          data: {
            agentId: agent.id,
            level: "info",
            message: `Checkout de Paddle generado (${formatPlanPrice(harness.priceCents)}/mes). Completá el pago para activar y desplegar el agente.`,
          },
        });
      } catch (e) {
        console.error("[agents] paddle checkout:", e);
        await prisma.agentEvent.create({
          data: {
            agentId: agent.id,
            level: "error",
            message: `No se pudo iniciar el pago con Paddle: ${e instanceof Error ? e.message : "error"}. Reintentá desde el detalle del agente.`,
          },
        });
      }
      return ok({ agent, checkoutUrl }, 201);
    }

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

    if (deployProvider === "local") {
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
                harness.id === "zeroclaw" || harness.id === "openclaw"
                  ? `Webchat/dashboard activado en http://localhost:${webPort} (solo 127.0.0.1)`
                  : `Web launcher activado en http://localhost:${webPort} (solo 127.0.0.1)`
              ),
            ]
          : []),
        push("info", `Esperando healthcheck /health en :${healthPortFor(harness.id)}`),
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
        // ZeroClaw/OpenClaw: credencial web (pairing code / gateway token) una sola vez en la respuesta.
        const pairingCode =
          agent.harness === "zeroclaw"
            ? await getZeroClawPairingCode(agent)
            : agent.harness === "openclaw"
              ? (await import("@/lib/config-generator")).gatewayTokenFor(agent)
              : null;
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

    if (deployProvider === "gcp") {
      // Deploy real asíncrono: el detalle hace polling de GET /api/agents/[id].
      await prisma.agentEvent.create({
        data: {
          agentId: agent.id,
          level: "info",
          message: `Modo GCP: deploy real en VM ${gcpMachineType(harness.id)} (${region.label}, imagen ${harness.image}:${agent.imageTag}).`,
        },
      });
      void launchGcpDeploy(agent.id);
      return ok({ agent }, 201);
    }

    if (deployProvider === "homelab") {
      // Deploy real asíncrono por SSH a la laptop/PC del homelab.
      await prisma.agentEvent.create({
        data: {
          agentId: agent.id,
          level: "info",
          message:
            region.id === "homelab-moto"
              ? `Modo Moto G3: deploy nativo por SSH sin Docker (${region.label}, ZeroClaw ${agent.imageTag}).`
              : region.id === "homelab-termux"
                ? `Modo Termux: deploy nativo por SSH sin root ni Docker (${region.label}, ${harness.name} aarch64).`
                : `Modo homelab: deploy real por SSH (${region.label}, imagen ${harness.image}:${agent.imageTag}).`,
        },
      });
      if (isWorkerMode()) {
        await enqueueJob("deploy", agent.id);
        await prisma.agentEvent.create({
          data: {
            agentId: agent.id,
            level: "info",
            message: "Trabajo encolado en Turso para el worker del POCO (polling)…",
          },
        });
      } else {
        void launchHomelabDeploy(agent.id);
      }
      return ok({ agent }, 201);
    }

    return ok({ agent }, 201);
  });
}
