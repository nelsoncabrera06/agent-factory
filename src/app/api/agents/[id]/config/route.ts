import { prisma } from "@/lib/db";
import { HttpError, requireUser } from "@/lib/auth";
import { generateAgentConfig } from "@/lib/config-generator";
import { ok, withErrors } from "@/lib/api";

interface Ctx {
  params: Promise<{ id: string }>;
}

export async function GET(req: Request, ctx: Ctx) {
  return withErrors(async () => {
    const user = await requireUser();
    const { id } = await ctx.params;
    const agent = await prisma.agent.findUnique({ where: { id } });
    if (!agent || agent.userId !== user.id) throw new HttpError(404, "Agente no encontrado");
    const bundle = generateAgentConfig(agent);

    const url = new URL(req.url);
    const file = url.searchParams.get("file");
    if (file === "compose") {
      return new Response(bundle.dockerCompose, {
        headers: {
          "Content-Type": "text/yaml; charset=utf-8",
          "Content-Disposition": `attachment; filename="docker-compose-${agent.harness}-${agent.id.slice(0, 6)}.yml"`,
        },
      });
    }
    if (file === "cloud-init") {
      return new Response(bundle.cloudInit, {
        headers: {
          "Content-Type": "text/yaml; charset=utf-8",
          "Content-Disposition": `attachment; filename="cloud-init-${agent.harness}-${agent.id.slice(0, 6)}.yaml"`,
        },
      });
    }
    return ok(bundle);
  });
}
