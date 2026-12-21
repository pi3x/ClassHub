import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { getApprovedSessionUserId } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

async function ensurePrivateCode(userId: string): Promise<string> {
  const { data: current, error: currentError } = await supabaseAdmin
    .from("profiles")
    .select("private_code")
    .eq("id", userId)
    .single();

  if (currentError) throw currentError;
  if (current.private_code) return current.private_code;

  for (let attempt = 0; attempt < 8; attempt++) {
    const code = `CH-${randomBytes(8).toString("hex").toUpperCase()}`;
    const { data, error } = await supabaseAdmin
      .from("profiles")
      .update({ private_code: code })
      .eq("id", userId)
      .is("private_code", null)
      .select("private_code")
      .maybeSingle();

    if (data?.private_code) return data.private_code;
    if (error && error.code !== "23505") throw error;

    const { data: refreshed, error: refreshError } = await supabaseAdmin
      .from("profiles")
      .select("private_code")
      .eq("id", userId)
      .single();

    if (refreshError) throw refreshError;
    if (refreshed.private_code) return refreshed.private_code;
  }

  throw new Error("Ein persönlicher Code konnte nicht erstellt werden.");
}

export async function GET() {
  try {
    const userId = await getApprovedSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    }

    const [code, requestsResult, conversationsResult] = await Promise.all([
      ensurePrivateCode(userId),
      supabaseAdmin
        .from("private_contact_requests")
        .select("id, requester_id, created_at")
        .eq("recipient_id", userId)
        .eq("status", "pending")
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("private_conversations")
        .select("id, user_one_id, user_two_id, created_at")
        .or(`user_one_id.eq.${userId},user_two_id.eq.${userId}`)
        .order("created_at", { ascending: false }),
    ]);

    if (requestsResult.error) throw requestsResult.error;
    if (conversationsResult.error) throw conversationsResult.error;

    const requesterIds = [...new Set((requestsResult.data ?? []).map((item) => item.requester_id))];
    const peerIds = [
      ...new Set(
        (conversationsResult.data ?? []).map((item) =>
          item.user_one_id === userId ? item.user_two_id : item.user_one_id,
        ),
      ),
    ];
    const profileIds = [...new Set([...requesterIds, ...peerIds])];

    const profilesResult = profileIds.length
      ? await supabaseAdmin
          .from("profiles")
          .select("id, username, avatar_url")
          .in("id", profileIds)
          .eq("status", "approved")
      : { data: [], error: null };

    if (profilesResult.error) throw profilesResult.error;

    const profilesById = new Map(
      (profilesResult.data ?? []).map((profile) => [profile.id, profile]),
    );

    const incomingRequests = (requestsResult.data ?? [])
      .map((request) => {
        const profile = profilesById.get(request.requester_id);
        return profile
          ? {
              id: request.id,
              userId: profile.id,
              username: profile.username,
              avatarUrl: profile.avatar_url ?? null,
              createdAt: request.created_at,
            }
          : null;
      })
      .filter(Boolean);

    const conversationIds = (conversationsResult.data ?? []).map((conversation) => conversation.id);
    const latestResult = conversationIds.length
      ? await supabaseAdmin
          .from("private_messages")
          .select("conversation_id, sender_id, body, created_at, message_type")
          .in("conversation_id", conversationIds)
          .order("created_at", { ascending: false })
          .limit(500)
      : { data: [], error: null };
    if (latestResult.error) throw latestResult.error;
    const latestByConversation = new Map<string, NonNullable<typeof latestResult.data>[number]>();
    for (const message of latestResult.data ?? []) {
      if (!latestByConversation.has(message.conversation_id)) {
        latestByConversation.set(message.conversation_id, message);
      }
    }

    const contacts = (conversationsResult.data ?? [])
      .map((conversation) => {
        const peerId =
          conversation.user_one_id === userId ? conversation.user_two_id : conversation.user_one_id;
        const profile = profilesById.get(peerId);
        const last = latestByConversation.get(conversation.id);
        return profile
          ? {
              conversationId: conversation.id,
              userId: profile.id,
              username: profile.username,
              avatarUrl: profile.avatar_url ?? null,
              lastMessage: last
                ? {
                    body: last.body,
                    createdAt: last.created_at,
                    senderId: last.sender_id,
                    type: last.message_type,
                  }
                : null,
            }
          : null;
      })
      .filter(Boolean);

    return NextResponse.json(
      { privateCode: code, incomingRequests, contacts },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    console.error("Private overview:", error);
    return NextResponse.json(
      {
        error:
          "Private Nachrichten konnten nicht geladen werden. Wurde die Datenbankmigration ausgeführt?",
      },
      { status: 500 },
    );
  }
}
