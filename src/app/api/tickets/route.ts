import { prisma } from "@/lib/db";
import { requireUser, requireWritableUser } from "@/lib/auth";
import { fail, ok, readJson, str, withErrors } from "@/lib/api";

export async function GET() {
  return withErrors(async () => {
    const user = await requireUser();
    const tickets = await prisma.ticket.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
    return ok({ tickets });
  });
}

export async function POST(req: Request) {
  return withErrors(async () => {
    const user = await requireWritableUser();
    const body = await readJson(req);
    const subject = str(body.subject, 120);
    const text = str(body.body, 2000);
    if (subject.length < 3) return fail("Escribí un asunto");
    if (text.length < 10) return fail("Contanos un poco más (mínimo 10 caracteres)");

    const ticket = await prisma.ticket.create({
      data: {
        userId: user.id,
        subject,
        body: text,
        status: "open",
        reply: null,
      },
    });
    return ok({ ticket }, 201);
  });
}
