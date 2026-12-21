import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  groupIcons,
  groupPatterns,
  groupPalettes,
  type GroupAppearance,
} from "@/lib/group-appearance";
import {
  encodeWorkspaceEvent,
  parseWorkspaceEvent,
  WORKSPACE_PREFIX,
} from "@/lib/workspace-events";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function appearanceForRoom(roomId: string): Promise<GroupAppearance | null> {
  const { data, error } = await supabaseAdmin
    .from("messages")
    .select("body")
    .eq("room_id", roomId)
    .like("body", WORKSPACE_PREFIX + '{"kind":"appearance"%')
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  const event = data ? parseWorkspaceEvent(data.body) : null;
  return event?.kind === "appearance" ? event.appearance : null;
}

export async function GET() {
  try {
    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    const membership = await supabaseAdmin
      .from("group_members")
      .select("group_id")
      .eq("user_id", userId);
    if (membership.error) throw membership.error;
    const ids = (membership.data ?? []).map((m) => m.group_id);
    if (!ids.length) return NextResponse.json({ appearances: {} });
    const rooms = await supabaseAdmin
      .from("rooms")
      .select("id, group_id")
      .in("group_id", ids)
      .eq("name", "Gruppenchat");
    if (rooms.error) throw rooms.error;
    const appearances: Record<string, GroupAppearance> = {};
    const rows = rooms.data ?? [];
    for (let i = 0; i < rows.length; i += 8) {
      await Promise.all(
        rows.slice(i, i + 8).map(async (room) => {
          const appearance = await appearanceForRoom(room.id);
          if (appearance) appearances[room.group_id] = appearance;
        }),
      );
    }
    return NextResponse.json({ appearances });
  } catch {
    return NextResponse.json(
      { error: "Gruppendesigns konnten nicht geladen werden." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    if (!isSameOriginRequest(request))
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    const userId = await getApprovedSessionUserId();
    if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
    const form = await request.formData();
    const groupId = String(form.get("groupId") ?? "");
    const membership = await supabaseAdmin
      .from("group_members")
      .select("role")
      .eq("group_id", groupId)
      .eq("user_id", userId)
      .maybeSingle();
    if (membership.error) throw membership.error;
    if (!membership.data || !["owner", "admin"].includes(membership.data.role)) {
      return NextResponse.json(
        { error: "Nur Admins und Owner können das Gruppendesign ändern." },
        { status: 403 },
      );
    }
    const color = Number(form.get("color"));
    const icon = String(form.get("icon"));
    const pattern = String(form.get("pattern"));
    if (
      !Number.isInteger(color) ||
      color < 0 ||
      color >= groupPalettes.length ||
      !groupIcons.some((v) => v === icon) ||
      !groupPatterns.some((v) => v === pattern)
    ) {
      return NextResponse.json(
        { error: "Bitte wähle ein gültiges Gruppendesign." },
        { status: 400 },
      );
    }
    const room = await supabaseAdmin
      .from("rooms")
      .select("id")
      .eq("group_id", groupId)
      .eq("name", "Gruppenchat")
      .maybeSingle();
    if (room.error) throw room.error;
    if (!room.data)
      return NextResponse.json({ error: "Gruppenchat nicht gefunden." }, { status: 404 });
    const previous = await appearanceForRoom(room.data.id);
    const appearance: GroupAppearance = {
      color,
      icon: icon as GroupAppearance["icon"],
      pattern: pattern as GroupAppearance["pattern"],
      imageUrl: form.get("removeImage") === "1" ? null : (previous?.imageUrl ?? null),
    };
    const image = form.get("image");
    if (image instanceof File && image.size) {
      const extensions: Record<string, string> = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
      };
      const extension = extensions[image.type];
      if (!extension || image.size > 2 * 1024 * 1024) {
        return NextResponse.json(
          { error: "Bitte wähle ein JPG-, PNG- oder WEBP-Bild bis 2 MB." },
          { status: 400 },
        );
      }
      const path = `group-images/${groupId}/${crypto.randomUUID()}.${extension}`;
      const upload = await supabaseAdmin.storage
        .from("profile-avatars")
        .upload(path, image, { contentType: image.type, upsert: false });
      if (upload.error) throw upload.error;
      appearance.imageUrl = supabaseAdmin.storage
        .from("profile-avatars")
        .getPublicUrl(path).data.publicUrl;
    }
    const saved = await supabaseAdmin.from("messages").insert({
      room_id: room.data.id,
      user_id: userId,
      body: encodeWorkspaceEvent({ kind: "appearance", appearance }),
    });
    if (saved.error) throw saved.error;
    return NextResponse.json({ appearance });
  } catch {
    return NextResponse.json(
      { error: "Das Gruppendesign konnte nicht gespeichert werden." },
      { status: 500 },
    );
  }
}
