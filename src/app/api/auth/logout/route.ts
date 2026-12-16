import { destroySession } from "@/lib/auth";
import { ok, withErrors } from "@/lib/api";

export async function POST() {
  return withErrors(async () => {
    await destroySession();
    return ok({ ok: true });
  });
}
