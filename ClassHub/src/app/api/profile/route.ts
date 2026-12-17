import { NextResponse } from "next/server";
import { getApprovedSessionUserId, isSameOriginRequest } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_AVATAR_SIZE = 2 * 1024 * 1024;

const allowedTypes: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

async function hasMatchingImageSignature(file: File, mimeType: string): Promise<boolean> {
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (mimeType === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every(
      (byte, index) => bytes[index] === byte,
    );
  }
  if (mimeType === "image/webp") {
    const text = new TextDecoder("ascii").decode(bytes);
    return text.startsWith("RIFF") && text.slice(8, 12) === "WEBP";
  }
  return false;
}

export async function POST(request: Request) {
  try {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json({ error: "Ungültige Anfragequelle." }, { status: 403 });
    }

    const userId = await getApprovedSessionUserId();

    if (!userId) {
      return NextResponse.json(
        { error: "Nicht angemeldet oder nicht freigeschaltet." },
        { status: 401 },
      );
    }

    const formData = await request.formData();
    const description = String(formData.get("description") ?? "").trim();
    const avatar = formData.get("avatar");

    if (description.length > 300) {
      return NextResponse.json(
        { error: "Die Beschreibung darf maximal 300 Zeichen lang sein." },
        { status: 400 },
      );
    }

    const updates: {
      description: string;
      avatar_url?: string;
    } = {
      description,
    };

    if (avatar instanceof File && avatar.size > 0) {
      const avatarType = avatar.type.split(";")[0].trim().toLowerCase();
      const extension = allowedTypes[avatarType];

      if (!extension) {
        return NextResponse.json(
          { error: "Erlaubt sind JPG-, PNG- und WEBP-Bilder." },
          { status: 400 },
        );
      }

      if (avatar.size > MAX_AVATAR_SIZE) {
        return NextResponse.json(
          { error: "Das Profilbild darf maximal 2 MB groß sein." },
          { status: 400 },
        );
      }

      if (!(await hasMatchingImageSignature(avatar, avatarType))) {
        return NextResponse.json(
          { error: "Die Datei enthält kein gültiges Profilbild." },
          { status: 400 },
        );
      }

      const filePath = `${userId}/${crypto.randomUUID()}.${extension}`;

      const { error: uploadError } = await supabaseAdmin.storage
        .from("profile-avatars")
        .upload(filePath, avatar, {
          contentType: avatarType,
          upsert: false,
        });

      if (uploadError) {
        console.error("Profilbild-Upload fehlgeschlagen:", uploadError);
        return NextResponse.json(
          { error: "Das Profilbild konnte nicht hochgeladen werden." },
          { status: 500 },
        );
      }

      const { data: publicUrlData } = supabaseAdmin.storage
        .from("profile-avatars")
        .getPublicUrl(filePath);

      updates.avatar_url = publicUrlData.publicUrl;
    }

    const { data: updatedProfile, error: updateError } = await supabaseAdmin
      .from("profiles")
      .update(updates)
      .eq("id", userId)
      .select("description, avatar_url")
      .single();

    if (updateError || !updatedProfile) {
      console.error("Profil konnte nicht gespeichert werden:", updateError);
      return NextResponse.json(
        { error: "Dein Profil konnte nicht gespeichert werden." },
        { status: 500 },
      );
    }

    return NextResponse.json({
      success: true,
      description: updatedProfile.description ?? "",
      avatar_url: updatedProfile.avatar_url ?? null,
    });
  } catch (error) {
    console.error("Profil-API-Fehler:", error);

    return NextResponse.json(
      { error: "Es ist ein unerwarteter Fehler aufgetreten." },
      { status: 500 },
    );
  }
}
