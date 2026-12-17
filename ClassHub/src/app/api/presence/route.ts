import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

export async function POST(request: Request) {
  try {
    if (!isSameOriginRequest(request))
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    const userId = await getApprovedSessionUserId();

    if (!userId) {
      return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    }

    const { data, error } = await supabaseAdmin
      .from("profiles")
      .update({
        last_seen_at: new Date().toISOString(),
      })
      .eq("id", userId)
      .eq("status", "approved")
      .select("id")
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: "Online-Status konnte nicht aktualisiert werden." },
        { status: 500 },
      );
    }

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Serverfehler." }, { status: 500 });
  }
}

export async function GET(request: Request) {
  try {
    const userId = await getApprovedSessionUserId();

    if (!userId) {
      return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const groupId = searchParams.get("groupId");

    if (!groupId) {
      return NextResponse.json({ error: "Gruppen-ID fehlt." }, { status: 400 });
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(groupId))
      return NextResponse.json({ error: "Ungültige Gruppen-ID." }, { status: 400 });

    // Prüfen, ob der Nutzer selbst Mitglied dieser Gruppe ist.
    const { data: ownMembership, error: ownError } = await supabaseAdmin
      .from("group_members")
      .select("group_id")
      .eq("group_id", groupId)
      .eq("user_id", userId)
      .maybeSingle();

    if (ownError || !ownMembership) {
      return NextResponse.json({ error: "Kein Zugriff auf diese Gruppe." }, { status: 403 });
    }

    const { data: members, error } = await supabaseAdmin
      .from("group_members")
      .select("user_id, profiles(username, last_seen_at)")
      .eq("group_id", groupId);

    if (error) {
      return NextResponse.json(
        { error: "Mitglieder konnten nicht geladen werden." },
        { status: 500 },
      );
    }

    const now = Date.now();

    const result = (members ?? []).map((member) => {
      const profile = Array.isArray(member.profiles) ? member.profiles[0] : member.profiles;

      const lastSeen = profile?.last_seen_at ? new Date(profile.last_seen_at).getTime() : 0;

      return {
        user_id: member.user_id,
        username: profile?.username ?? "Unbekannt",
        online: now - lastSeen < 15000,
        last_seen_at: profile?.last_seen_at ?? null,
      };
    });

    return NextResponse.json({ members: result });
  } catch {
    return NextResponse.json({ error: "Serverfehler." }, { status: 500 });
  }
}
