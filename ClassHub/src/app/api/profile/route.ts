import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_AVATAR_SIZE = 2 * 1024 * 1024;

const allowedTypes: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function POST(request: Request) {
  try {
    const userId = await getSessionUserId();

    if (!userId) {
      return NextResponse.json(
        { error: "Du bist nicht angemeldet." },
        { status: 401 }
      );
    }

    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("status")
      .eq("id", userId)
      .single();

    if (profileError || !profile || profile.status !== "approved") {
      return NextResponse.json(
        { error: "Dein Konto ist nicht freigeschaltet." },
        { status: 403 }
      );
    }

    const formData = await request.formData();
    const description = String(formData.get("description") ?? "").trim();
    const avatar = formData.get("avatar");

    if (description.length > 300) {
      return NextResponse.json(
        { error: "Die Beschreibung darf maximal 300 Zeichen lang sein." },
        { status: 400 }
      );
    }

    const updates: {
      description: string;
      avatar_url?: string;
    } = {
      description,
    };

    if (avatar instanceof File && avatar.size > 0) {
      const extension = allowedTypes[avatar.type];

      if (!extension) {
        return NextResponse.json(
          { error: "Erlaubt sind JPG-, PNG- und WEBP-Bilder." },
          { status: 400 }
        );
      }

      if (avatar.size > MAX_AVATAR_SIZE) {
        return NextResponse.json(
          { error: "Das Profilbild darf maximal 2 MB groß sein." },
          { status: 400 }
        );
      }

      const filePath = `${userId}/${crypto.randomUUID()}.${extension}`;

      const { error: uploadError } = await supabaseAdmin.storage
        .from("profile-avatars")
        .upload(filePath, avatar, {
          contentType: avatar.type,
          upsert: false,
        });

      if (uploadError) {
        console.error("Profilbild-Upload fehlgeschlagen:", uploadError);
        return NextResponse.json(
          { error: "Das Profilbild konnte nicht hochgeladen werden." },
          { status: 500 }
        );
      }

      const { data: publicUrlData } = supabaseAdmin.storage
        .from("profile-avatars")
        .getPublicUrl(filePath);

      updates.avatar_url = publicUrlData.publicUrl;
    }

    const { data: updatedProfile, error: updateError } =
      await supabaseAdmin
        .from("profiles")
        .update(updates)
        .eq("id", userId)
        .select("description, avatar_url")
        .single();

    if (updateError || !updatedProfile) {
      console.error("Profil konnte nicht gespeichert werden:", updateError);
      return NextResponse.json(
        { error: "Dein Profil konnte nicht gespeichert werden." },
        { status: 500 }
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
      { status: 500 }
    );
  }
}