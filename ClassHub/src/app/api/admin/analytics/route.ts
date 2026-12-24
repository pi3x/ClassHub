import { NextRequest, NextResponse } from "next/server";
import { getGlobalAdminSessionUserId } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
export const revalidate = 0;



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

    const from = request.nextUrl.searchParams.get("from");
    const to = request.nextUrl.searchParams.get("to");
    const datePattern = /^\\d{4}-\\d{2}-\\d{2}$/;
    const today = new Date().toISOString().slice(0, 10);
    const endDate = to && datePattern.test(to) && to <= today ? to : today;
    const candidateStart = from && datePattern.test(from) ? from : "";
    const startDate = candidateStart && candidateStart <= endDate ? candidateStart : new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
    const days = Math.floor((Date.parse(endDate + "T00:00:00Z") - Date.parse(startDate + "T00:00:00Z")) / 86400000) + 1;
    if (days < 1 || days > 366) {
      return NextResponse.json({ error: "Der Zeitraum muss zwischen 1 und 366 Tagen liegen." }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }

    const { data, error } = await supabaseAdmin.rpc(
      "admin_analytics_snapshot",
      { p_start_date: startDate, p_end_date: endDate },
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
