import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ groupId: string; callId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, context: Context) {
  try {
    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    const { groupId, callId } = await context.params;
    if (!UUID.test(groupId) || !UUID.test(callId))
      return NextResponse.json({ error: "Ungültige ID." }, { status: 400 });
    const { data: participant, error: participantError } = await supabaseAdmin
      .from("group_call_participants")
      .select("status")
      .eq("call_id", callId)
      .eq("user_id", userId)
      .maybeSingle();
    if (participantError || !participant)
      return NextResponse.json({ error: "Kein Zugriff auf diesen Anruf." }, { status: 403 });
    const { data: call, error } = await supabaseAdmin
      .from("group_calls")
      .select("id, group_id, caller_id, call_type, status, created_at, expires_at")
      .eq("id", callId)
      .eq("group_id", groupId)
      .maybeSingle();
    if (error || !call)
      return NextResponse.json({ error: "Anruf nicht gefunden." }, { status: 404 });
    const { data: participants, error: participantsError } = await supabaseAdmin
      .from("group_call_participants")
      .select("user_id, status")
      .eq("call_id", callId);
    if (participantsError) throw participantsError;
    return NextResponse.json(
      { call, participants: participants ?? [], currentUserId: userId },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    console.error("Group call GET:", error);
    return NextResponse.json(
      { error: "Anrufstatus konnte nicht geladen werden." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request, context: Context) {
  try {
    if (!isSameOriginRequest(request))
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    const { groupId, callId } = await context.params;
    if (!UUID.test(groupId) || !UUID.test(callId))
      return NextResponse.json({ error: "Ungültige ID." }, { status: 400 });
    const body = await request.json().catch(() => null);
    const action = body?.action;
    if (!["accept", "reject", "end"].includes(action))
      return NextResponse.json({ error: "Ungültige Anrufaktion." }, { status: 400 });
    const { data: membership, error: membershipError } = await supabaseAdmin
      .from("group_members")
      .select("user_id")
      .eq("group_id", groupId)
      .eq("user_id", userId)
      .maybeSingle();
    if (membershipError || !membership)
      return NextResponse.json({ error: "Kein Zugriff auf diese Gruppe." }, { status: 403 });
    const { data: call, error: callError } = await supabaseAdmin
      .from("group_calls")
      .select("id, group_id, caller_id, status, expires_at")
      .eq("id", callId)
      .eq("group_id", groupId)
      .maybeSingle();
    if (callError || !call)
      return NextResponse.json({ error: "Anruf nicht gefunden." }, { status: 404 });
    const { data: participant, error: participantError } = await supabaseAdmin
      .from("group_call_participants")
      .select("status")
      .eq("call_id", callId)
      .eq("user_id", userId)
      .maybeSingle();
    if (participantError || !participant)
      return NextResponse.json(
        { error: "Du bist nicht zu diesem Anruf eingeladen." },
        { status: 403 },
      );
    const now = new Date().toISOString();
    if (action === "accept" || action === "reject") {
      if (participant.status !== "invited" || !["ringing", "active"].includes(call.status))
        return NextResponse.json(
          { error: "Dieser Anruf ist nicht mehr verfügbar." },
          { status: 409 },
        );
      if (call.expires_at <= now && call.status === "ringing")
        return NextResponse.json({ error: "Der Anruf ist abgelaufen." }, { status: 410 });
      const { error } = await supabaseAdmin
        .from("group_call_participants")
        .update({
          status: action === "accept" ? "accepted" : "rejected",
          joined_at: action === "accept" ? now : null,
          updated_at: now,
        })
        .eq("call_id", callId)
        .eq("user_id", userId)
        .eq("status", "invited");
      if (error) throw error;
      if (action === "accept")
        await supabaseAdmin
          .from("group_calls")
          .update({ status: "active" })
          .eq("id", callId)
          .eq("status", "ringing");
    } else {
      await supabaseAdmin
        .from("group_call_participants")
        .update({ status: "left", updated_at: now })
        .eq("call_id", callId)
        .eq("user_id", userId);
      const { data: active } = await supabaseAdmin
        .from("group_call_participants")
        .select("user_id")
        .eq("call_id", callId)
        .eq("status", "accepted");
      if (userId === call.caller_id || !active?.length) {
        await supabaseAdmin
          .from("group_calls")
          .update({ status: "ended", ended_at: now })
          .eq("id", callId);
      }
    }
    const { data: participants } = await supabaseAdmin
      .from("group_call_participants")
      .select("user_id, status")
      .eq("call_id", callId);
    return NextResponse.json({ success: true, participants: participants ?? [] });
  } catch (error) {
    console.error("Group call action:", error);
    return NextResponse.json(
      { error: "Anrufaktion konnte nicht ausgeführt werden." },
      { status: 500 },
    );
  }
}
