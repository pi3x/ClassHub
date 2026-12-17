import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit } from "@/lib/rate-limit";

export async function POST(req: Request) {
  try {
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "unknown";
    const limit = checkRateLimit(`register:${ip}`, 5, 60 * 60 * 1000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Zu viele Registrierungsversuche. Bitte versuche es später erneut." },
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
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(username))
      return NextResponse.json(
        {
          error:
            "Der Benutzername muss 3–24 Zeichen lang sein und darf nur Buchstaben, Zahlen und _ enthalten.",
        },
        { status: 400 },
      );
    if (password.length < 8 || password.length > 72)
      return NextResponse.json(
        { error: "Das Passwort muss 8–72 Zeichen lang sein." },
        { status: 400 },
      );
    const { data: existing } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .ilike("username", username)
      .maybeSingle();
    if (existing)
      return NextResponse.json(
        { error: "Die Registrierung konnte nicht abgeschlossen werden." },
        { status: 409 },
      );
    const password_hash = await bcrypt.hash(password, 12);
    const { error } = await supabaseAdmin
      .from("profiles")
      .insert({ username, password_hash, status: "pending" });
    if (error) throw error;
    return NextResponse.json(
      {
        message:
          "Registrierung erfolgreich. Dein Konto wartet jetzt auf die Freigabe durch einen Admin.",
      },
      { status: 201 },
    );
  } catch (e) {
    console.error("register failed", e);
    return NextResponse.json(
      { error: "Registrierung gerade nicht möglich. Prüfe die Supabase-Einrichtung." },
      { status: 500 },
    );
  }
}
