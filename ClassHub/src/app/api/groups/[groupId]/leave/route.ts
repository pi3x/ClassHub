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

    const body = await request.json().catch(() => ({}));
    const successorUserId = typeof body.successorUserId === "string" ? body.successorUserId : null;
    if (successorUserId && !UUID.test(successorUserId)) {
      return NextResponse.json({ error: "Ungültiger Nachfolger." }, { status: 400 });
    }

    const { error } = await supabaseAdmin.rpc("classhub_leave_group", {
      p_group_id: groupId,
      p_user_id: userId,
      p_successor_user_id: successorUserId,
    });
    if (error)
      return NextResponse.json({ error: "Die Aktion ist nicht erlaubt." }, { status: 403 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Leave group:", error);
    return NextResponse.json(
      { error: "Die Gruppe konnte nicht verlassen werden." },
      { status: 500 },
    );
  }
}
