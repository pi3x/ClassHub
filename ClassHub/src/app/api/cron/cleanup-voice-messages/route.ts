
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

const BUCKET = "chat-attachments";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;

  if (!secret) {
    return NextResponse.json(
      { error: "CRON_SECRET fehlt." },
      { status: 500 }
    );
  }

  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json(
      { error: "Nicht autorisiert." },
      { status: 401 }
    );
  }

  const cutoff = new Date(
    Date.now() - 7 * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data: oldMessages, error: fetchError } =
    await supabaseAdmin
      .from("messages")
      .select("id, attachment_path")
      .like("attachment_type", "audio/%")
      .lt("created_at", cutoff);

  if (fetchError) {
    console.error(fetchError);
    return NextResponse.json(
      { error: "Alte Nachrichten konnten nicht geladen werden." },
      { status: 500 }
    );
  }

  if (!oldMessages?.length) {
    return NextResponse.json({ success: true, deleted: 0 });
  }

  const paths = oldMessages
    .map((message) => message.attachment_path)
    .filter((path): path is string => Boolean(path));

  if (paths.length > 0) {
    const { error: storageError } = await supabaseAdmin
      .storage
      .from(BUCKET)
      .remove(paths);

    if (storageError) {
      console.error(storageError);
      return NextResponse.json(
        { error: "Audiodateien konnten nicht gelöscht werden." },
        { status: 500 }
      );
    }
  }

  const ids = oldMessages.map((message) => message.id);

  const { error: deleteError } = await supabaseAdmin
    .from("messages")
    .delete()
    .in("id", ids);

  if (deleteError) {
    console.error(deleteError);
    return NextResponse.json(
      { error: "Nachrichteneinträge konnten nicht gelöscht werden." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    success: true,
    deleted: ids.length,
  });
}
