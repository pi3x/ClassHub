import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    if (!isSameOriginRequest(request))
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    const userId = await getApprovedSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    }

    const body = await request.json();
    const endpoint = typeof body?.endpoint === "string" ? body.endpoint : "";
    const p256dh = typeof body?.keys?.p256dh === "string" ? body.keys.p256dh : "";
    const auth = typeof body?.keys?.auth === "string" ? body.keys.auth : "";

    let validEndpoint = false;
    try {
      const endpointUrl = new URL(endpoint);
      validEndpoint = endpointUrl.protocol === "https:" && Boolean(endpointUrl.hostname);
    } catch {}

    if (
      endpoint.length > 2048 ||
      p256dh.length > 512 ||
      auth.length > 512 ||
      !validEndpoint ||
      !p256dh ||
      !auth
    ) {
      return NextResponse.json({ error: "Ungültiges Push-Abonnement." }, { status: 400 });
    }

    const { error } = await supabaseAdmin.from("push_subscriptions").upsert(
      {
        user_id: userId,
        endpoint,
        p256dh,
        auth,
        expiration_time: typeof body.expirationTime === "number" ? body.expirationTime : null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "endpoint" },
    );

    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Push subscription POST:", error);
    return NextResponse.json(
      { error: "Push-Abonnement konnte nicht gespeichert werden." },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  try {
    if (!isSameOriginRequest(request))
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    const userId = await getApprovedSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    }

    const body = await request.json();
    const endpoint = typeof body?.endpoint === "string" ? body.endpoint : "";
    let validEndpoint = false;
    try {
      const endpointUrl = new URL(endpoint);
      validEndpoint = endpointUrl.protocol === "https:" && Boolean(endpointUrl.hostname);
    } catch {}

    if (endpoint.length > 2048 || !validEndpoint) {
      return NextResponse.json({ error: "Ungültiger Endpunkt." }, { status: 400 });
    }

    const { error } = await supabaseAdmin
      .from("push_subscriptions")
      .delete()
      .eq("user_id", userId)
      .eq("endpoint", endpoint);

    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Push subscription DELETE:", error);
    return NextResponse.json(
      { error: "Push-Abonnement konnte nicht entfernt werden." },
      { status: 500 },
    );
  }
}
