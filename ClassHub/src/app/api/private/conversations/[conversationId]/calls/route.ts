import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { sendPrivateCallPushNotification } from "@/lib/web-push";

export const dynamic = "force-dynamic";

type Context = {
  params: Promise<{ conversationId: string }>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request, context: Context) {
  try {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    }

    const userId = await getApprovedSessionUserId();

    if (!userId) {
      return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    }

    const { conversationId } = await context.params;

    if (!UUID.test(conversationId)) {
      return NextResponse.json({ error: "Ungültige Chat-ID." }, { status: 400 });
    }

    const { data: conversation, error: conversationError } = await supabaseAdmin
      .from("private_conversations")
      .select("id, user_one_id, user_two_id")
      .eq("id", conversationId)
      .or(`user_one_id.eq.${userId},user_two_id.eq.${userId}`)
      .maybeSingle();

    if (conversationError || !conversation) {
      return NextResponse.json({ error: "Kein Zugriff auf diesen Chat." }, { status: 403 });
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 });
    }

    const callType =
      typeof body === "object" && body !== null && "callType" in body ? body.callType : null;

    if (callType !== "audio" && callType !== "video") {
      return NextResponse.json({ error: "Ungültige Anrufart." }, { status: 400 });
    }

    const calleeId =
      conversation.user_one_id === userId ? conversation.user_two_id : conversation.user_one_id;

    // Abgelaufene, noch klingelnde Anrufe schließen.
    const { error: expireError } = await supabaseAdmin
      .from("private_calls")
      .update({
        status: "missed",
        ended_at: new Date().toISOString(),
      })
      .eq("conversation_id", conversation.id)
      .eq("status", "ringing")
      .lte("expires_at", new Date().toISOString());

    if (expireError) throw expireError;

    const { data: call, error: callError } = await supabaseAdmin
      .from("private_calls")
      .insert({
        conversation_id: conversation.id,
        caller_id: userId,
        callee_id: calleeId,
        call_type: callType,
      })
      .select(
        "id, conversation_id, caller_id, callee_id, call_type, status, created_at, expires_at",
      )
      .single();

    if (callError) {
      if (callError.code === "23505") {
        return NextResponse.json(
          { error: "In diesem Chat läuft bereits ein Anruf." },
          { status: 409 },
        );
      }

      throw callError;
    }

    await sendPrivateCallPushNotification({
      conversationId: conversation.id,
      callerId: userId,
      calleeId,
      callType,
    });

    return NextResponse.json(
      { call },
      {
        status: 201,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    console.error("Private call start:", error);

    return NextResponse.json(
      { error: "Der Anruf konnte nicht gestartet werden." },
      { status: 500 },
    );
  }
}
