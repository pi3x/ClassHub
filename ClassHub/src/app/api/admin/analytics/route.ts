import { NextRequest, NextResponse } from "next/server";
import { getGlobalAdminSessionUserId } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const ALLOWED_PERIODS = [7, 30, 90, 365] as const;

export async function GET(request: NextRequest) {
  try {
    const adminId = await getGlobalAdminSessionUserId();

    if (!adminId) {
      return NextResponse.json(
        { error: "Zugriff verweigert. Administratorrechte erforderlich." },
        {
          status: 403,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    const requestedDays = Number(
      request.nextUrl.searchParams.get("days") ?? "30",
    );

    const days = ALLOWED_PERIODS.includes(
      requestedDays as (typeof ALLOWED_PERIODS)[number],
    )
      ? requestedDays
      : 30;

    const { data, error } = await supabaseAdmin.rpc(
      "admin_analytics_snapshot",
      { p_days: days },
    );

    if (error) {
      console.error("Analytics database error:", error);

      return NextResponse.json(
        { error: "Die Analytics-Daten konnten nicht geladen werden." },
        {
          status: 500,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    return NextResponse.json(data, {
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        Vary: "Cookie",
      },
    });
  } catch (error) {
    console.error("Admin analytics:", error);

    return NextResponse.json(
      { error: "Interner Fehler beim Laden der Analytics." },
      {
        status: 500,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
