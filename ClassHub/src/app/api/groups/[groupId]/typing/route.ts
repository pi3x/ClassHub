import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

type Context = {
  params: Promise<{ groupId: string }>;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function checkMembership(groupId: string, userId: string) {
  const { data } = await supabaseAdmin
    .from("group_members")
    .select("group_id")
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .maybeSingle();

  return Boolean(data);
}

// Schreibstatus aktualisieren oder beenden.
export async function POST(req: Request, context: Context) {
  try {
    if (!isSameOriginRequest(req))
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    const userId = await getApprovedSessionUserId();

    if (!userId) {
      return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    }

    const { groupId } = await context.params;
    if (!UUID.test(groupId))
      return NextResponse.json({ error: "Ungültige Gruppen-ID." }, { status: 400 });

    if (!(await checkMembership(groupId, userId))) {
      return NextResponse.json({ error: "Kein Zugriff auf diese Gruppe." }, { status: 403 });
    }

    const body = await req.json();
    const typing = body.typing === true;

    if (!typing) {
      const { error } = await supabaseAdmin
        .from("typing_status")
        .delete()
        .eq("group_id", groupId)
        .eq("user_id", userId);

      if (error) throw error;

      return NextResponse.json({ success: true });
    }

    const { error } = await supabaseAdmin.from("typing_status").upsert(
      {
        group_id: groupId,
        user_id: userId,
        updated_at: new Date().toISOString(),
      },
      {
        onConflict: "group_id,user_id",
      },
    );

    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Typing POST:", error);

    return NextResponse.json(
      { error: "Schreibstatus konnte nicht aktualisiert werden." },
      { status: 500 },
    );
  }
}

// Aktuell schreibende Gruppenmitglieder abrufen.
export async function GET(_req: Request, context: Context) {
  try {
    const userId = await getApprovedSessionUserId();

    if (!userId) {
      return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    }

    const { groupId } = await context.params;
    if (!UUID.test(groupId))
      return NextResponse.json({ error: "Ungültige Gruppen-ID." }, { status: 400 });

    if (!(await checkMembership(groupId, userId))) {
      return NextResponse.json({ error: "Kein Zugriff auf diese Gruppe." }, { status: 403 });
    }

    const cutoff = new Date(Date.now() - 4000).toISOString();

    const { data, error } = await supabaseAdmin
      .from("typing_status")
      .select("user_id, updated_at, profiles(username)")
      .eq("group_id", groupId)
      .gte("updated_at", cutoff)
      .neq("user_id", userId);

    if (error) throw error;

    const typingUsers = (data ?? []).map((entry) => {
      const profile = Array.isArray(entry.profiles) ? entry.profiles[0] : entry.profiles;

      return {
        user_id: entry.user_id,
        username: profile?.username ?? "Unbekannt",
      };
    });

    return NextResponse.json({ typingUsers });
  } catch (error) {
    console.error("Typing GET:", error);

    return NextResponse.json(
      { error: "Schreibstatus konnte nicht geladen werden." },
      { status: 500 },
    );
  }
}
