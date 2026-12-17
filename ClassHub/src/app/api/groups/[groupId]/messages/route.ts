
import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { sendGroupPushNotifications } from "@/lib/web-push";

export const dynamic = "force-dynamic";

type Context = {
  params: Promise<{ groupId: string }>;
};

const BUCKET = "chat-attachments";
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const SIGNED_URL_SECONDS = 60 * 60;

const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "application/pdf",
  "text/plain",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "audio/wav",
]);

type MessageRecord = {
  id: string;
  body: string;
  created_at: string;
  user_id: string;
  profiles: { username: string }[] | { username: string } | null;
  attachment_path: string | null;
  attachment_name: string | null;
  attachment_type: string | null;
  attachment_size: number | null;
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

async function addSignedUrls(messages: MessageRecord[]) {
  return Promise.all(
    messages.map(async (message) => {
      if (!message.attachment_path) {
        return { ...message, attachment_url: null };
      }

      const { data, error } = await supabaseAdmin.storage
        .from(BUCKET)
        .createSignedUrl(
          message.attachment_path,
          SIGNED_URL_SECONDS
        );

      if (error || !data?.signedUrl) {
        console.error(
          "Signed URL konnte nicht erstellt werden:",
          error
        );

        return {
          ...message,
          attachment_url: null,
        };
      }

      return {
        ...message,
        attachment_url: data.signedUrl,
      };
    })
  );
}

export async function GET(_req: Request, context: Context) {
  try {
    const userId = await getSessionUserId();

    if (!userId) {
      return NextResponse.json(
        { error: "Nicht angemeldet." },
        { status: 401 }
      );
    }

    const { groupId } = await context.params;
    const room = await getAuthorizedRoom(groupId, userId);

    if (!room) {
      return NextResponse.json(
        { error: "Kein Zugriff auf diese Gruppe." },
        { status: 403 }
      );
    }

    const { data, error } = await supabaseAdmin
      .from("messages")
      .select(`
        id,
        body,
        created_at,
        user_id,
        profiles!messages_user_id_fkey(username),
        attachment_path,
        attachment_name,
        attachment_type,
        attachment_size,
        reply_to_message_id
      `)
      .eq("room_id", room.id)
      .order("created_at", { ascending: true })
      .limit(100);

    if (error) throw error;

    const baseMessages = data ?? [];
    const parentIds = [...new Set(baseMessages
      .map((message) => message.reply_to_message_id)
      .filter((id): id is string => Boolean(id)))];

    const [parentsResult, reactionsResult] = await Promise.all([
      parentIds.length
        ? supabaseAdmin
            .from("messages")
            .select("id, body, profiles!messages_user_id_fkey(username)")
            .in("id", parentIds)
        : Promise.resolve({ data: [], error: null }),
      baseMessages.length
        ? supabaseAdmin
            .from("message_reactions")
            .select("message_id, emoji, user_id")
            .in("message_id", baseMessages.map((message) => message.id))
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (parentsResult.error) throw parentsResult.error;
    if (reactionsResult.error) throw reactionsResult.error;

    const parentsById = new Map(
      (parentsResult.data ?? []).map((parent) => [parent.id, parent])
    );
    const reactionsByMessage = new Map<string, { emoji: string; user_id: string }[]>();
    for (const reaction of reactionsResult.data ?? []) {
      const current = reactionsByMessage.get(reaction.message_id) ?? [];
      current.push({ emoji: reaction.emoji, user_id: reaction.user_id });
      reactionsByMessage.set(reaction.message_id, current);
    }

    const enrichedMessages = baseMessages.map((message) => ({
      ...message,
      reply_to: message.reply_to_message_id
        ? parentsById.get(message.reply_to_message_id) ?? null
        : null,
      reactions: (reactionsByMessage.get(message.id) ?? []).reduce<
        { emoji: string; count: number; reacted_by_me: boolean }[]
      >((groups, reaction) => {
        const existing = groups.find((item) => item.emoji === reaction.emoji);
        if (existing) {
          existing.count += 1;
          existing.reacted_by_me ||= reaction.user_id === userId;
        } else {
          groups.push({
            emoji: reaction.emoji,
            count: 1,
            reacted_by_me: reaction.user_id === userId,
          });
        }
        return groups;
      }, []),
    }));

    const messages = await addSignedUrls(enrichedMessages);

    return NextResponse.json(
      { messages },
      {
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  } catch (error) {
    console.error("Messages GET:", error);

    return NextResponse.json(
      { error: "Nachrichten konnten nicht geladen werden." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request, context: Context) {
  let uploadedPath: string | null = null;

  try {
    const userId = await getSessionUserId();

    if (!userId) {
      return NextResponse.json(
        { error: "Nicht angemeldet." },
        { status: 401 }
      );
    }

    const { groupId } = await context.params;
    const room = await getAuthorizedRoom(groupId, userId);

    if (!room) {
      return NextResponse.json(
        { error: "Kein Zugriff auf diese Gruppe." },
        { status: 403 }
      );
    }

    const contentType = req.headers.get("content-type") ?? "";

    let message = "";
    let replyToMessageId: string | null = null;
    let file: File | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();

      message = String(formData.get("message") ?? "").trim();
      replyToMessageId = String(formData.get("replyToMessageId") ?? "") || null;

      const uploadedFile = formData.get("file");

      if (uploadedFile instanceof File && uploadedFile.size > 0) {
        file = uploadedFile;
      }
    } else {
      const body = await req.json();
      message = String(body.message ?? "").trim();
      replyToMessageId = String(body.replyToMessageId ?? "") || null;
    }

    if (replyToMessageId) {
      const { data: parentMessage, error: parentError } = await supabaseAdmin
        .from("messages")
        .select("id")
        .eq("id", replyToMessageId)
        .eq("room_id", room.id)
        .maybeSingle();

      if (parentError) throw parentError;
      if (!parentMessage) {
        return NextResponse.json(
          { error: "Die beantwortete Nachricht wurde nicht gefunden." },
          { status: 400 }
        );
      }
    }

    if (message.length > 2000) {
      return NextResponse.json(
        { error: "Nachrichten dürfen maximal 2000 Zeichen lang sein." },
        { status: 400 }
      );
    }

    if (!message && !file) {
      return NextResponse.json(
        { error: "Bitte gib eine Nachricht ein oder wähle eine Datei aus." },
        { status: 400 }
      );
    }

    let attachment = {
      attachment_path: null as string | null,
      attachment_name: null as string | null,
      attachment_type: null as string | null,
      attachment_size: null as number | null,
    };

    if (file) {
      const mimeType = file.type.split(";")[0].trim().toLowerCase();

      if (!ALLOWED_TYPES.has(mimeType)) {
        return NextResponse.json(
          { error: "Dieser Dateityp wird nicht unterstützt." },
          { status: 400 }
        );
      }

      if (file.size > MAX_FILE_SIZE) {
        return NextResponse.json(
          { error: "Dateien dürfen maximal 20 MB groß sein." },
          { status: 400 }
        );
      }

      const safeName = file.name
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(-100) || "datei";

      const path = `${groupId}/${userId}/${crypto.randomUUID()}-${safeName}`;

      const { error: uploadError } = await supabaseAdmin.storage
        .from(BUCKET)
        .upload(
          path,
          new Uint8Array(await file.arrayBuffer()),
          {
            contentType: mimeType,
            upsert: false,
          }
        );

      if (uploadError) throw uploadError;

      uploadedPath = path;

      attachment = {
        attachment_path: path,
        attachment_name: safeName,
        attachment_type: mimeType,
        attachment_size: file.size,
      };
    }

    const { data, error } = await supabaseAdmin
      .from("messages")
      .insert({
        room_id: room.id,
        user_id: userId,
        body: message,
        ...attachment,
        reply_to_message_id: replyToMessageId,
      })
      .select(`
        id,
        body,
        created_at,
        user_id,
        profiles!messages_user_id_fkey(username),
        attachment_path,
        attachment_name,
        attachment_type,
        attachment_size,
        reply_to_message_id
      `)
      .single();

    if (error) throw error;

    const [result] = await addSignedUrls([data]);

    // Best-effort delivery: a push failure must never undo a saved message.
    await sendGroupPushNotifications({
      groupId,
      senderId: userId,
      messageBody: message || "Datei geteilt.",
    });

    return NextResponse.json(
      { message: result },
      { status: 201 }
    );
  } catch (error) {
    console.error("Messages POST:", error);

    if (uploadedPath) {
      const { error: removeError } = await supabaseAdmin.storage
        .from(BUCKET)
        .remove([uploadedPath]);

      if (removeError) {
        console.error("Upload-Aufräumen fehlgeschlagen:", removeError);
      }
    }

    return NextResponse.json(
      { error: "Nachricht oder Datei konnte nicht gesendet werden." },
      { status: 500 }
    );
  }
}
