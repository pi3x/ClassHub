import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

type Context = {
  params: Promise<{ groupId: string; messageId: string }>;
};

const ALLOWED_EMOJIS = new Set(["👍", "❤️", "😂", "😮", "😢", "🔥"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function getAuthorizedMessage(groupId: string, messageId: string, userId: string) {
  const { data: membership, error: membershipError } = await supabaseAdmin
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

  const { data: message, error: messageError } = await supabaseAdmin
    .from("messages")
    .select("id")
    .eq("id", messageId)
    .eq("room_id", room.id)
    .maybeSingle();

  if (messageError || !message) return null;
  return message;
}

export async function POST(req: Request, context: Context) {
  try {
    if (!isSameOriginRequest(req))
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

    const { groupId, messageId } = await context.params;
    if (!UUID.test(groupId) || !UUID.test(messageId))
      return NextResponse.json({ error: "Ungültige ID." }, { status: 400 });
    if (!(await getAuthorizedMessage(groupId, messageId, userId))) {
      return NextResponse.json({ error: "Kein Zugriff auf diese Nachricht." }, { status: 403 });
    }

    const body = await req.json();
    const emoji = String(body.emoji ?? "");
    if (!ALLOWED_EMOJIS.has(emoji)) {
      return NextResponse.json({ error: "Diese Reaktion ist nicht erlaubt." }, { status: 400 });
    }

    const { error } = await supabaseAdmin
      .from("message_reactions")
      .upsert(
        { message_id: messageId, user_id: userId, emoji },
        { onConflict: "message_id,user_id,emoji" },
      );

    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Message reaction POST:", error);
    return NextResponse.json(
      { error: "Reaktion konnte nicht gespeichert werden." },
      { status: 500 },
    );
  }
}

export async function DELETE(req: Request, context: Context) {
  try {
    if (!isSameOriginRequest(req))
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

    const { groupId, messageId } = await context.params;
    if (!UUID.test(groupId) || !UUID.test(messageId))
      return NextResponse.json({ error: "Ungültige ID." }, { status: 400 });
    if (!(await getAuthorizedMessage(groupId, messageId, userId))) {
      return NextResponse.json({ error: "Kein Zugriff auf diese Nachricht." }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const emoji = searchParams.get("emoji") ?? "";
    if (!ALLOWED_EMOJIS.has(emoji)) {
      return NextResponse.json({ error: "Diese Reaktion ist nicht erlaubt." }, { status: 400 });
    }

    const { error } = await supabaseAdmin
      .from("message_reactions")
      .delete()
      .eq("message_id", messageId)
      .eq("user_id", userId)
      .eq("emoji", emoji);

    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Message reaction DELETE:", error);
    return NextResponse.json({ error: "Reaktion konnte nicht entfernt werden." }, { status: 500 });
  }
}
