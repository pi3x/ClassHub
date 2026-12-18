import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ conversationId: string; messageId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED = new Set(["👍","❤️","😂","😮","😢","🔥"]);

async function authorize(conversationId:string,messageId:string,userId:string) {
  if(!UUID.test(conversationId)||!UUID.test(messageId)) return false;
  const {data:conversation,error}=await supabaseAdmin.from("private_conversations").select("id")
    .eq("id",conversationId).or(`user_one_id.eq.${userId},user_two_id.eq.${userId}`).maybeSingle();
  if(error||!conversation) return false;
  const {data:message,error:messageError}=await supabaseAdmin.from("private_messages").select("id")
    .eq("id",messageId).eq("conversation_id",conversationId).maybeSingle();
  return !messageError && Boolean(message);
}

export async function POST(request:Request,context:Context) {
  try {
    if(!isSameOriginRequest(request)) return NextResponse.json({error:"Ungültige Anfragequelle."},{status:403});
    const userId=await getApprovedSessionUserId();
    if(!userId) return NextResponse.json({error:"Nicht angemeldet."},{status:401});
    const {conversationId,messageId}=await context.params;
    if(!(await authorize(conversationId,messageId,userId))) return NextResponse.json({error:"Kein Zugriff auf diese Nachricht."},{status:403});
    const body=await request.json(); const emoji=String(body.emoji??"");
    if(!ALLOWED.has(emoji)) return NextResponse.json({error:"Diese Reaktion ist nicht erlaubt."},{status:400});
    const {error}=await supabaseAdmin.from("private_message_reactions")
      .upsert({message_id:messageId,user_id:userId,emoji},{onConflict:"message_id,user_id,emoji"});
    if(error) throw error;
    return NextResponse.json({success:true});
  } catch(error) {
    console.error("Private reaction POST:",error);
    return NextResponse.json({error:"Reaktion konnte nicht gespeichert werden."},{status:500});
  }
}

export async function DELETE(request:Request,context:Context) {
  try {
    if(!isSameOriginRequest(request)) return NextResponse.json({error:"Ungültige Anfragequelle."},{status:403});
    const userId=await getApprovedSessionUserId();
    if(!userId) return NextResponse.json({error:"Nicht angemeldet."},{status:401});
    const {conversationId,messageId}=await context.params;
    if(!(await authorize(conversationId,messageId,userId))) return NextResponse.json({error:"Kein Zugriff auf diese Nachricht."},{status:403});
    const emoji=new URL(request.url).searchParams.get("emoji")??"";
    if(!ALLOWED.has(emoji)) return NextResponse.json({error:"Diese Reaktion ist nicht erlaubt."},{status:400});
    const {error}=await supabaseAdmin.from("private_message_reactions").delete()
      .eq("message_id",messageId).eq("user_id",userId).eq("emoji",emoji);
    if(error) throw error;
    return NextResponse.json({success:true});
  } catch(error) {
    console.error("Private reaction DELETE:",error);
    return NextResponse.json({error:"Reaktion konnte nicht entfernt werden."},{status:500});
  }
}
