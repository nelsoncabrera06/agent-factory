import { prisma } from "@/lib/db";
import { requireUser, requireWritableUser } from "@/lib/auth";
import { HARNESSES, type HarnessId } from "@/lib/catalog";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";

export async function GET() {
  return withErrors(async () => {
    const user = await requireUser();
    const requests = await prisma.providerRequest.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
    });
    return ok({ requests });
  });
}

export async function POST(req: Request) {
  return withErrors(async () => {
    const user = await requireWritableUser();
    const body = await readJson(req);
    const providerName = str(body.providerName, 80);
    const modelId = str(body.modelId, 120);
    const harnessId = str(body.harness, 20) as HarnessId;
    const agentName = str(body.agentName, 60);
    const notes = str(body.notes, 500);

    if (providerName.length < 2) return fail("Decinos qué proveedor usás");

    const request = await prisma.providerRequest.create({
      data: {
        userId: user.id,
        providerName,
        modelId: modelId || null,
        harness: HARNESSES[harnessId] ? harnessId : null,
        agentName: agentName || null,
        notes: notes || null,
        status: "pending",
      },
    });
    return ok({ request }, 201);
  });
}
