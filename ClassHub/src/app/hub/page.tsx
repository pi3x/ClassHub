import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getApprovedSessionUserId } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";
import ChatWorkspace from "@/components/ChatWorkspace";

export const dynamic = "force-dynamic";

export default async function Hub() {
  const id = await getApprovedSessionUserId();
  if (!id) redirect("/");

  const { data: user } = await supabaseAdmin
    .from("profiles")
    .select("username, status, description, avatar_url, global_role")
    .eq("id", id)
    .single();

  if (!user) redirect("/");

  const { data: memberships, error: membershipError } = await supabaseAdmin
    .from("group_members")
    .select("group_id, user_id, role, profiles(username)")
    .eq("user_id", id);

  if (membershipError) {
    throw new Error("Gruppenmitgliedschaften konnten nicht geladen werden.");
  }

  const groupIds = (memberships ?? []).map((m) => m.group_id);

  const { data: groups, error: groupsError } = groupIds.length
    ? await supabaseAdmin
        .from("groups")
        .select("id, name, join_code, created_at")
        .in("id", groupIds)
        .order("created_at", { ascending: false })
    : { data: [], error: null };

  if (groupsError) {
    throw new Error("Gruppen konnten nicht geladen werden.");
  }

  const groupData = (groups ?? []).map((group) => ({
    ...group,
    role: memberships?.find((m) => m.group_id === group.id)?.role ?? "member",
  }));

  const { data: allMembers, error: membersError } = groupIds.length
    ? await supabaseAdmin
        .from("group_members")
        .select(
          "group_id, user_id, role, profiles(username, last_seen_at, description, avatar_url, private_code)",
        )
        .in("group_id", groupIds)
    : { data: [], error: null };

  if (membersError) {
    throw new Error("Gruppenmitglieder konnten nicht geladen werden.");
  }

  async function createGroup(formData: FormData) {
    "use server";

    const userId = await getApprovedSessionUserId();
    if (!userId) redirect("/");

    const name = String(formData.get("name") ?? "").trim();

    const { error } = await supabaseAdmin.rpc("classhub_create_group", {
      p_user_id: userId,
      p_name: name,
    });

    if (error) {
      redirect("/hub?error=Die%20Gruppe%20konnte%20nicht%20erstellt%20werden.");
    }

    revalidatePath("/hub");
    redirect("/hub");
  }

  async function joinGroup(formData: FormData) {
    "use server";

    const userId = await getApprovedSessionUserId();
    if (!userId) redirect("/");

    const code = String(formData.get("code") ?? "").trim();

    if (!/^\d{6}$/.test(code)) {
      redirect("/hub?error=Bitte%20einen%20sechsstelligen%20Code%20eingeben.");
    }

    const { data, error } = await supabaseAdmin.rpc("classhub_join_group", {
      p_user_id: userId,
      p_code: code,
    });

    if (error || data?.error) {
      const message = data?.rate_limited
        ? "Zu viele falsche Beitrittscodes. Bitte warte 15 Minuten."
        : "Der Beitritt zur Gruppe ist fehlgeschlagen.";

      redirect(`/hub?error=${encodeURIComponent(message)}`);
    }

    revalidatePath("/hub");
    redirect("/hub");
  }

  return (
    <ChatWorkspace
      currentUserId={id}
      username={user.username}
      isGlobalAdmin={["admin", "owner"].includes(user.global_role ?? "")}
      initialDescription={user.description ?? ""}
      initialAvatarUrl={user.avatar_url ?? null}
      groups={groupData}
      members={allMembers ?? []}
      createGroup={createGroup}
      joinGroup={joinGroup}
    />
  );
}
