import { redirect } from "next/navigation";
import { getSessionUserId } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";
import LogoutButton from "@/components/LogoutButton";

export default async function Hub() {
  const id = await getSessionUserId();
  if (!id) redirect("/");
  const {data:user} = await supabaseAdmin.from("profiles").select("username").eq("id",id).single();
  return <main style={{maxWidth:1000,margin:"0 auto",padding:"36px 22px"}}>
    <header style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:16,borderBottom:"1px solid #252d3b",paddingBottom:20}}>
      <div className="brand"><span className="brand-mark">C</span> ClassHub</div><LogoutButton/>
    </header>
    <section style={{padding:"56px 0 28px"}}><div className="eyebrow">DEIN WORKSPACE</div><h1 style={{fontSize:42,letterSpacing:-2,margin:"10px 0"}}>Hey {user?.username ?? "!"} 👋</h1><p style={{color:"#929bad"}}>Willkommen bei ClassHub. Hier entsteht euer gemeinsamer Treffpunkt.</p></section>
    <section style={{background:"#121620",border:"1px solid #252d3b",borderRadius:18,padding:26}}>
      <h2 style={{marginTop:0}}>Deine Gruppen</h2><p style={{color:"#929bad",lineHeight:1.6}}>Die Gruppenverwaltung mit sechsstelligen Beitrittscodes kommt als nächster Schritt. Zuerst muss die Datenbank eingerichtet werden.</p>
      <span style={{display:"inline-block",padding:"8px 12px",borderRadius:9,background:"#202a40",color:"#aab4ff",fontSize:12}}>ClassHub – Grundgerüst</span>
    </section>
  </main>;
}
