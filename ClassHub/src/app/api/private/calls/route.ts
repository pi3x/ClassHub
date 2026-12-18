import { NextResponse } from "next/server";
import { getApprovedSessionUserId } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const userId = await getApprovedSessionUserId();

    if (!userId) {
      return NextResponse.json(
        { error: "Nicht angemeldet." },
        { status: 401 },
      );
    }

    const now = new Date().toISOString();

    // Abgelaufene eingehende Anrufe als verpasst markieren.
    const { error: expireError } = await supabaseAdmin
      .from("private_calls")
      .update({
        status: "missed",
        ended_at: now,
      })
      .eq("callee_id", userId)
      .eq("status", "ringing")
      .lte("expires_at", now);

    if (expireError) throw expireError;

    // Eingehende und laufende Anrufe laden.
    const { data: calls, error: callsError } = await supabaseAdmin
      .from("private_calls")
      .select(
        "id, conversation_id, caller_id, callee_id, call_type, status, created_at, accepted_at, expires_at",
      )
      .eq("callee_id", userId)
      .in("status", ["ringing", "accepted"])
      .order("created_at", { ascending: false })
      .limit(10);

    if (callsError) throw callsError;

    return NextResponse.json(
      { calls: calls ?? [] },
      {
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      },
    );
  } catch (error) {
    console.error("Private calls overview:", error);

    return NextResponse.json(
      { error: "Anrufe konnten nicht geladen werden." },
      { status: 500 },
    );
  }
}
