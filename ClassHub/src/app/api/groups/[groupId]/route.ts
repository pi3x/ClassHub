import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

type Context = { params: Promise<{ groupId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function DELETE(_request: Request, context: Context) {
  try {
    const userId = await getSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    const { groupId } = await context.params;
    if (!UUID.test(groupId)) return NextResponse.json({ error: "Ungültige Gruppen-ID." }, { status: 400 });
    const { data: profile } = await supabaseAdmin.from("profiles").select("status").eq("id", userId).maybeSingle();
    if (profile?.status !== "approved") return NextResponse.json({ error: "Dein Konto ist nicht freigeschaltet." }, { status: 403 });

    const { data: rooms, error: roomsError } = await supabaseAdmin
      .from("rooms").select("id").eq("group_id", groupId);
    if (roomsError) throw roomsError;

    const roomIds = (rooms ?? []).map(room => room.id);
    let attachmentPaths: string[] = [];
    if (roomIds.length) {
      const { data: messages, error: messagesError } = await supabaseAdmin
        .from("messages").select("attachment_path").in("room_id", roomIds);
      if (messagesError) throw messagesError;
      attachmentPaths = (messages ?? [])
        .map(message => message.attachment_path)
        .filter((path): path is string => Boolean(path));
    }

    const { error } = await supabaseAdmin.rpc("classhub_delete_group", {
      p_group_id: groupId,
      p_actor_id: userId
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 403 });

    let storageCleanupPending = false;
    if (attachmentPaths.length) {
      const { error: storageError } = await supabaseAdmin.storage
        .from("chat-attachments").remove(attachmentPaths);
      if (storageError) {
        storageCleanupPending = true;
        console.error("Group attachment cleanup:", storageError);
      }
    }

    return NextResponse.json({ success: true, storageCleanupPending });
  } catch (error) {
    console.error("Delete group:", error);
    return NextResponse.json({ error: "Die Gruppe konnte nicht gelöscht werden." }, { status: 500 });
  }
}
