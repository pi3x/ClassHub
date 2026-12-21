import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { sendGroupPushNotifications } from "@/lib/web-push";
import { WORKSPACE_PREFIX } from "@/lib/workspace-events";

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
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function hasMatchingFileSignature(file: File, mimeType: string): Promise<boolean> {
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const text = new TextDecoder("ascii").decode(bytes);

  if (mimeType === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mimeType === "image/png")
    return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every(
      (byte, index) => bytes[index] === byte,
    );
  if (mimeType === "image/gif") return text.startsWith("GIF87a") || text.startsWith("GIF89a");
  if (mimeType === "image/webp") return text.startsWith("RIFF") && text.slice(8, 12) === "WEBP";
  if (mimeType === "application/pdf") return text.startsWith("%PDF-");
  if (mimeType === "text/plain") {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return !bytes.includes(0);
    } catch {
      return false;
    }
  }
  if (
    [
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.ms-powerpoint",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ].includes(mimeType)
  ) {
    const zip =
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      (bytes[2] === 0x03 || bytes[2] === 0x05) &&
      (bytes[3] === 0x04 || bytes[3] === 0x06);
    const ole = bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
    return zip || ole;
  }
  if (mimeType === "audio/webm")
    return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  if (mimeType === "audio/ogg") return text.startsWith("OggS");
  if (mimeType === "audio/mp4") return text.slice(4, 8) === "ftyp";
  if (mimeType === "audio/mpeg")
    return text.startsWith("ID3") || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
  if (mimeType === "audio/wav") return text.startsWith("RIFF") && text.slice(8, 12) === "WAVE";
  return false;
}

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
        .createSignedUrl(message.attachment_path, SIGNED_URL_SECONDS);

      if (error || !data?.signedUrl) {
        console.error("Signed URL konnte nicht erstellt werden:", error);

        return {
          ...message,
          attachment_url: null,
        };
      }

      return {
        ...message,
        attachment_url: data.signedUrl,
      };
    }),
  );
}

