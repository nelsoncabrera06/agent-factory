import "server-only";
import crypto from "crypto";
import { cookies } from "next/headers";
import { prisma } from "./db";
import { isDemoRole } from "./roles";

const COOKIE = "af_session";
const MAX_AGE_DAYS = 30;

export async function createSession(userId: string) {
  const id = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + MAX_AGE_DAYS * 24 * 60 * 60 * 1000);
  await prisma.session.create({ data: { id, userId, expiresAt } });
  const store = await cookies();
  store.set(COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_DAYS * 24 * 60 * 60,
  });
}

export async function destroySession() {
  const store = await cookies();
  const id = store.get(COOKIE)?.value;
  if (id) {
    await prisma.session.deleteMany({ where: { id } });
    store.delete(COOKIE);
  }
}

export async function getCurrentUser() {
  const store = await cookies();
  const id = store.get(COOKIE)?.value;
  if (!id) return null;
  const session = await prisma.session.findUnique({
    where: { id },
    include: { user: true },
  });
  if (!session || session.expiresAt < new Date()) return null;
  return session.user;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "No autenticado");
  return user;
}

/** Igual que requireUser, pero bloquea cuentas demo (solo lectura). */
export async function requireWritableUser() {
  const user = await requireUser();
  if (isDemoRole(user.role)) {
    throw new HttpError(403, "Estás en modo demo: podés navegar todo el panel, pero no crear ni modificar nada.");
  }
  return user;
}
