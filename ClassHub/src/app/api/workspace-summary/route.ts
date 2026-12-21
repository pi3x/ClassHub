import { NextResponse } from "next/server";
import { getApprovedSessionUserId } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { WORKSPACE_PREFIX } from "@/lib/workspace-events";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    const memberships = await supabaseAdmin
      .from("group_members")
      .select("group_id")
      .eq("user_id", userId);
    if (memberships.error) throw memberships.error;
    const ids = (memberships.data ?? []).map((m) => m.group_id);
    if (!ids.length) return NextResponse.json({ summaries: {} });
    const rooms = await supabaseAdmin
      .from("rooms")
      .select("id, group_id")
      .in("group_id", ids)
      .eq("name", "Gruppenchat");
    if (rooms.error) throw rooms.error;
    const summaries: Record<
      string,
      {
        id: string;
        user_id: string;
        body: string;
        created_at: string;
        reply_to_message_id: string | null;
        reply_to_me?: boolean;
      }[]
    > = {};
    const rows = rooms.data ?? [];
    for (let i = 0; i < rows.length; i += 8) {
      await Promise.all(
        rows.slice(i, i + 8).map(async (room) => {
          const result = await supabaseAdmin
            .from("messages")
            .select("id, user_id, body, created_at, reply_to_message_id")
            .eq("room_id", room.id)
            .not("body", "like", WORKSPACE_PREFIX + "%")
            .order("created_at", { ascending: false })
            .limit(50);
          if (result.error) throw result.error;
          summaries[room.group_id] = result.data ?? [];
        }),
      );
    }
    const parentIds = [
      ...new Set(
        Object.values(summaries)
          .flat()
          .map((m) => m.reply_to_message_id)
          .filter((id): id is string => !!id),
      ),
    ];
    const own = new Set<string>();
    for (let i = 0; i < parentIds.length; i += 100) {
      const parents = await supabaseAdmin
        .from("messages")
        .select("id")
        .in("id", parentIds.slice(i, i + 100))
        .eq("user_id", userId);
      if (parents.error) throw parents.error;
      for (const parent of parents.data ?? []) own.add(parent.id);
    }
    for (const messages of Object.values(summaries)) {
      for (const message of messages)
        message.reply_to_me = !!message.reply_to_message_id && own.has(message.reply_to_message_id);
    }
    return NextResponse.json({ summaries });
  } catch {
    return NextResponse.json(
      { error: "Aktivitäten konnten nicht geladen werden." },
      { status: 500 },
    );
  }
}
