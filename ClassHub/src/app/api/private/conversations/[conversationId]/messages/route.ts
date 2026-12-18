import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

type Context = {
  params: Promise<{ conversationId: string }>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function getAuthorizedConversation(conversationId: string, userId: string) {
  if (!UUID.test(conversationId)) return null;

  const { data, error } = await supabaseAdmin
    .from("private_conversations")
    .select("id, user_one_id, user_two_id")
    .eq("id", conversationId)
    .or(`user_one_id.eq.${userId},user_two_id.eq.${userId}`)
    .maybeSingle();

  if (error || !data) return null;
  return data;
}

export async function GET(_request: Request, context: Context) {
  try {
    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

    const { conversationId } = await context.params;
    const conversation = await getAuthorizedConversation(conversationId, userId);
    if (!conversation) {
      return NextResponse.json({ error: "Kein Zugriff auf diesen Chat." }, { status: 403 });
    }

    const { data, error } = await supabaseAdmin
      .from("private_messages")
      .select("id, conversation_id, sender_id, body, created_at")
      .eq("conversation_id", conversation.id)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) throw error;

    return NextResponse.json(
      { messages: (data ?? []).reverse() },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    console.error("Private messages GET:", error);
    return NextResponse.json({ error: "Nachrichten konnten nicht geladen werden." }, { status: 500 });
  }
}

export async function POST(request: Request, context: Context) {
  try {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    }

    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

    const { conversationId } = await context.params;
    const conversation = await getAuthorizedConversation(conversationId, userId);
    if (!conversation) {
      return NextResponse.json({ error: "Kein Zugriff auf diesen Chat." }, { status: 403 });
    }

    const body = await request.json();
    const message = String(body.message ?? "").trim();

    if (!message || message.length > 2000) {
      return NextResponse.json(
        { error: "Nachrichten müssen zwischen 1 und 2000 Zeichen lang sein." },
        { status: 400 },
      );
    }

    const { data, error } = await supabaseAdmin
      .from("private_messages")
      .insert({
        conversation_id: conversation.id,
        sender_id: userId,
        body: message,
      })
      .select("id, conversation_id, sender_id, body, created_at")
      .single();

    if (error) throw error;

    return NextResponse.json({ message: data }, { status: 201 });
  } catch (error) {
    console.error("Private messages POST:", error);
    return NextResponse.json({ error: "Nachricht konnte nicht gesendet werden." }, { status: 500 });
  }
}
