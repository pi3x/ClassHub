import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { supabaseAdmin } from "@/lib/supabase-admin";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const username = String(body.username ?? "").trim();
    const password = String(body.password ?? "");
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) return NextResponse.json({error:"Der Benutzername muss 3–24 Zeichen lang sein und darf nur Buchstaben, Zahlen und _ enthalten."},{status:400});
    if (password.length < 8 || password.length > 72) return NextResponse.json({error:"Das Passwort muss 8–72 Zeichen lang sein."},{status:400});
    const {data: existing} = await supabaseAdmin.from("profiles").select("id").ilike("username",username).maybeSingle();
    if (existing) return NextResponse.json({error:"Dieser Benutzername ist bereits vergeben."},{status:409});
    const password_hash = await bcrypt.hash(password, 10);
    const {error} = await supabaseAdmin.from("profiles").insert({username,password_hash,status:"pending"});
    if (error) throw error;
    return NextResponse.json({message:"Registrierung erfolgreich. Dein Konto wartet jetzt auf die Freigabe durch einen Admin."},{status:201});
  } catch (e) {
    console.error("register failed",e);
    return NextResponse.json({error:"Registrierung gerade nicht möglich. Prüfe die Supabase-Einrichtung."},{status:500});
  }
}
