import type { Agent } from "@prisma/client";
import { createHash } from "node:crypto";
import { decryptSecret } from "./crypto";
import { CHANNELS, HARNESSES, PROVIDERS, REGIONS, healthPortFor, type ChannelId, type HarnessId } from "./catalog";

/** Token estable del gateway web de OpenClaw (sirve como credencial del Control UI). */
export function gatewayTokenFor(agent: Pick<Agent, "id">): string {
  return createHash("sha256")
    .update(`openclaw-gateway:${agent.id}:${process.env.APP_SECRET ?? ""}`)
    .digest("hex")
    .slice(0, 32);
}

export interface AgentConfigBundle {
  dockerCompose: string;
  envFile: string;
  cloudInit: string;
  terraformCmd: string;
  agentRunCmd: string;
}

/** Subred Docker determinística por agente OpenClaw: 10.X.Y.0/24 (gateway IP .1). */
export function openclawNetwork(agent: Pick<Agent, "id">): { subnet: string; gatewayIp: string } {
  const h = createHash("sha256").update(`openclaw-net:${agent.id}`).digest();
  const b1 = 16 + (h[0] % 16); // 16..31
  const b2 = 1 + (h[1] % 250); // 1..250
  return { subnet: `10.${b1}.${b2}.0/24`, gatewayIp: `10.${b1}.${b2}.1` };
}

export function openclawTrustedProxies(agent: Pick<Agent, "id">): string {
  return ["127.0.0.1", "::1", openclawNetwork(agent).gatewayIp].join(",");
}

function providerEnv(provider: string, apiKey: string, model: string): Record<string, string> {
  switch (provider) {
    case "openrouter":
      return { MODEL_PROVIDER: "openrouter", OPENROUTER_API_KEY: apiKey, MODEL_ID: model, OPENAI_BASE_URL: "https://openrouter.ai/api/v1" };
    case "deepseek":
      return { MODEL_PROVIDER: "deepseek", DEEPSEEK_API_KEY: apiKey, MODEL_ID: model, OPENAI_BASE_URL: "https://api.deepseek.com/v1" };
    case "google":
      return { MODEL_PROVIDER: "google", GEMINI_API_KEY: apiKey, MODEL_ID: model };
    case "anthropic":
      return { MODEL_PROVIDER: "anthropic", ANTHROPIC_API_KEY: apiKey, MODEL_ID: model };
    case "openai":
      return { MODEL_PROVIDER: "openai", OPENAI_API_KEY: apiKey, MODEL_ID: model };
    case "opencode-go":
      // OpenCode Go: suscripción mensual, endpoint propio. Requiere header x-opencode-session
      // (Hermes >= v0.21.6 y OpenClaw actual lo envían; en PicoClaw/ZeroClaw puede fallar).
      return {
        MODEL_PROVIDER: "opencode-go",
        OPENCODE_API_KEY: apiKey,
        OPENAI_API_KEY: apiKey,
        OPENAI_BASE_URL: "https://opencode.ai/inference/go/openai/v1",
        MODEL_ID: model,
      };
    case "opencode-zen":
      // OpenCode Zen / Console pay-as-you-go (Workspace balance).
      return {
        MODEL_PROVIDER: "opencode-zen",
        OPENCODE_API_KEY: apiKey,
        OPENAI_API_KEY: apiKey,
        OPENAI_BASE_URL: "https://opencode.ai/inference/openai/v1",
        MODEL_ID: model,
      };
    case "credits":
      return {
        MODEL_PROVIDER: "openai",
        OPENAI_API_KEY: "af_live_<virtual-key-del-gateway>",
        OPENAI_BASE_URL: "https://gateway.agentfactory.dev/v1",
        MODEL_ID: model,
        BILLING_MODE: "credits",
      };
    default:
      return {};
  }
}

