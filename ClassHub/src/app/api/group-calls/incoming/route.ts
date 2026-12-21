import { NextResponse } from "next/server";
import { getApprovedSessionUserId } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    const { data: invitations, error: invitationError } = await supabaseAdmin
      .from("group_call_participants")
      .select("call_id")
      .eq("user_id", userId)
      .eq("status", "invited");
    if (invitationError) throw invitationError;
    const ids = (invitations ?? []).map((item) => item.call_id);
    if (!ids.length)
      return NextResponse.json({ calls: [] }, { headers: { "Cache-Control": "no-store" } });
    const now = new Date().toISOString();
    const { data: calls, error } = await supabaseAdmin
      .from("group_calls")
      .select("id, group_id, caller_id, call_type, status, created_at, expires_at")
      .in("id", ids)
      .eq("status", "ringing")
      .gt("expires_at", now)
      .order("created_at", { ascending: false })
      .limit(5);
    if (error) throw error;
    const enriched = await Promise.all(
      (calls ?? []).map(async (call) => {
        const [{ data: group }, { data: caller }] = await Promise.all([
          supabaseAdmin.from("groups").select("name").eq("id", call.group_id).maybeSingle(),
          supabaseAdmin.from("profiles").select("username").eq("id", call.caller_id).maybeSingle(),
        ]);
        return {
          ...call,
          group_name: group?.name ?? "Gruppenchat",
          caller_name: caller?.username ?? "Jemand",
        };
      }),
    );
    return NextResponse.json(
      { calls: enriched },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    console.error("Incoming group calls:", error);
    return NextResponse.json(
      { error: "Gruppenanrufe konnten nicht geladen werden." },
      { status: 500 },
    );
  }
}
