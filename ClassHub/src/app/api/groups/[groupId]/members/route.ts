
import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

type Context = {
  params: Promise<{
    groupId: string;
  }>;
};

async function getActor(groupId: string, userId: string) {
  const { data, error } = await supabaseAdmin
    .from("group_members")
    .select("role")
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    console.error("Actor membership check:", error);
    return { role: null, error: true };
  }

  return { role: data?.role ?? null, error: false };
}

/* =========================================
   ROLLE ÄNDERN – NUR OWNER
========================================= */

export async function PATCH(request: Request, context: Context) {
  try {
    const userId = await getSessionUserId();

    if (!userId) {
      return NextResponse.json(
        { error: "Du bist nicht angemeldet." },
        { status: 401 }
      );
    }

    const { groupId } = await context.params;
    const actor = await getActor(groupId, userId);

    if (actor.error) {
      return NextResponse.json(
        { error: "Berechtigungen konnten nicht geprüft werden." },
        { status: 500 }
      );
    }

    if (actor.role !== "owner") {
      return NextResponse.json(
        { error: "Nur der Owner darf Rollen ändern." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    const targetUserId =
      typeof body?.userId === "string" ? body.userId : "";
    const newRole =
      typeof body?.role === "string" ? body.role : "";

    if (!targetUserId || !["admin", "member"].includes(newRole)) {
      return NextResponse.json(
        { error: "Ungültige Angaben." },
        { status: 400 }
      );
    }

    if (targetUserId === userId) {
      return NextResponse.json(
        { error: "Deine eigene Owner-Rolle kann hier nicht geändert werden." },
        { status: 400 }
      );
    }

    const { data: target, error: targetError } = await supabaseAdmin
      .from("group_members")
      .select("role")
      .eq("group_id", groupId)
      .eq("user_id", targetUserId)
      .maybeSingle();

    if (targetError) {
      console.error("Target membership check:", targetError);
      return NextResponse.json(
        { error: "Mitglied konnte nicht geprüft werden." },
        { status: 500 }
      );
    }

    if (!target) {
      return NextResponse.json(
        { error: "Dieses Mitglied gehört nicht zu dieser Gruppe." },
        { status: 404 }
      );
    }

    if (target.role === "owner") {
      return NextResponse.json(
        { error: "Die Owner-Rolle kann hier nicht geändert werden." },
        { status: 403 }
      );
    }

    const { error: updateError } = await supabaseAdmin
      .from("group_members")
      .update({ role: newRole })
      .eq("group_id", groupId)
      .eq("user_id", targetUserId);

    if (updateError) {
      console.error("Role update:", updateError);
      return NextResponse.json(
        { error: "Die Rolle konnte nicht geändert werden." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Die Rolle wurde geändert.",
    });
  } catch (error) {
    console.error("Change member role:", error);

    return NextResponse.json(
      { error: "Ein unerwarteter Fehler ist aufgetreten." },
      { status: 500 }
    );
  }
}

/* =========================================
   MITGLIED ENTFERNEN – OWNER UND ADMIN
========================================= */

export async function DELETE(request: Request, context: Context) {
  try {
    const userId = await getSessionUserId();

    if (!userId) {
      return NextResponse.json(
        { error: "Du bist nicht angemeldet." },
        { status: 401 }
      );
    }

    const { groupId } = await context.params;
    const actor = await getActor(groupId, userId);

    if (actor.error) {
      return NextResponse.json(
        { error: "Berechtigungen konnten nicht geprüft werden." },
        { status: 500 }
      );
    }

    if (!["owner", "admin"].includes(actor.role ?? "")) {
      return NextResponse.json(
        { error: "Du darfst keine Mitglieder entfernen." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    const targetUserId =
      typeof body?.userId === "string" ? body.userId : "";

    if (!targetUserId) {
      return NextResponse.json(
        { error: "Mitglied wurde nicht angegeben." },
        { status: 400 }
      );
    }

    if (targetUserId === userId) {
      return NextResponse.json(
        { error: "Du kannst dich hier nicht selbst entfernen." },
        { status: 400 }
      );
    }

    const { data: target, error: targetError } = await supabaseAdmin
      .from("group_members")
      .select("role")
      .eq("group_id", groupId)
      .eq("user_id", targetUserId)
      .maybeSingle();

    if (targetError) {
      console.error("Target membership check:", targetError);
      return NextResponse.json(
        { error: "Mitglied konnte nicht geprüft werden." },
        { status: 500 }
      );
    }

    if (!target) {
      return NextResponse.json(
        { error: "Dieses Mitglied gehört nicht zu dieser Gruppe." },
        { status: 404 }
      );
    }

    if (target.role === "owner") {
      return NextResponse.json(
        { error: "Der Owner kann nicht entfernt werden." },
        { status: 403 }
      );
    }

    const { error: deleteError } = await supabaseAdmin
      .from("group_members")
      .delete()
      .eq("group_id", groupId)
      .eq("user_id", targetUserId);

    if (deleteError) {
      console.error("Remove group member:", deleteError);
      return NextResponse.json(
        { error: "Mitglied konnte nicht entfernt werden." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Mitglied wurde entfernt.",
    });
  } catch (error) {
    console.error("Remove group member:", error);

    return NextResponse.json(
      { error: "Ein unerwarteter Fehler ist aufgetreten." },
      { status: 500 }
    );
  }
}
