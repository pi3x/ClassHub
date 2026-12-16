
import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

type Context = {
  params: Promise<{ groupId: string }>;
};

async function getAuthorizedRoom(groupId: string, userId: string) {
  const { data: membership, error: membershipError } =
    await supabaseAdmin
      .from("group_members")
      .select("group_id")
      .eq("group_id", groupId)
      .eq("user_id", userId)
      .maybeSingle();

  if (membershipError || !membership) return null;

  const { data: room, error: roomError } = await supabaseAdmin
    .from("rooms")
    .select("id")
    .eq("group_id", groupId)
    .eq("name", "Gruppenchat")
    .maybeSingle();

  if (roomError || !room) return null;

  return room;
}

export async function GET(_req: Request, context: Context) {
  try {
    const userId = await getSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    }

    const { groupId } = await context.params;
    const room = await getAuthorizedRoom(groupId, userId);

    if (!room) {
      return NextResponse.json({ error: "Kein Zugriff auf diese Gruppe." }, { status: 403 });
    }

    const { data, error } = await supabaseAdmin
      .from("messages")
      .select("id, body, created_at, user_id, profiles(username)")
      .eq("room_id", room.id)
      .order("created_at", { ascending: true })
      .limit(100);

    if (error) throw error;

    return NextResponse.json({ messages: data ?? [] });
  } catch (error) {
    console.error("Messages GET:", error);
    return NextResponse.json({ error: "Nachrichten konnten nicht geladen werden." }, { status: 500 });
  }
}

export async function POST(req: Request, context: Context) {
  try {
    const userId = await getSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    }

    const { groupId } = await context.params;
    const room = await getAuthorizedRoom(groupId, userId);

    if (!room) {
      return NextResponse.json({ error: "Kein Zugriff auf diese Gruppe." }, { status: 403 });
    }

    const body = await req.json();
    const message = String(body.message ?? "").trim();

    if (!message || message.length > 2000) {
      return NextResponse.json(
        { error: "Nachrichten müssen zwischen 1 und 2000 Zeichen lang sein." },
        { status: 400 }
      );
    }

    const { data, error } = await supabaseAdmin
      .from("messages")
      .insert({
        room_id: room.id,
        user_id: userId,
        body: message
      })
      .select("id, body, created_at, user_id, profiles(username)")
      .single();

    if (error) throw error;

    return NextResponse.json({ message: data }, { status: 201 });
  } catch (error) {
    console.error("Messages POST:", error);
    return NextResponse.json({ error: "Nachricht konnte nicht gesendet werden." }, { status: 500 });
  }
}
