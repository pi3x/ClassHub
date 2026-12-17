import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

type Context = { params: Promise<{ groupId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(_request: Request, context: Context) {
  try {
    if (!isSameOriginRequest(_request)) {
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    }
    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    const { groupId } = await context.params;
    if (!UUID.test(groupId))
      return NextResponse.json({ error: "Ungültige Gruppen-ID." }, { status: 400 });

    const { data: joinCode, error } = await supabaseAdmin.rpc("classhub_regenerate_group_code", {
      p_group_id: groupId,
      p_actor_id: userId,
    });
    if (error)
      return NextResponse.json(
        { error: "Der Beitrittscode konnte nicht erneuert werden." },
        { status: 403 },
      );
    return NextResponse.json({ success: true, join_code: joinCode });
  } catch (error) {
    console.error("Regenerate join code:", error);
    return NextResponse.json(
      { error: "Der Beitrittscode konnte nicht erneuert werden." },
      { status: 500 },
    );
  }
}
