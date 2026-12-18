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
      .select(
        "id, conversation_id, caller_id, callee_id, call_type, status, created_at, accepted_at, ended_at, expires_at",
      )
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

    if (
      call.status === "ringing" &&
      new Date(call.expires_at).getTime() <= Date.now()
    ) {
      const { data: expiredCall, error: expireError } = await supabaseAdmin
        .from("private_calls")
        .update({
          status: "missed",
          ended_at: new Date().toISOString(),
        })
        .eq("id", call.id)
        .eq("status", "ringing")
        .select(
          "id, conversation_id, caller_id, callee_id, call_type, status, created_at, accepted_at, ended_at, expires_at",
        )
        .maybeSingle();

      if (expireError) throw expireError;

      if (expiredCall) {
        return NextResponse.json(
          { call: expiredCall },
          { headers: { "Cache-Control": "no-store, max-age=0" } },
        );
      }
    }

    return NextResponse.json(
      { call },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    console.error("Private call status GET:", error);

    return NextResponse.json(
      { error: "Anrufstatus konnte nicht geladen werden." },
      { status: 500 },
    );
  }
}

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

    const action =
      typeof body === "object" && body !== null && "action" in body
        ? body.action
        : null;

    if (
      action !== "accept" &&
      action !== "reject" &&
      action !== "end"
    ) {
      return NextResponse.json(
        { error: "Ungültige Anrufaktion." },
        { status: 400 },
      );
    }

    const { data: call, error: callError } = await supabaseAdmin
      .from("private_calls")
      .select("id, conversation_id, caller_id, callee_id, status, expires_at")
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

    const now = new Date().toISOString();

    if (call.status === "ringing" && call.expires_at <= now) {
      await supabaseAdmin
        .from("private_calls")
        .update({
          status: "missed",
          ended_at: now,
        })
        .eq("id", call.id)
        .eq("status", "ringing");

      return NextResponse.json(
        { error: "Dieser Anruf ist bereits abgelaufen." },
        { status: 410 },
      );
    }

    if (action === "accept" || action === "reject") {
      if (!isCallee) {
        return NextResponse.json(
          { error: "Nur der angerufene Nutzer darf diese Aktion ausführen." },
          { status: 403 },
        );
      }

      if (call.status !== "ringing") {
        return NextResponse.json(
          { error: "Dieser Anruf ist nicht mehr verfügbar." },
          { status: 409 },
        );
      }

      const update =
        action === "accept"
          ? {
              status: "accepted",
              accepted_at: now,
            }
          : {
              status: "rejected",
              ended_at: now,
            };

      const { data: updatedCall, error: updateError } =
        await supabaseAdmin
          .from("private_calls")
          .update(update)
          .eq("id", call.id)
          .eq("status", "ringing")
          .gt("expires_at", now)
          .select("id, status, accepted_at, ended_at")
          .maybeSingle();

      if (updateError) throw updateError;

      if (!updatedCall) {
        return NextResponse.json(
          { error: "Der Anruf wurde zwischenzeitlich beendet oder ist abgelaufen." },
          { status: 409 },
        );
      }

      if (action === "reject") {
        const { error: cleanupError } = await supabaseAdmin
          .from("private_call_signals")
          .delete()
          .eq("call_id", call.id);

        if (cleanupError) {
          console.error("Call signal cleanup:", cleanupError);
        }
      }

      return NextResponse.json({ call: updatedCall });
    }

    if (call.status !== "ringing" && call.status !== "accepted") {
      return NextResponse.json(
        { error: "Dieser Anruf wurde bereits beendet." },
        { status: 409 },
      );
    }

    const endStatus = call.status === "ringing" ? "cancelled" : "ended";

    const { data: updatedCall, error: updateError } = await supabaseAdmin
      .from("private_calls")
      .update({
        status: endStatus,
        ended_at: now,
      })
      .eq("id", call.id)
      .in("status", ["ringing", "accepted"])
      .select("id, status, ended_at")
      .maybeSingle();

    if (updateError) throw updateError;

    if (!updatedCall) {
      return NextResponse.json(
        { error: "Der Anruf wurde zwischenzeitlich beendet." },
        { status: 409 },
      );
    }

    const { error: cleanupError } = await supabaseAdmin
      .from("private_call_signals")
      .delete()
      .eq("call_id", call.id);

    if (cleanupError) {
      console.error("Call signal cleanup:", cleanupError);
    }

    return NextResponse.json({ call: updatedCall });
  } catch (error) {
    console.error("Private call status:", error);

    return NextResponse.json(
      { error: "Der Anrufstatus konnte nicht geändert werden." },
      { status: 500 },
    );
  }
}