export async function GET(req: Request, context: Context) {
  try {
    const userId = await getApprovedSessionUserId();

    if (!userId) {
      return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    }

    const { groupId } = await context.params;
    if (!UUID.test(groupId))
      return NextResponse.json({ error: "Ungültige Gruppen-ID." }, { status: 400 });
    const room = await getAuthorizedRoom(groupId, userId);

    if (!room) {
      return NextResponse.json({ error: "Kein Zugriff auf diese Gruppe." }, { status: 403 });
    }

    const params = new URL(req.url).searchParams;
    if (params.get("revision") === "1") {
      const recent = await supabaseAdmin.from("messages").select("id")
        .eq("room_id", room.id).not("body", "like", WORKSPACE_PREFIX + "%")
        .order("created_at", { ascending: false }).limit(100);
      if (recent.error) throw recent.error;
      const ids = (recent.data ?? []).map((m) => m.id);
      const reactions = ids.length ? await supabaseAdmin.from("message_reactions")
        .select("created_at", { count: "exact" }).in("message_id", ids)
        .order("created_at", { ascending: false }).limit(1) : { data: [], count: 0, error: null };
      if (reactions.error) throw reactions.error;
      return NextResponse.json({ revision: ids.join(",") + ":" + reactions.count + ":" + (reactions.data?.[0]?.created_at ?? "") });
    }
    if (params.get("workspace") === "1") {
      const after = params.get("after");
      if (after && Number.isFinite(Date.parse(after))) {
        const offset = Math.max(0, Math.min(1000000, Number(params.get("offset")) || 0));
        const result = await supabaseAdmin.from("messages").select("id, user_id, body, created_at")
          .eq("room_id", room.id).like("body", WORKSPACE_PREFIX + "%").gte("created_at", after)
          .order("created_at", { ascending: true }).order("id", { ascending: true }).range(offset, offset + 499);
        if (result.error) throw result.error;
        const rows = result.data ?? [];
        return NextResponse.json({ records: rows, nextOffset: rows.length === 500 ? offset + 500 : null });
      }
      let query = supabaseAdmin.from("messages")
        .select("id, user_id, body, created_at")
        .eq("room_id", room.id)
        .like("body", WORKSPACE_PREFIX + "%")
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(500);
      const before = params.get("before");
      if (before) query = query.lt("created_at", before);
      const { data, error } = await query;
      if (error) throw error;
      const rows = data ?? [];
      return NextResponse.json({ records: rows.slice().reverse(), next: rows.length === 500 ? rows[rows.length - 1].created_at : null });
    }

    const thread = params.get("thread");
    if (thread && UUID.test(thread)) {
      const { data, error } = await supabaseAdmin.from("messages")
        .select("id, body, created_at, user_id, reply_to_message_id, profiles!messages_user_id_fkey(username)")
        .eq("room_id", room.id).or(`id.eq.${thread},reply_to_message_id.eq.${thread}`)
        .not("body", "like", WORKSPACE_PREFIX + "%").order("created_at", { ascending: true }).limit(500);
      if (error) throw error;
      return NextResponse.json({ messages: data ?? [] });
    }

    if (params.get("media") === "1") {
      let query = supabaseAdmin.from("messages")
        .select("id, body, created_at, user_id, profiles!messages_user_id_fkey(username), attachment_path, attachment_name, attachment_type, attachment_size")
        .eq("room_id", room.id).not("attachment_path", "is", null)
        .order("created_at", { ascending: false }).limit(50);
      const before = params.get("before");
      if (before) query = query.lt("created_at", before);
      const { data, error } = await query;
      if (error) throw error;
      const rows = (data ?? []) as MessageRecord[];
      return NextResponse.json({ messages: await addSignedUrls(rows), next: rows.length === 50 ? rows[rows.length - 1].created_at : null });
    }

    if (params.get("summary") === "1") {
      const { data, error } = await supabaseAdmin.from("messages")
        .select("id, user_id, body, created_at, reply_to_message_id")
        .eq("room_id", room.id).not("body", "like", WORKSPACE_PREFIX + "%")
        .order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      const parentIds = [...new Set((data ?? []).map((m) => m.reply_to_message_id).filter((id): id is string => Boolean(id)))];
      const parents = parentIds.length ? await supabaseAdmin.from("messages").select("id, user_id").in("id", parentIds) : { data: [], error: null };
      if (parents.error) throw parents.error;
      const ownIds = new Set((parents.data ?? []).filter((p) => p.user_id === userId).map((p) => p.id));
      return NextResponse.json({ messages: (data ?? []).map((m) => ({ ...m, reply_to_me: !!m.reply_to_message_id && ownIds.has(m.reply_to_message_id) })) });
    }

    const search = params.get("search")?.trim().slice(0, 100) ?? "";
    if (params.has("search")) {
      let query = supabaseAdmin.from("messages")
        .select("id, user_id, body, created_at, attachment_name, attachment_type, profiles!messages_user_id_fkey(username)")
        .eq("room_id", room.id)
        .not("body", "like", WORKSPACE_PREFIX + "%");
      if (search) query = query.ilike("body", "%" + search.replace(/[%_]/g, "") + "%");
      const author = params.get("author")?.trim().slice(0, 24);
      if (author) {
        const people = await supabaseAdmin.from("profiles").select("id").ilike("username", "%" + author.replace(/[%_]/g, "") + "%").limit(100);
        if (people.error) throw people.error;
        const ids = (people.data ?? []).map((p) => p.id);
        if (!ids.length) return NextResponse.json({ messages: [] });
        query = query.in("user_id", ids);
      }
      const from = params.get("from"), to = params.get("to");
      if (from && Number.isFinite(Date.parse(from))) query = query.gte("created_at", from);
      if (to && Number.isFinite(Date.parse(to))) query = query.lte("created_at", to);
      const kind = params.get("kind");
      if (kind === "files") query = query.not("attachment_path", "is", null);
      if (kind === "images") query = query.like("attachment_type", "image/%");
      if (kind === "audio") query = query.like("attachment_type", "audio/%");
      const { data, error } = await query.order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return NextResponse.json({ messages: data ?? [] });
    }

    let anchorTime: string | null = null;
    const around = params.get("around");
    if (around && UUID.test(around)) {
      const anchor = await supabaseAdmin.from("messages").select("created_at")
        .eq("room_id", room.id).eq("id", around).maybeSingle();
      if (anchor.error) throw anchor.error;
      anchorTime = anchor.data?.created_at ?? null;
    }
    let messageQuery = supabaseAdmin
      .from("messages")
      .select(
        `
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
      `,
      )
      .eq("room_id", room.id)
      .not("body", "like", WORKSPACE_PREFIX + "%")
      .order("created_at", { ascending: false })
      .limit(100);
    if (anchorTime) messageQuery = messageQuery.lte("created_at", anchorTime);
    const { data, error } = await messageQuery;

    if (error) throw error;

    const baseMessages = (data ?? []).slice().reverse();
    const parentIds = [
      ...new Set(
        baseMessages
          .map((message) => message.reply_to_message_id)
          .filter((id): id is string => Boolean(id)),
      ),
    ];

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
            .in(
              "message_id",
              baseMessages.map((message) => message.id),
            )
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (parentsResult.error) throw parentsResult.error;
    if (reactionsResult.error) throw reactionsResult.error;

    const parentsById = new Map((parentsResult.data ?? []).map((parent) => [parent.id, parent]));
    const reactionsByMessage = new Map<string, { emoji: string; user_id: string }[]>();
    for (const reaction of reactionsResult.data ?? []) {
      const current = reactionsByMessage.get(reaction.message_id) ?? [];
      current.push({ emoji: reaction.emoji, user_id: reaction.user_id });
      reactionsByMessage.set(reaction.message_id, current);
    }

    const enrichedMessages = baseMessages.map((message) => ({
      ...message,
      reply_to: message.reply_to_message_id
        ? (parentsById.get(message.reply_to_message_id) ?? null)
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
      },
    );
  } catch (error) {
    console.error("Messages GET:", error);

    return NextResponse.json(
      { error: "Nachrichten konnten nicht geladen werden." },
      { status: 500 },
    );
  }
}

export async function POST(req: Request, context: Context) {
  let uploadedPath: string | null = null;

  try {
    if (!isSameOriginRequest(req)) {
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    }
    const userId = await getApprovedSessionUserId();

    if (!userId) {
      return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    }

    const { groupId } = await context.params;
    if (!UUID.test(groupId))
      return NextResponse.json({ error: "Ungültige Gruppen-ID." }, { status: 400 });
    const room = await getAuthorizedRoom(groupId, userId);

    if (!room) {
      return NextResponse.json({ error: "Kein Zugriff auf diese Gruppe." }, { status: 403 });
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
      if (!UUID.test(replyToMessageId))
        return NextResponse.json({ error: "Ungültige beantwortete Nachricht." }, { status: 400 });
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
          { status: 400 },
        );
      }
    }

    if (message.length > 2000) {
      return NextResponse.json(
        { error: "Nachrichten dürfen maximal 2000 Zeichen lang sein." },
        { status: 400 },
      );
    }

    if (!message && !file) {
      return NextResponse.json(
        { error: "Bitte gib eine Nachricht ein oder wähle eine Datei aus." },
        { status: 400 },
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
          { status: 400 },
        );
      }

      if (file.size > MAX_FILE_SIZE) {
        return NextResponse.json(
          { error: "Dateien dürfen maximal 20 MB groß sein." },
          { status: 400 },
        );
      }

      if (!(await hasMatchingFileSignature(file, mimeType))) {
        return NextResponse.json(
          { error: "Der Dateityp konnte nicht verifiziert werden." },
          { status: 400 },
        );
      }

      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100) || "datei";

      const path = `${groupId}/${userId}/${crypto.randomUUID()}-${safeName}`;

      const { error: uploadError } = await supabaseAdmin.storage
        .from(BUCKET)
        .upload(path, new Uint8Array(await file.arrayBuffer()), {
          contentType: mimeType,
          upsert: false,
        });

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
      .select(
        `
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
      `,
      )
      .single();

    if (error) throw error;

    // Die Nachricht ist gespeichert: Den Anhang ab jetzt nicht mehr aufräumen.
    uploadedPath = null;

    const [result] = await addSignedUrls([data]);

    // Push ist unabhängig vom Speichern der Nachricht.
    if (!message.startsWith(WORKSPACE_PREFIX)) try {
      await sendGroupPushNotifications({
        groupId,
        senderId: userId,
        messageBody: message || "Datei geteilt.",
      });
    } catch (pushError) {
      console.error("Gruppen-Push fehlgeschlagen:", pushError);
    }

    return NextResponse.json({ message: result }, { status: 201 });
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
      { status: 500 },
    );
  }
}
