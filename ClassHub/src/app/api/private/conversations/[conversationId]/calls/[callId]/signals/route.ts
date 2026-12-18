import { NextResponse } from "next/server";
import {
  getApprovedSessionUserId,
  isSameOriginRequest,
} from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

type Context = {
  params: Promise<{
    conversationId: string;
    callId: string;
  }>;
};

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const SIGNAL_TYPES = ["offer", "answer", "ice_candidate"] as const;

export async function POST(request: Request, context: Context) {
  try {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json(
        { error: "Ungültige Anfragequelle." },
        { status: 403 },
      );
    }

    const userId = await getApprovedSessionUserId();

    if (!userId) {
      return NextResponse.json(
        { error: "Nicht angemeldet." },
        { status: 401 },
      );
    }

    const { conversationId, callId } = await context.params;

    if (!UUID.test(conversationId) || !UUID.test(callId)) {
      return NextResponse.json(
        { error: "Ungültige ID." },
        { status: 400 },
      );
    }

    const { data: conversation, error: conversationError } =
      await supabaseAdmin
        .from("private_conversations")
        .select("id, user_one_id, user_two_id")
        .eq("id", conversationId)
        .or(`user_one_id.eq.${userId},user_two_id.eq.${userId}`)
        .maybeSingle();

    if (conversationError || !conversation) {
      return NextResponse.json(
        { error: "Kein Zugriff auf diesen Chat." },
        { status: 403 },
      );
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Ungültige Anfrage." },
        { status: 400 },
      );
    }

    if (
      typeof body !== "object" ||
      body === null ||
      !("signalType" in body) ||
      !("payload" in body)
    ) {
      return NextResponse.json(
        { error: "Signalisierungsdaten fehlen." },
        { status: 400 },
      );
    }

    const signalType = body.signalType;
    const payload = body.payload;

    if (
      typeof signalType !== "string" ||
      !SIGNAL_TYPES.includes(signalType as (typeof SIGNAL_TYPES)[number])
    ) {
      return NextResponse.json(
        { error: "Ungültiger Signaltyp." },
        { status: 400 },
      );
    }

    if (
      typeof payload !== "object" ||
      payload === null ||
      Array.isArray(payload)
    ) {
      return NextResponse.json(
        { error: "Ungültige Signalisierungsdaten." },
        { status: 400 },
      );
    }

    const payloadSize = new TextEncoder().encode(
      JSON.stringify(payload),
    ).length;

    if (payloadSize === 0 || payloadSize > 16384) {
      return NextResponse.json(
        { error: "Signalisierungsdaten sind zu groß." },
        { status: 400 },
      );
    }

    const { data: call, error: callError } = await supabaseAdmin
      .from("private_calls")
      .select("id, conversation_id, caller_id, callee_id, status")
      .eq("id", callId)
      .eq("conversation_id", conversation.id)
      .maybeSingle();

    if (callError || !call) {
      return NextResponse.json(
        { error: "Anruf nicht gefunden." },
        { status: 404 },
      );
    }

    const isCaller = call.caller_id === userId;
    const isCallee = call.callee_id === userId;

    if (!isCaller && !isCallee) {
      return NextResponse.json(
        { error: "Kein Zugriff auf diesen Anruf." },
        { status: 403 },
      );
    }

    if (call.status !== "accepted") {
      return NextResponse.json(
        { error: "Der Anruf ist noch nicht angenommen oder bereits beendet." },
        { status: 409 },
      );
    }

    if (signalType === "offer" && !isCaller) {
      return NextResponse.json(
        { error: "Nur der Anrufer darf ein Angebot senden." },
        { status: 403 },
      );
    }

    if (signalType === "answer" && !isCallee) {
      return NextResponse.json(
        { error: "Nur die angerufene Person darf antworten." },
        { status: 403 },
      );
    }

    const recipientId = isCaller ? call.callee_id : call.caller_id;

    const { data: signal, error: insertError } = await supabaseAdmin
      .from("private_call_signals")
      .insert({
        call_id: call.id,
        sender_id: userId,
        recipient_id: recipientId,
        signal_type: signalType,
        payload,
      })
      .select("id, signal_type, created_at")
      .single();

    if (insertError) throw insertError;

    return NextResponse.json(
      { signal },
      {
        status: 201,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    console.error("Private call signal:", error);

    return NextResponse.json(
      { error: "Signalisierungsdaten konnten nicht gesendet werden." },
      { status: 500 },
    );
  }
}

export async function GET(request: Request, context: Context) {
  try {
    const userId = await getApprovedSessionUserId();

    if (!userId) {
      return NextResponse.json(
        { error: "Nicht angemeldet." },
        { status: 401 },
      );
    }

    const { conversationId, callId } = await context.params;

    if (!UUID.test(conversationId) || !UUID.test(callId)) {
      return NextResponse.json(
        { error: "Ungültige ID." },
        { status: 400 },
      );
    }

    const { data: conversation, error: conversationError } =
      await supabaseAdmin
        .from("private_conversations")
        .select("id")
        .eq("id", conversationId)
        .or(`user_one_id.eq.${userId},user_two_id.eq.${userId}`)
        .maybeSingle();

    if (conversationError || !conversation) {
      return NextResponse.json(
        { error: "Kein Zugriff auf diesen Chat." },
        { status: 403 },
      );
    }

    const { data: call, error: callError } = await supabaseAdmin
      .from("private_calls")
      .select("id, status, caller_id, callee_id")
      .eq("id", callId)
      .eq("conversation_id", conversation.id)
      .maybeSingle();

    if (callError || !call) {
      return NextResponse.json(
        { error: "Anruf nicht gefunden." },
        { status: 404 },
      );
    }

    if (call.caller_id !== userId && call.callee_id !== userId) {
      return NextResponse.json(
        { error: "Kein Zugriff auf diesen Anruf." },
        { status: 403 },
      );
    }

    if (call.status !== "accepted") {
      return NextResponse.json(
        { error: "Der Anruf ist nicht aktiv." },
        { status: 409 },
      );
    }

    const searchParams = new URL(request.url).searchParams;
    const after = searchParams.get("after");
    const afterId = searchParams.get("afterId");

    let query = supabaseAdmin
      .from("private_call_signals")
      .select("id, sender_id, signal_type, payload, created_at")
      .eq("call_id", call.id)
      .eq("recipient_id", userId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(100);

    if (after || afterId) {
      if (!after || !afterId || !UUID.test(afterId)) {
        return NextResponse.json(
          { error: "Ungültiger Signal-Cursor." },
          { status: 400 },
        );
      }

      const afterDate = new Date(after);

      if (Number.isNaN(afterDate.getTime())) {
        return NextResponse.json(
          { error: "Ungültiger Zeitstempel." },
          { status: 400 },
        );
      }

      const timestamp = afterDate.toISOString();

      query = query.or(
        `created_at.gt.${timestamp},and(created_at.eq.${timestamp},id.gt.${afterId})`,
      );
    }

    const { data: signals, error: signalsError } = await query;

    if (signalsError) throw signalsError;

    return NextResponse.json(
      { signals: signals ?? [] },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    console.error("Private call signals GET:", error);

    return NextResponse.json(
      { error: "Signale konnten nicht geladen werden." },
      { status: 500 },
    );
  }
}
