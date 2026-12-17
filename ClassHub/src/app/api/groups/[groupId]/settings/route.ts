
import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

type Context = {
  params: Promise<{
    groupId: string;
  }>;
};

export async function PATCH(request: Request, context: Context) {
  try {
    const userId = await getSessionUserId();

    if (!userId) {
      return NextResponse.json(
        { error: "Nicht angemeldet." },
        { status: 401 }
      );
    }

    const { groupId } = await context.params;

    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("status")
      .eq("id", userId)
      .maybeSingle();

    if (profile?.status !== "approved") {
      return NextResponse.json(
        { error: "Dein Konto ist nicht freigeschaltet." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const name =
      typeof body.name === "string" ? body.name.trim() : "";

    if (!name || name.length < 2 || name.length > 40) {
      return NextResponse.json(
        { error: "Der Gruppenname muss zwischen 2 und 40 Zeichen lang sein." },
        { status: 400 }
      );
    }

    const { data: membership, error: membershipError } =
      await supabaseAdmin
        .from("group_members")
        .select("role")
        .eq("group_id", groupId)
        .eq("user_id", userId)
        .maybeSingle();

    if (membershipError) {
      console.error("Membership check:", membershipError);
      return NextResponse.json(
        { error: "Berechtigungen konnten nicht geprüft werden." },
        { status: 500 }
      );
    }

    if (
      !membership ||
      !["owner", "admin"].includes(membership.role)
    ) {
      return NextResponse.json(
        { error: "Du hast keine Berechtigung dafür." },
        { status: 403 }
      );
    }

    const { data: group, error } = await supabaseAdmin
      .from("groups")
      .update({ name })
      .eq("id", groupId)
      .select("id, name")
      .single();

    if (error || !group) {
      console.error("Group update:", error);
      return NextResponse.json(
        { error: "Die Gruppe konnte nicht umbenannt werden." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      group,
    });
  } catch (error) {
    console.error("Group settings error:", error);

    return NextResponse.json(
      { error: "Ein unerwarteter Fehler ist aufgetreten." },
      { status: 500 }
    );
  }
}
