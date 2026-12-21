import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const CODE_PATTERN = /^CH-[0-9A-F]{16}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  try {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    }

    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

    const limit = checkRateLimit(`private-contact:${userId}`, 10, 60 * 60 * 1000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Du hast zu viele Kontaktanfragen gesendet. Bitte versuche es später erneut." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
      );
    }

    const body = await request.json();
    const code = String(body.code ?? "")
      .trim()
      .toUpperCase();
    if (!CODE_PATTERN.test(code)) {
      return NextResponse.json(
        { error: "Bitte gib einen gültigen ClassHub-Code ein." },
        { status: 400 },
      );
    }

    const { data: target, error: targetError } = await supabaseAdmin
      .from("profiles")
      .select("id, status")
      .eq("private_code", code)
      .maybeSingle();

    if (targetError) throw targetError;
    if (!target || target.status !== "approved") {
      return NextResponse.json({ error: "Dieser Code wurde nicht gefunden." }, { status: 404 });
    }
    if (target.id === userId) {
      return NextResponse.json(
        { error: "Du kannst dich nicht selbst hinzufügen." },
        { status: 400 },
      );
    }

    const firstUser = userId < target.id ? userId : target.id;
    const secondUser = userId < target.id ? target.id : userId;

    const { data: conversation, error: conversationError } = await supabaseAdmin
      .from("private_conversations")
      .select("id")
      .eq("user_one_id", firstUser)
      .eq("user_two_id", secondUser)
      .maybeSingle();

    if (conversationError) throw conversationError;
    if (conversation) {
      return NextResponse.json({ error: "Ihr seid bereits Kontakte." }, { status: 409 });
    }

    const { data: existing, error: existingError } = await supabaseAdmin
      .from("private_contact_requests")
      .select("id, status, requester_id, recipient_id")
      .or(
        `and(requester_id.eq.${userId},recipient_id.eq.${target.id}),and(requester_id.eq.${target.id},recipient_id.eq.${userId})`,
      );

    if (existingError) throw existingError;
    if ((existing ?? []).some((item) => item.status === "pending")) {
      return NextResponse.json(
        { error: "Für diesen Kontakt gibt es bereits eine offene Anfrage." },
        { status: 409 },
      );
    }
    if ((existing ?? []).some((item) => item.status === "accepted")) {
      return NextResponse.json({ error: "Ihr seid bereits Kontakte." }, { status: 409 });
    }
    if ((existing ?? []).some((item) => item.status === "declined")) {
      return NextResponse.json(
        { error: "Diese Kontaktanfrage wurde bereits abgelehnt." },
        { status: 409 },
      );
    }

    const { error: insertError } = await supabaseAdmin
      .from("private_contact_requests")
      .insert({ requester_id: userId, recipient_id: target.id });

    if (insertError) {
      if (insertError.code === "23505") {
        return NextResponse.json(
          { error: "Für diesen Kontakt gibt es bereits eine Anfrage." },
          { status: 409 },
        );
      }
      throw insertError;
    }

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error("Private contact request POST:", error);
    return NextResponse.json(
      { error: "Die Kontaktanfrage konnte nicht gesendet werden." },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request) {
  try {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    }

    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

    const body = await request.json();
    const requestId = String(body.requestId ?? "");
    const action = String(body.action ?? "");

    if (!UUID_PATTERN.test(requestId)) {
      return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 });
    }
    if (action !== "accept" && action !== "decline") {
      return NextResponse.json({ error: "Ungültige Aktion." }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin.rpc("classhub_respond_private_contact_request", {
      p_request_id: requestId,
      p_recipient_id: userId,
      p_accept: action === "accept",
    });

    if (error) {
      console.error("Private request response RPC:", error);
      return NextResponse.json(
        {
          error: "Die Kontaktanfrage ist nicht mehr verfügbar oder konnte nicht bearbeitet werden.",
        },
        { status: 409 },
      );
    }

    return NextResponse.json({ success: true, conversationId: data ?? null });
  } catch (error) {
    console.error("Private contact request PATCH:", error);
    return NextResponse.json(
      { error: "Die Kontaktanfrage konnte nicht bearbeitet werden." },
      { status: 500 },
    );
  }
}
