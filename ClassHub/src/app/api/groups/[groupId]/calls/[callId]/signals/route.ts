import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ groupId: string; callId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TYPES = ["offer", "answer", "ice_candidate"] as const;

async function authorize(groupId: string, callId: string, userId: string) {
  const { data: call, error } = await supabaseAdmin
    .from("group_calls")
    .select("id, status")
    .eq("id", callId)
    .eq("group_id", groupId)
    .maybeSingle();
  if (error || !call || !["ringing", "active"].includes(call.status)) return false;
  const { data: participant } = await supabaseAdmin
    .from("group_call_participants")
    .select("status")
    .eq("call_id", callId)
    .eq("user_id", userId)
    .in("status", ["accepted", "invited"])
    .maybeSingle();
  return Boolean(participant);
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
    if (!(await authorize(groupId, callId, userId)))
      return NextResponse.json({ error: "Kein Zugriff auf diesen Anruf." }, { status: 403 });
    const body = await request.json().catch(() => null);
    if (
      !body ||
      !TYPES.includes(body.signalType) ||
      typeof body.payload !== "object" ||
      !body.payload ||
      Array.isArray(body.payload)
    )
      return NextResponse.json({ error: "Ungültige Signalisierungsdaten." }, { status: 400 });
    const bytes = new TextEncoder().encode(JSON.stringify(body.payload)).length;
    if (!bytes || bytes > 16384)
      return NextResponse.json({ error: "Signalisierungsdaten sind zu groß." }, { status: 400 });
    const { data: recipients, error: recipientsError } = await supabaseAdmin
      .from("group_call_participants")
      .select("user_id")
      .eq("call_id", callId)
      .eq("status", "accepted")
      .neq("user_id", userId);
    if (recipientsError) throw recipientsError;
    const recipientId = body.recipientId;
    if (
      typeof recipientId !== "string" ||
      !recipients?.some((item) => item.user_id === recipientId)
    )
      return NextResponse.json({ error: "Ungültiger Signalempfänger." }, { status: 403 });
    const { error } = await supabaseAdmin.from("group_call_signals").insert({
      call_id: callId,
      sender_id: userId,
      recipient_id: recipientId,
      signal_type: body.signalType,
      payload: body.payload,
    });
    if (error) throw error;
    return NextResponse.json(
      { success: true },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Group call signal POST:", error);
    return NextResponse.json({ error: "Signal konnte nicht gesendet werden." }, { status: 500 });
  }
}

export async function GET(request: Request, context: Context) {
  try {
    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    const { groupId, callId } = await context.params;
    if (!UUID.test(groupId) || !UUID.test(callId))
      return NextResponse.json({ error: "Ungültige ID." }, { status: 400 });
    if (!(await authorize(groupId, callId, userId)))
      return NextResponse.json({ error: "Kein Zugriff auf diesen Anruf." }, { status: 403 });
    const params = new URL(request.url).searchParams;
    let query = supabaseAdmin
      .from("group_call_signals")
      .select("id, sender_id, signal_type, payload, created_at")
      .eq("call_id", callId)
      .eq("recipient_id", userId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(100);
    const after = params.get("after");
    const afterId = params.get("afterId");
    if (after || afterId) {
      if (!after || !afterId || !UUID.test(afterId) || Number.isNaN(Date.parse(after)))
        return NextResponse.json({ error: "Ungültiger Cursor." }, { status: 400 });
      const timestamp = new Date(after).toISOString();
      query = query.or(
        `created_at.gt.${timestamp},and(created_at.eq.${timestamp},id.gt.${afterId})`,
      );
    }
    const { data, error } = await query;
    if (error) throw error;
    return NextResponse.json(
      { signals: data ?? [] },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    console.error("Group call signal GET:", error);
    return NextResponse.json({ error: "Signale konnten nicht geladen werden." }, { status: 500 });
  }
}
