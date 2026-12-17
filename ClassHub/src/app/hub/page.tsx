
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getSessionUserId } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";
import ChatWorkspace from "@/components/ChatWorkspace";

export const dynamic = "force-dynamic";

export default async function Hub() {
  const id = await getSessionUserId();
  if (!id) redirect("/");

  const [{ data: memberships, error: membershipError }, { data: user }] =
    await Promise.all([
      supabaseAdmin
        .from("group_members")
        .select("group_id, user_id, role, profiles(username)")
        .eq("user_id", id),
      supabaseAdmin
        .from("profiles")
        .select("username, status, description, avatar_url")
        .eq("id", id)
        .single(),
    ]);

  if (!user || user.status !== "approved") redirect("/");

  if (membershipError) {
    throw new Error("Gruppenmitgliedschaften konnten nicht geladen werden.");
  }

  const groupIds = (memberships ?? []).map((m) => m.group_id);

  const [{ data: groups, error: groupsError }, { data: allMembers, error: membersError }] =
    await Promise.all([
      groupIds.length
        ? supabaseAdmin
            .from("groups")
            .select("id, name, join_code, created_at")
            .in("id", groupIds)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      groupIds.length
        ? supabaseAdmin
            .from("group_members")
            .select(
              "group_id, user_id, role, profiles(username, last_seen_at, description, avatar_url)"
            )
            .in("group_id", groupIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

  if (groupsError) {
    throw new Error("Gruppen konnten nicht geladen werden.");
  }

  const groupData = (groups ?? []).map((group) => ({
    ...group,
    role:
      memberships?.find((m) => m.group_id === group.id)?.role ??
      "member",
  }));

  if (membersError) {
    throw new Error("Gruppenmitglieder konnten nicht geladen werden.");
  }

  async function createGroup(formData: FormData) {
    "use server";

    const userId = await getSessionUserId();
    if (!userId) redirect("/");

    const name = String(formData.get("name") ?? "").trim();

    const { error } = await supabaseAdmin.rpc(
      "classhub_create_group",
      {
        p_user_id: userId,
        p_name: name,
      }
    );

    if (error) {
      redirect(`/hub?error=${encodeURIComponent(error.message)}`);
    }

    revalidatePath("/hub");
    redirect("/hub");
  }

  async function joinGroup(formData: FormData) {
    "use server";

    const userId = await getSessionUserId();
    if (!userId) redirect("/");

    const code = String(formData.get("code") ?? "").trim();

    if (!/^\d{6}$/.test(code)) {
      redirect(
        "/hub?error=Bitte%20einen%20sechsstelligen%20Code%20eingeben."
      );
    }

    const { error } = await supabaseAdmin.rpc(
      "classhub_join_group",
      {
        p_user_id: userId,
        p_code: code,
      }
    );

    if (error) {
      redirect(`/hub?error=${encodeURIComponent(error.message)}`);
    }

    revalidatePath("/hub");
    redirect("/hub");
  }

  return (
    <ChatWorkspace
      currentUserId={id}
      username={user.username}
      initialDescription={user.description ?? ""}
      initialAvatarUrl={user.avatar_url ?? null}
      groups={groupData}
      members={allMembers ?? []}
      createGroup={createGroup}
      joinGroup={joinGroup}
    />
  );
}
