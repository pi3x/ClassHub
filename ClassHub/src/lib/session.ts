import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { supabaseAdmin } from "@/lib/supabase-admin";

const secret = process.env.SESSION_SECRET;

if (!secret || secret.length < 32) {
  throw new Error("SESSION_SECRET must contain at least 32 characters.");
}

const key = new TextEncoder().encode(secret);
const COOKIE = "classhub_session";

export async function createSession(userId: string) {
  const token = await new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(key);

  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function getSessionUserId(): Promise<string | null> {
  const token = (await cookies()).get(COOKIE)?.value;

  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, key, {
      algorithms: ["HS256"],
    });

    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

export async function getApprovedSessionUserId(): Promise<string | null> {
  const userId = await getSessionUserId();

  if (!userId) return null;

  const { data: profile, error } = await supabaseAdmin
    .from("profiles")
    .select("status")
    .eq("id", userId)
    .maybeSingle();

  if (error || profile?.status !== "approved") {
    return null;
  }

  return userId;
}

export async function getGlobalAdminSessionUserId(): Promise<string | null> {
  const userId = await getSessionUserId();

  if (!userId) return null;

  const { data: profile, error } = await supabaseAdmin
    .from("profiles")
    .select("status, global_role")
    .eq("id", userId)
    .maybeSingle();

  if (
    error ||
    profile?.status !== "approved" ||
    !["admin", "owner"].includes(profile?.global_role ?? "")
  ) {
    return null;
  }

  return userId;
}

export async function clearSession() {
  (await cookies()).delete(COOKIE);
}

export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  const source = origin || referer;

  if (!source) return false;

  try {
    const sourceUrl = new URL(source);
    const requestUrl = new URL(request.url);

    return sourceUrl.origin === requestUrl.origin;
  } catch {
    return false;
  }
}
