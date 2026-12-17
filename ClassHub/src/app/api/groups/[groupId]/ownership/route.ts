import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

type Context = { params: Promise<{ groupId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request, context: Context) {
  try {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    }
    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    const { groupId } = await context.params;
    if (!UUID.test(groupId))
      return NextResponse.json({ error: "Ungültige Gruppen-ID." }, { status: 400 });

    const body = await request.json();
    const targetUserId = typeof body.targetUserId === "string" ? body.targetUserId : "";
    if (!UUID.test(targetUserId))
      return NextResponse.json({ error: "Ungültiger Nachfolger." }, { status: 400 });

    const { error } = await supabaseAdmin.rpc("classhub_transfer_group_ownership", {
      p_group_id: groupId,
      p_actor_id: userId,
      p_target_user_id: targetUserId,
    });
    if (error)
      return NextResponse.json({ error: "Die Aktion ist nicht erlaubt." }, { status: 403 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Ownership transfer:", error);
    return NextResponse.json({ error: "Die Owner-Übergabe ist fehlgeschlagen." }, { status: 500 });
  }
}
