import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { NewAgentWizard } from "@/components/new-agent-wizard";

export const dynamic = "force-dynamic";

export default async function NewAgentPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <div className="space-y-6">
      <div>
        <Link href="/dashboard/agents" className="text-sm text-zinc-500 hover:text-zinc-300">← Agentes</Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white">Nuevo agente</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Un agente = un harness = su propio contenedor y volumen de datos. Tres pasos y listo.
        </p>
      </div>
      <NewAgentWizard
        localMode={process.env.DEPLOY_MODE === "local-docker"}
        cloudMode={process.env.DEPLOY_MODE === "gcp"}
        homelabMode={process.env.DEPLOY_MODE === "homelab"}
        workerMode={process.env.DEPLOY_MODE === "worker"}
        role={user.role}
      />
    </div>
  );
}
