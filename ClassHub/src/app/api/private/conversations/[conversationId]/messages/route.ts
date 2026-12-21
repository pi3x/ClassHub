import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { sendPrivatePushNotification } from "@/lib/web-push";

export const dynamic = "force-dynamic";

type Context = {
  params: Promise<{ conversationId: string }>;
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

type PrivateMessageRecord = {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  created_at: string;
  message_type: "text" | "image" | "file" | "audio";
  attachment_path: string | null;
  attachment_name: string | null;
  attachment_type: string | null;
  attachment_size: number | null;
};

async function addSignedUrls(messages: PrivateMessageRecord[]) {
  return Promise.all(
    messages.map(async (message) => {
      if (!message.attachment_path) return { ...message, attachment_url: null };
      const { data, error } = await supabaseAdmin.storage
        .from(BUCKET)
        .createSignedUrl(message.attachment_path, SIGNED_URL_SECONDS);
      return {
        ...message,
        attachment_url: error || !data?.signedUrl ? null : data.signedUrl,
      };
    }),
  );
}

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

export async function GET(request: Request, context: Context) {
  try {
    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

    const { conversationId } = await context.params;
    const conversation = await getAuthorizedConversation(conversationId, userId);
    if (!conversation) {
      return NextResponse.json({ error: "Kein Zugriff auf diesen Chat." }, { status: 403 });
    }

    const params = new URL(request.url).searchParams;
    if (params.has("search")) {
      let searchQuery = supabaseAdmin
        .from("private_messages")
        .select("id, sender_id, body, created_at, attachment_name, attachment_type")
        .eq("conversation_id", conversation.id);
      const term = params.get("search")?.trim().slice(0, 100);
      if (term) searchQuery = searchQuery.ilike("body", "%" + term.replace(/[%_]/g, "") + "%");
      const author = params.get("author")?.trim().slice(0, 24);
      if (author) {
        const people = await supabaseAdmin
          .from("profiles")
          .select("id")
          .ilike("username", "%" + author.replace(/[%_]/g, "") + "%")
          .limit(100);
        if (people.error) throw people.error;
        const ids = (people.data ?? []).map((p) => p.id);
        if (!ids.length) return NextResponse.json({ messages: [] });
        searchQuery = searchQuery.in("sender_id", ids);
      }
      const from = params.get("from"),
        to = params.get("to"),
        kind = params.get("kind");
      if (from && Number.isFinite(Date.parse(from)))
        searchQuery = searchQuery.gte("created_at", from);
      if (to && Number.isFinite(Date.parse(to))) searchQuery = searchQuery.lte("created_at", to);
      if (kind === "files") searchQuery = searchQuery.not("attachment_path", "is", null);
      if (kind === "images") searchQuery = searchQuery.like("attachment_type", "image/%");
      if (kind === "audio") searchQuery = searchQuery.like("attachment_type", "audio/%");
      const { data, error } = await searchQuery.order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return NextResponse.json({ messages: data ?? [] });
    }

    const { data, error } = await supabaseAdmin
      .from("private_messages")
      .select(
        "id, conversation_id, sender_id, body, created_at, message_type, attachment_path, attachment_name, attachment_type, attachment_size",
      )
      .eq("conversation_id", conversation.id)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) throw error;

    return NextResponse.json(
      { messages: await addSignedUrls((data ?? []).reverse() as PrivateMessageRecord[]) },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    console.error("Private messages GET:", error);
    return NextResponse.json(
      { error: "Nachrichten konnten nicht geladen werden." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request, context: Context) {
  let uploadedPath: string | null = null;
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

    const contentType = request.headers.get("content-type") ?? "";
    let message = "";
    let file: File | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      message = String(formData.get("message") ?? "").trim();
      const uploadedFile = formData.get("file");
      if (uploadedFile instanceof File && uploadedFile.size > 0) file = uploadedFile;
    } else {
      const body = await request.json();
      message = String(body.message ?? "").trim();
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
      message_type: "text" as "text" | "image" | "file" | "audio",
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
      const path = `private/${conversation.id}/${userId}/${crypto.randomUUID()}-${safeName}`;
      const { error: uploadError } = await supabaseAdmin.storage
        .from(BUCKET)
        .upload(path, new Uint8Array(await file.arrayBuffer()), {
          contentType: mimeType,
          upsert: false,
        });
      if (uploadError) throw uploadError;
      uploadedPath = path;

      attachment = {
        message_type: mimeType.startsWith("image/")
          ? "image"
          : mimeType.startsWith("audio/")
            ? "audio"
            : "file",
        attachment_path: path,
        attachment_name: safeName,
        attachment_type: mimeType,
        attachment_size: file.size,
      };
    }

    const { data, error } = await supabaseAdmin
      .from("private_messages")
      .insert({
        conversation_id: conversation.id,
        sender_id: userId,
        body: message,
        ...attachment,
      })
      .select(
        "id, conversation_id, sender_id, body, created_at, message_type, attachment_path, attachment_name, attachment_type, attachment_size",
      )
      .single();

    if (error) throw error;
    uploadedPath = null;
    const [result] = await addSignedUrls([data as PrivateMessageRecord]);

    await sendPrivatePushNotification({
      conversationId: conversation.id,
      senderId: userId,
      messageBody:
        message || (attachment.message_type === "audio" ? "Sprachnachricht" : "Datei geteilt."),
    });

    return NextResponse.json({ message: result }, { status: 201 });
  } catch (error) {
    console.error("Private messages POST:", error);
    if (uploadedPath) {
      const { error: removeError } = await supabaseAdmin.storage
        .from(BUCKET)
        .remove([uploadedPath]);
      if (removeError) console.error("Private upload cleanup failed:", removeError);
    }
    return NextResponse.json({ error: "Nachricht konnte nicht gesendet werden." }, { status: 500 });
  }
}
