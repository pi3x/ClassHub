import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

type Context = { params: Promise<{ groupId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function getIds(context: Context) {
  const userId = await getApprovedSessionUserId();
  const { groupId } = await context.params;
  if (!userId)
    return { response: NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 }) };
  if (!UUID.test(groupId))
    return { response: NextResponse.json({ error: "Ungültige Gruppen-ID." }, { status: 400 }) };
  return { userId, groupId };
}

export async function PATCH(request: Request, context: Context) {
  try {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    }
    const ids = await getIds(context);
    if ("response" in ids) return ids.response;
    const body = await request.json();
    const targetUserId = typeof body.targetUserId === "string" ? body.targetUserId : "";
    const role = body.role;
    if (!UUID.test(targetUserId) || !["admin", "member"].includes(role)) {
      return NextResponse.json(
        { error: "Ungültige Mitglieds- oder Rollenangabe." },
        { status: 400 },
      );
    }
    const { error } = await supabaseAdmin.rpc("classhub_set_group_member_role", {
      p_group_id: ids.groupId,
      p_actor_id: ids.userId,
      p_target_user_id: targetUserId,
      p_role: role,
    });
    if (error)
      return NextResponse.json({ error: "Die Aktion ist nicht erlaubt." }, { status: 403 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Group member PATCH:", error);
    return NextResponse.json({ error: "Die Rolle konnte nicht geändert werden." }, { status: 500 });
  }
}

export async function DELETE(request: Request, context: Context) {
  try {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    }
    const ids = await getIds(context);
    if ("response" in ids) return ids.response;
    const body = await request.json();
    const targetUserId = typeof body.targetUserId === "string" ? body.targetUserId : "";
    if (!UUID.test(targetUserId))
      return NextResponse.json({ error: "Ungültige Mitglieds-ID." }, { status: 400 });
    const { error } = await supabaseAdmin.rpc("classhub_remove_group_member", {
      p_group_id: ids.groupId,
      p_actor_id: ids.userId,
      p_target_user_id: targetUserId,
    });
    if (error)
      return NextResponse.json({ error: "Die Aktion ist nicht erlaubt." }, { status: 403 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Group member DELETE:", error);
    return NextResponse.json(
      { error: "Das Mitglied konnte nicht entfernt werden." },
      { status: 500 },
    );
  }
}
