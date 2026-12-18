import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { syncAgent } from "@/lib/provisioner";
import { AgentDetail, type AgentDetailData, type AgentEventData } from "@/components/agent-detail";

export const dynamic = "force-dynamic";

export default async function AgentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ pairing?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { id } = await params;
  const { pairing } = await searchParams;

  const found = await prisma.agent.findUnique({ where: { id } });
  if (!found || found.userId !== user.id) notFound();

  const synced = await syncAgent(found);
  const events = await prisma.agentEvent.findMany({ where: { agentId: id }, orderBy: { createdAt: "asc" } });

  const agent: AgentDetailData = {
    id: synced.id,
    name: synced.name,
    harness: synced.harness,
    planTier: synced.planTier,
    status: synced.status,
    modelProvider: synced.modelProvider,
    modelId: synced.modelId,
    channel: synced.channel,
    region: synced.region,
    serverType: synced.serverType,
    imageTag: synced.imageTag,
    monthlyPriceCents: synced.monthlyPriceCents,
    opencodeEnabled: synced.opencodeEnabled,
    webLauncher: synced.webLauncher,
    webPort: synced.webPort,
    publicIp: synced.publicIp,
    webUrl: synced.webUrl,
    pairingCode: synced.pairingCode,
    notes: synced.notes,
    apiKeyHint: synced.apiKeyHint,
    deployStartedAt: synced.deployStartedAt.toISOString(),
    createdAt: synced.createdAt.toISOString(),
  };
  const evts: AgentEventData[] = events.map((e) => ({
    id: e.id,
    level: e.level,
    message: e.message,
    createdAt: e.createdAt.toISOString(),
  }));

  return <AgentDetail initialAgent={agent} initialEvents={evts} initialPairingCode={pairing ?? null} readOnly={user.role === "demo"} />;
}