function channelEnv(channel: string, token: string): Record<string, string> {
  switch (channel) {
    case "telegram":
      return { TELEGRAM_BOT_TOKEN: token, TELEGRAM_ALLOWED_USERS: "" };
    case "whatsapp":
      return { WHATSAPP_BRIDGE_TOKEN: token };
    case "discord":
      return { DISCORD_BOT_TOKEN: token };
    default:
      return { CHANNEL: "cli" };
  }
}

export function generateAgentConfig(agent: Agent): AgentConfigBundle {
  const harness = HARNESSES[agent.harness as HarnessId] ?? HARNESSES.picoclaw;
  const region = REGIONS.find((r) => r.id === agent.region);
  const provider = PROVIDERS[agent.modelProvider];
  const apiKey = agent.modelProvider === "credits" ? "" : decryptSecret(agent.apiKeyEnc);
  const channelToken = decryptSecret(agent.channelTokenEnc);
  const channel = CHANNELS[agent.channel as ChannelId] ?? CHANNELS.none;

  const env: Record<string, string> = {
    AGENT_ID: agent.id,
    AGENT_NAME: agent.name,
    HARNESS: agent.harness,
    IMAGE_TAG: agent.imageTag,
    DATA_DIR: "/data",
    ...providerEnv(agent.modelProvider, apiKey, agent.modelId),
    ...channelEnv(agent.channel, channelToken),
    DELEGATE_CODE_TO_OPENCODE: String(agent.opencodeEnabled),
    OPENCODE_MODEL: agent.opencodeEnabled ? agent.modelId : "",
    ALLOW_SELF_MODIFY: "false",
    TZ: "America/Argentina/Buenos_Aires",
    ...(agent.harness === "openclaw"
      ? { OPENCLAW_GATEWAY_TOKEN: gatewayTokenFor(agent), OPENCLAW_TRUSTED_PROXIES: openclawTrustedProxies(agent) }
      : {}),
  };

  const envFile = Object.entries(env)
    .filter(([, v]) => v !== "")
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const memLimit = harness.memoryMb;
  const port = healthPortFor(agent.harness);
  const isHermes = agent.harness === "hermes";
  // OpenClaw (imagen node) no trae wget: healthcheck con fetch nativo de Node 24.
  // Hermes (s6 + gateway Python) no expone /health HTTP: chequeamos el proceso del gateway.
  const healthcheck =
    agent.harness === "openclaw"
      ? `test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:${port}/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]`
      : isHermes
        ? `test: ["CMD", "sh", "-c", "pgrep -f 'from hermes_cli.main import main' >/dev/null || exit 1"]`
        : `test: ["CMD", "sh", "-c", "wget -qO- http://127.0.0.1:${port}/health || exit 1"]`;
  // Volumen persistente con bind mount relativo al directorio del agente (./data).
  // Así los datos sobreviven a recrear el contenedor y se migran con un simple rsync/copia.
  const dockerCompose = `# Generado por Agent Factory para ${agent.name} (${harness.name})
# Runtime read-only: el agente NO puede modificar su propio código.
# Único volumen escribible: ./data -> /data (memoria, logs, skills, conversaciones)
services:
  ${agent.harness}:
    image: ${harness.image}:${agent.imageTag}
    container_name: af-${agent.harness}-${agent.id.slice(0, 8)}
    restart: unless-stopped
${isHermes ? "" : `    read_only: true
    tmpfs:
      - /tmp:size=128m
`}    env_file:
      - .env
${isHermes ? `    environment:
      - HERMES_UID=1000
      - HERMES_GID=1000
` : ""}    # DNS explícito: evita que el resolver embebido de Docker quede apuntando a un
    # upstream inválido tras un corte de luz/red (EAI_AGAIN / ESERVFAIL en los agentes).
    dns:
      - 1.1.1.1
      - 8.8.8.8
    volumes:
      - ${isHermes ? "./data:/opt/data" : "./data:/data"}
    mem_limit: ${memLimit}m
    cpus: ${harness.vcpu}
    security_opt:
      - no-new-privileges:true
${isHermes ? "" : `    cap_drop:
      - ALL
`}    healthcheck:
      ${healthcheck}
      interval: ${agent.harness === "openclaw" ? "20s" : isHermes ? "30s" : "15s"}
      timeout: ${agent.harness === "openclaw" ? "10s" : "5s"}
      retries: ${agent.harness === "openclaw" ? "12" : isHermes ? "5" : "3"}
      start_period: ${agent.harness === "openclaw" ? "90s" : isHermes ? "60s" : "20s"}
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "3"
${agent.opencodeEnabled ? opencodeService(agent, harness.memoryMb) : ""}${
    agent.harness === "openclaw"
      ? `networks:
  default:
    ipam:
      config:
        - subnet: ${openclawNetwork(agent).subnet}
`
      : ""
  }`;

  const tfRegion = region?.provider === "oracle" ? "oracle-arm" : agent.region;
  const terraformCmd = `cd infra/terraform/hetzner && terraform apply \\
  -var="agent_id=${agent.id}" \\
  -var="agent_name=${agent.name}" \\
  -var="harness=${agent.harness}" \\
  -var="image=${harness.image}:${agent.imageTag}" \\
  -var="region=${tfRegion === "oracle-arm" ? "fsn1" : tfRegion.replace("hetzner-", "")}" \\
  -var="server_type=${harness.serverType}" \\
  -var="plan_memory_mb=${harness.memoryMb}"`;

  const cloudInit = `#cloud-config
# cloud-init que inyecta Terraform al crear la VPS del agente "${agent.name}"
package_update: true
packages: [docker.io, docker-compose-v2, ufw, git, curl, fail2ban]
write_files:
  - path: /opt/agent/.env
    permissions: "0600"
    content: |
${envFile
  .split("\n")
  .map((l) => `      ${l}`)
  .join("\n")}
  - path: /opt/agent/docker-compose.yml
    permissions: "0600"
    content: |
${dockerCompose
  .split("\n")
  .map((l) => `      ${l}`)
  .join("\n")}
  - path: /usr/local/bin/af-healthcheck
    permissions: "0755"
    content: |
      #!/bin/sh
      # watchdog: si el contenedor entra en crash loop, alerta y reinicia con la imagen estable
      docker inspect --format '{{.State.Status}}' $(docker ps -aq --filter name=af-${agent.harness}) | grep -q running || \\
        logger -t af-watchdog "agente ${agent.name} caido - rollback a imagen estable"
runcmd:
  - ufw default deny incoming && ufw allow 22/tcp && ufw --force enable
  - sysctl -w vm.swappiness=10
  - mkdir -p /opt/agent && cd /opt/agent
  - git init --quiet /data/skills 2>/dev/null || true
  - docker compose up -d
  - systemctl enable --now cron
  - echo "af-agent ${agent.name} (${harness.name}) listo — region ${region?.label ?? agent.region}, canal ${channel.name}" > /var/log/af-bootstrap.log`;

  const agentRunCmd = `# Delegación de tareas de código a OpenCode (worker aislado)
docker compose exec opencode opencode run --model "${agent.modelId}" "$PROMPT"`;

  return { dockerCompose, envFile, cloudInit, terraformCmd, agentRunCmd };
}

function opencodeService(agent: Agent, agentMemoryMb: number): string {
  const workerMem = Math.max(512, Math.round(agentMemoryMb * 0.4));
  return `
  # Worker de código aislado: el orquestador lo invoca y sólo recibe el resumen final
  opencode:
    image: ghcr.io/nelsoncabrera06/agent-opencode:${agent.imageTag}
    container_name: af-opencode-${agent.id.slice(0, 8)}
    restart: unless-stopped
    read_only: true
    tmpfs:
      - /tmp:size=256m
    env_file:
      - .env
    environment:
      - OPENCODE_MODE=non-interactive
      - OPENCODE_TIMEOUT_SECONDS=900
    volumes:
      - ./workspaces:/workspaces
    working_dir: /workspaces
    mem_limit: ${workerMem}m
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
`;
}
