import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { createSession } from "@/lib/session";
import { checkRateLimit } from "@/lib/rate-limit";

export async function POST(req: Request) {
  try {
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "unknown";
    const limit = checkRateLimit(`login:${ip}`, 10, 60 * 1000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Zu viele Anmeldeversuche. Bitte warte einen Moment." },
        {
          status: 429,
          headers: { "Retry-After": String(limit.retryAfterSeconds) },
        },
      );
    }

    const body = await req.json();
    const username = String(body.username ?? "")
      .trim()
      .toLowerCase();
    const password = String(body.password ?? "");
    if (!username || !password || password.length > 72) {
      return NextResponse.json(
        { error: "Benutzername oder Passwort ist falsch." },
        { status: 401 },
      );
    }
    const { data: user, error } = await supabaseAdmin
      .from("profiles")
      .select("id, password_hash, status")
      .ilike("username", username)
      .maybeSingle();
    if (error || !user || !(await bcrypt.compare(password, user.password_hash)))
      return NextResponse.json(
        { error: "Benutzername oder Passwort ist falsch." },
        { status: 401 },
      );
    if (user.status !== "approved")
      return NextResponse.json(
        { error: "Benutzername oder Passwort ist falsch." },
        { status: 401 },
      );
    await createSession(user.id);
    return NextResponse.json({ message: "Angemeldet." });
  } catch (e) {
    console.error("login failed", e);
    return NextResponse.json(
      { error: "Anmeldung gerade nicht möglich. Prüfe die Supabase-Einrichtung." },
      { status: 500 },
    );
  }
}
