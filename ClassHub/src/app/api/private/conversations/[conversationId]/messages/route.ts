import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ conversationId: string }> };
const BUCKET = "chat-attachments";
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const SIGNED_URL_SECONDS = 60 * 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_TYPES = new Set([
  "image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf", "text/plain",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav",
]);

async function getAuthorizedConversation(conversationId: string, userId: string) {
  if (!UUID.test(conversationId)) return null;
  const { data, error } = await supabaseAdmin.from("private_conversations")
    .select("id, user_one_id, user_two_id").eq("id", conversationId)
    .or(`user_one_id.eq.${userId},user_two_id.eq.${userId}`).maybeSingle();
  if (error || !data) return null;
  return data;
}

type AttachmentMessage = { attachment_path?: string | null; [key: string]: unknown };

async function signAttachment(message: AttachmentMessage) {
  if (!message.attachment_path) return { ...message, attachment_url: null };
  const { data, error } = await supabaseAdmin.storage.from(BUCKET)
    .createSignedUrl(message.attachment_path, SIGNED_URL_SECONDS);
  if (error || !data?.signedUrl) {
    console.error("Private attachment signed URL:", error);
    return { ...message, attachment_url: null };
  }
  return { ...message, attachment_url: data.signedUrl };
}

function signatureMatches(bytes: Uint8Array, mime: string) {
  const ascii = new TextDecoder("ascii").decode(bytes);
  if (mime === "image/jpeg") return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (mime === "image/png") return [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
  if (mime === "image/gif") return ascii.startsWith("GIF87a") || ascii.startsWith("GIF89a");
  if (mime === "image/webp") return ascii.startsWith("RIFF") && ascii.slice(8,12)==="WEBP";
  if (mime === "application/pdf") return ascii.startsWith("%PDF-");
  if (mime === "audio/webm") return bytes[0]===0x1a && bytes[1]===0x45 && bytes[2]===0xdf && bytes[3]===0xa3;
  if (mime === "audio/ogg") return ascii.startsWith("OggS");
  if (mime === "audio/mp4") return ascii.slice(4,8)==="ftyp";
  if (mime === "audio/mpeg") return ascii.startsWith("ID3") || (bytes[0]===255 && (bytes[1]&0xe0)===0xe0);
  if (mime === "audio/wav") return ascii.startsWith("RIFF") && ascii.slice(8,12)==="WAVE";
  if (mime === "text/plain") return !bytes.includes(0);
  if (mime.startsWith("application/vnd.openxmlformats-officedocument.") || mime === "application/msword" || mime === "application/vnd.ms-excel" || mime === "application/vnd.ms-powerpoint") {
    return bytes[0]===0x50 && bytes[1]===0x4b || bytes[0]===0xd0 && bytes[1]===0xcf;
  }
  return false;
}

export async function GET(_request: Request, context: Context) {
  try {
    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    const { conversationId } = await context.params;
    const conversation = await getAuthorizedConversation(conversationId, userId);
    if (!conversation) return NextResponse.json({ error: "Kein Zugriff auf diesen Chat." }, { status: 403 });

    const { data, error } = await supabaseAdmin.from("private_messages")
      .select("id, conversation_id, sender_id, body, created_at, attachment_path, attachment_name, attachment_type, attachment_size, reply_to_message_id")
      .eq("conversation_id", conversation.id).order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    const rows = (data ?? []).reverse();
    const parentIds = [...new Set(rows.map(m=>m.reply_to_message_id).filter((id): id is string=>Boolean(id)))];
    const ids = rows.map(m=>m.id);
    const [parents, reactions] = await Promise.all([
      parentIds.length ? supabaseAdmin.from("private_messages").select("id, body, sender_id").in("id", parentIds) : Promise.resolve({data:[],error:null}),
      ids.length ? supabaseAdmin.from("private_message_reactions").select("message_id, emoji, user_id").in("message_id", ids) : Promise.resolve({data:[],error:null}),
    ]);
    if (parents.error) throw parents.error;
    if (reactions.error) throw reactions.error;
    const parentMap = new Map((parents.data ?? []).map(p=>[p.id,p]));
    const reactionMap = new Map<string,{emoji:string;user_id:string}[]>();
    for (const reaction of reactions.data ?? []) reactionMap.set(reaction.message_id,[...(reactionMap.get(reaction.message_id)??[]),reaction]);
    const enriched = await Promise.all(rows.map(async m => {
      const grouped = (reactionMap.get(m.id)??[]).reduce<{emoji:string;count:number;reacted_by_me:boolean}[]>((acc,r)=>{
        const item=acc.find(x=>x.emoji===r.emoji);
        if(item){item.count++;item.reacted_by_me ||= r.user_id===userId;}
        else acc.push({emoji:r.emoji,count:1,reacted_by_me:r.user_id===userId});
        return acc;
      },[]);
      return signAttachment({...m, reply_to:m.reply_to_message_id ? parentMap.get(m.reply_to_message_id)??null : null, reactions:grouped});
    }));
    return NextResponse.json({messages:enriched},{headers:{"Cache-Control":"no-store, max-age=0"}});
  } catch (error) {
    console.error("Private messages GET:",error);
    return NextResponse.json({error:"Nachrichten konnten nicht geladen werden."},{status:500});
  }
}

export async function POST(request: Request, context: Context) {
  let uploadedPath: string | null = null;
  try {
    if (!isSameOriginRequest(request)) return NextResponse.json({error:"Ungültige Anfragequelle."},{status:403});
    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({error:"Nicht angemeldet."},{status:401});
    const {conversationId}=await context.params;
    const conversation=await getAuthorizedConversation(conversationId,userId);
    if (!conversation) return NextResponse.json({error:"Kein Zugriff auf diesen Chat."},{status:403});

    let message="", replyToMessageId: string | null=null, file: File | null=null;
    if ((request.headers.get("content-type")??"").includes("multipart/form-data")) {
      const form=await request.formData();
      message=String(form.get("message")??"").trim();
      replyToMessageId=String(form.get("replyToMessageId")??"")||null;
      const candidate=form.get("file");
      if(candidate instanceof File && candidate.size>0) file=candidate;
    } else {
      const body=await request.json();
      message=String(body.message??"").trim();
      replyToMessageId=String(body.replyToMessageId??"")||null;
    }
    if (message.length>2000) return NextResponse.json({error:"Nachrichten dürfen maximal 2000 Zeichen lang sein."},{status:400});
    if (!message && !file) return NextResponse.json({error:"Bitte gib eine Nachricht ein oder wähle eine Datei aus."},{status:400});
    if (replyToMessageId) {
      if (!UUID.test(replyToMessageId)) return NextResponse.json({error:"Ungültige Antwortreferenz."},{status:400});
      const {data:parent,error:parentError}=await supabaseAdmin.from("private_messages").select("id")
        .eq("id",replyToMessageId).eq("conversation_id",conversation.id).maybeSingle();
      if(parentError) throw parentError;
      if(!parent) return NextResponse.json({error:"Die beantwortete Nachricht gehört nicht zu diesem Chat."},{status:400});
    }

    const attachment={attachment_path:null as string|null,attachment_name:null as string|null,attachment_type:null as string|null,attachment_size:null as number|null};
    if(file) {
      const mime=file.type.split(";")[0].trim().toLowerCase();
      if(!ALLOWED_TYPES.has(mime)) return NextResponse.json({error:"Dieser Dateityp wird nicht unterstützt."},{status:400});
      if(file.size>MAX_FILE_SIZE) return NextResponse.json({error:"Dateien dürfen maximal 20 MB groß sein."},{status:400});
      if(!signatureMatches(new Uint8Array(await file.slice(0,16).arrayBuffer()),mime)) return NextResponse.json({error:"Der Dateityp konnte nicht verifiziert werden."},{status:400});
      const safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,"_").slice(-100)||"datei";
      const path=`private/${conversation.id}/${userId}/${crypto.randomUUID()}-${safeName}`;
      const {error:uploadError}=await supabaseAdmin.storage.from(BUCKET).upload(path,new Uint8Array(await file.arrayBuffer()),{contentType:mime,upsert:false});
      if(uploadError) throw uploadError;
      uploadedPath=path;
      attachment.attachment_path=path; attachment.attachment_name=safeName; attachment.attachment_type=mime; attachment.attachment_size=file.size;
    }
    const {data,error}=await supabaseAdmin.from("private_messages").insert({
      conversation_id:conversation.id,sender_id:userId,body:message,reply_to_message_id:replyToMessageId,...attachment,
    }).select("id, conversation_id, sender_id, body, created_at, attachment_path, attachment_name, attachment_type, attachment_size, reply_to_message_id").single();
    if(error) throw error;
    uploadedPath=null;
    return NextResponse.json({message:await signAttachment({...data,reply_to:null,reactions:[]})},{status:201});
  } catch(error) {
    console.error("Private messages POST:",error);
    if(uploadedPath) {
      const {error:removeError}=await supabaseAdmin.storage.from(BUCKET).remove([uploadedPath]);
      if(removeError) console.error("Private upload cleanup:",removeError);
    }
    return NextResponse.json({error:"Nachricht oder Datei konnte nicht gesendet werden."},{status:500});
  }
}
