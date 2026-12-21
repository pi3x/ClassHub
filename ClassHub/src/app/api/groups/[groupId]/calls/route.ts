import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { sendGroupCallPushNotification } from "@/lib/web-push";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ groupId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function isMember(groupId: string, userId: string) {
  const { data, error } = await supabaseAdmin
    .from("group_members")
    .select("user_id")
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

export async function GET(_request: Request, context: Context) {
  try {
    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    const { groupId } = await context.params;
    if (!UUID.test(groupId))
      return NextResponse.json({ error: "Ungültige Gruppen-ID." }, { status: 400 });
    if (!(await isMember(groupId, userId)))
      return NextResponse.json({ error: "Kein Zugriff auf diese Gruppe." }, { status: 403 });

    const { data: memberships, error: membershipsError } = await supabaseAdmin
      .from("group_call_participants")
      .select("call_id")
      .eq("user_id", userId)
      .in("status", ["invited", "accepted"]);
    if (membershipsError) throw membershipsError;
    const callIds = (memberships ?? []).map((item) => item.call_id);
    if (!callIds.length)
      return NextResponse.json({ calls: [] }, { headers: { "Cache-Control": "no-store" } });

    const { data: calls, error } = await supabaseAdmin
      .from("group_calls")
      .select("id, group_id, caller_id, call_type, status, created_at, expires_at")
      .eq("group_id", groupId)
      .in("id", callIds)
      .in("status", ["ringing", "active"])
      .order("created_at", { ascending: false })
      .limit(5);
    if (error) throw error;

    const enriched = await Promise.all(
      (calls ?? []).map(async (call) => {
        const { data: participants } = await supabaseAdmin
          .from("group_call_participants")
          .select("user_id, status")
          .eq("call_id", call.id);
        return { ...call, participants: participants ?? [] };
      }),
    );
    return NextResponse.json(
      { calls: enriched },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    console.error("Group calls GET:", error);
    return NextResponse.json(
      { error: "Gruppenanrufe konnten nicht geladen werden." },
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
    const { groupId } = await context.params;
    if (!UUID.test(groupId))
      return NextResponse.json({ error: "Ungültige Gruppen-ID." }, { status: 400 });
    if (!(await isMember(groupId, userId)))
      return NextResponse.json({ error: "Kein Zugriff auf diese Gruppe." }, { status: 403 });

    const body = await request.json().catch(() => null);
    const callType = body?.callType;
    if (callType !== "audio" && callType !== "video")
      return NextResponse.json({ error: "Ungültige Anrufart." }, { status: 400 });

    const { data: members, error: membersError } = await supabaseAdmin
      .from("group_members")
      .select("user_id")
      .eq("group_id", groupId);
    if (membersError) throw membersError;
    const invitees = (members ?? []).map((member) => member.user_id).filter((id) => id !== userId);
    if (!invitees.length)
      return NextResponse.json(
        { error: "Für einen Gruppenanruf werden mindestens zwei Mitglieder benötigt." },
        { status: 400 },
      );

    const now = new Date().toISOString();
    await supabaseAdmin
      .from("group_calls")
      .update({ status: "ended", ended_at: now })
      .eq("group_id", groupId)
      .eq("status", "ringing")
      .lte("expires_at", now);

    const { data: call, error } = await supabaseAdmin
      .from("group_calls")
      .insert({ group_id: groupId, caller_id: userId, call_type: callType })
      .select("id, group_id, caller_id, call_type, status, created_at, expires_at")
      .single();
    if (error) {
      if (error.code === "23505")
        return NextResponse.json(
          { error: "In dieser Gruppe läuft bereits ein Anruf." },
          { status: 409 },
        );
      throw error;
    }

    const participants = [
      { call_id: call.id, user_id: userId, status: "accepted", joined_at: now },
      ...invitees.map((id) => ({ call_id: call.id, user_id: id, status: "invited" })),
    ];
    const { error: participantError } = await supabaseAdmin
      .from("group_call_participants")
      .insert(participants);
    if (participantError) {
      await supabaseAdmin.from("group_calls").delete().eq("id", call.id);
      throw participantError;
    }
    await sendGroupCallPushNotification({ groupId, callerId: userId, callType });
    return NextResponse.json({ call }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Group call start:", error);
    return NextResponse.json(
      { error: "Gruppenanruf konnte nicht gestartet werden." },
      { status: 500 },
    );
  }
}
