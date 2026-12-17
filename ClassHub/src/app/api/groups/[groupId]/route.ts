import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

type Context = { params: Promise<{ groupId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function DELETE(request: Request, context: Context) {
  try {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    }
    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    const { groupId } = await context.params;
    if (!UUID.test(groupId))
      return NextResponse.json({ error: "Ungültige Gruppen-ID." }, { status: 400 });
    const { data: rooms, error: roomsError } = await supabaseAdmin
      .from("rooms")
      .select("id")
      .eq("group_id", groupId);
    if (roomsError) throw roomsError;

    const roomIds = (rooms ?? []).map((room) => room.id);
    let attachmentPaths: string[] = [];
    if (roomIds.length) {
      const { data: messages, error: messagesError } = await supabaseAdmin
        .from("messages")
        .select("attachment_path")
        .in("room_id", roomIds);
      if (messagesError) throw messagesError;
      attachmentPaths = (messages ?? [])
        .map((message) => message.attachment_path)
        .filter((path): path is string => Boolean(path));
    }

    const { error } = await supabaseAdmin.rpc("classhub_delete_group", {
      p_group_id: groupId,
      p_actor_id: userId,
    });
    if (error)
      return NextResponse.json({ error: "Die Aktion ist nicht erlaubt." }, { status: 403 });

    let storageCleanupPending = false;
    if (attachmentPaths.length) {
      const { error: storageError } = await supabaseAdmin.storage
        .from("chat-attachments")
        .remove(attachmentPaths);
      if (storageError) {
        storageCleanupPending = true;
        console.error("Group attachment cleanup:", storageError);
      }
    }

    return NextResponse.json({ success: true, storageCleanupPending });
  } catch (error) {
    console.error("Delete group:", error);
    return NextResponse.json(
      { error: "Die Gruppe konnte nicht gelöscht werden." },
      { status: 500 },
    );
  }
}
