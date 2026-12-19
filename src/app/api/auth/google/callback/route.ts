import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { createSession } from "@/lib/auth";
import { hashPassword } from "@/lib/crypto";

export const dynamic = "force-dynamic";

function googleRedirectUri(req: NextRequest): string {
  return process.env.GOOGLE_REDIRECT_URI || `${req.nextUrl.origin}/api/auth/google/callback`;
}

function failRedirect(req: NextRequest, code: string) {
  const res = NextResponse.redirect(new URL(`/login?error=${code}`, req.url));
  res.cookies.set("af_oauth_state", "", { maxAge: 0, path: "/" });
  return res;
}

function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/** Callback de Google OAuth: canjea code por tokens, valida email y crea/inicia sesión. */
export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const error = url.searchParams.get("error");
  if (error) return failRedirect(req, "google_denied");

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expectedState = req.cookies.get("af_oauth_state")?.value;
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (!code || !state || !expectedState || state !== expectedState || !clientId || !clientSecret) {
    return failRedirect(req, "google_state");
  }

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: googleRedirectUri(req),
        grant_type: "authorization_code",
      }),
    });
    const tokenData = (await tokenRes.json()) as { access_token?: string; error?: string };
    if (!tokenRes.ok || !tokenData.access_token) {
      console.error("[google-oauth] token exchange failed:", tokenData.error ?? tokenRes.status);
      return failRedirect(req, "google_token");
    }

    const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const info = (await infoRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    const email = info.email?.toLowerCase().trim();
    const googleId = info.sub;
    if (!infoRes.ok || !email || !googleId) return failRedirect(req, "google_userinfo");
    if (info.email_verified === false) return failRedirect(req, "google_unverified");

    const isAdminEmail = adminEmails().includes(email);

    let user = await prisma.user.findUnique({ where: { googleId } });
    if (!user) {
      const byEmail = await prisma.user.findUnique({ where: { email } });
      if (byEmail) {
        if (byEmail.googleId && byEmail.googleId !== googleId) return failRedirect(req, "google_conflict");
        user = await prisma.user.update({
          where: { id: byEmail.id },
          data: { googleId, ...(isAdminEmail ? { role: "admin" } : {}) },
        });
      } else {
        const name = info.name?.trim() || email.split("@")[0];
        user = await prisma.user.create({
          data: {
            email,
            name,
            googleId,
            role: isAdminEmail ? "admin" : "user",
            // Cuenta solo-Google: contraseña aleatoria que nadie conoce.
            passwordHash: hashPassword(crypto.randomBytes(32).toString("hex")),
            creditsCents: 500,
          },
        });
        await prisma.ledgerEntry.create({
          data: { userId: user.id, type: "topup", amountCents: 500, description: "Crédito de bienvenida" },
        });
      }
    } else if (isAdminEmail && user.role !== "admin") {
      user = await prisma.user.update({ where: { id: user.id }, data: { role: "admin" } });
    }

    await createSession(user.id);
    const res = NextResponse.redirect(new URL("/dashboard", req.url));
    res.cookies.set("af_oauth_state", "", { maxAge: 0, path: "/" });
    return res;
  } catch (e) {
    console.error("[google-oauth] callback error:", e instanceof Error ? e.message : String(e));
    return failRedirect(req, "google_error");
  }
}
