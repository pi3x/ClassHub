import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { createSession } from "@/lib/session";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const username = String(body.username ?? "").trim();
    const password = String(body.password ?? "");
    const {data:user,error} = await supabaseAdmin.from("profiles").select("id, password_hash, status").ilike("username",username).maybeSingle();
    if (error || !user || !(await bcrypt.compare(password,user.password_hash))) return NextResponse.json({error:"Benutzername oder Passwort ist falsch."},{status:401});
    if (user.status !== "approved") return NextResponse.json({error:user.status==="pending"?"Dein Konto wartet noch auf die Admin-Freigabe.":"Dieses Konto ist nicht freigeschaltet."},{status:403});
    await createSession(user.id);
    return NextResponse.json({message:"Angemeldet."});
  } catch (e) {
    console.error("login failed",e);
    return NextResponse.json({error:"Anmeldung gerade nicht möglich. Prüfe die Supabase-Einrichtung."},{status:500});
  }
}
