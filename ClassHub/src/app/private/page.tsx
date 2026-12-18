import { redirect } from "next/navigation";
import { getApprovedSessionUserId } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";
import PrivateMessagesWorkspace from "@/components/PrivateMessagesWorkspace";

export const dynamic = "force-dynamic";

export default async function PrivateMessagesPage() {
  const userId = await getApprovedSessionUserId();
  if (!userId) redirect("/");

  const { data: profile, error } = await supabaseAdmin
    .from("profiles")
    .select("username")
    .eq("id", userId)
    .single();

  if (error || !profile) redirect("/");

  return <PrivateMessagesWorkspace currentUserId={userId} username={profile.username} />;
}
