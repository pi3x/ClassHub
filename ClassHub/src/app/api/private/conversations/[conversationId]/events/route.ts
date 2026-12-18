import { getApprovedSessionUserId } from "@/lib/session";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

type Context = {
  params: Promise<{ conversationId: string }>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: Request, context: Context) {
  try {
    const userId = await getApprovedSessionUserId();

    if (!userId) {
      return new Response("Nicht angemeldet.", { status: 401 });
    }

    const { conversationId } = await context.params;

    if (!UUID.test(conversationId)) {
      return new Response("Ungültige Chat-ID.", { status: 400 });
    }

    const { data: conversation, error } = await supabaseAdmin
      .from("private_conversations")
      .select("id")
      .eq("id", conversationId)
      .or(`user_one_id.eq.${userId},user_two_id.eq.${userId}`)
      .maybeSingle();

    if (error || !conversation) {
      return new Response("Kein Zugriff auf diesen Chat.", { status: 403 });
    }

    const stream = new ReadableStream({
      start(controller) {
        let closed = false;

        const send = (event: string, data: string) => {
          if (closed) return;

          try {
            controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${data}\n\n`));
          } catch {
            void cleanup();
          }
        };

        const channel = supabaseAdmin
          .channel(`private-messages-${conversationId}-${crypto.randomUUID()}`)
          .on(
            "postgres_changes",
            {
              event: "INSERT",
              schema: "public",
              table: "private_messages",
              filter: `conversation_id=eq.${conversationId}`,
            },
            (payload) => {
              send(
                "message",
                JSON.stringify({
                  refresh: true,
                  createdAt: payload.commit_timestamp,
                }),
              );
            },
          );

        const heartbeat = setInterval(() => {
          if (!closed) {
            try {
              controller.enqueue(new TextEncoder().encode(": heartbeat\n\n"));
            } catch {
              void cleanup();
            }
          }
        }, 15000);

        const timeout = setTimeout(() => {
          void cleanup();
        }, 45000);

        const cleanup = async () => {
          if (closed) return;
          closed = true;

          clearInterval(heartbeat);
          clearTimeout(timeout);
          request.signal.removeEventListener("abort", onAbort);

          try {
            await supabaseAdmin.removeChannel(channel);
          } catch (error) {
            console.error("Realtime cleanup:", error);
          }

          try {
            controller.close();
          } catch {
            // Verbindung wurde bereits geschlossen.
          }
        };

        const onAbort = () => {
          void cleanup();
        };

        request.signal.addEventListener("abort", onAbort, { once: true });

        channel.subscribe((status) => {
          if (status === "SUBSCRIBED") {
            send("ready", '{"connected":true}');
          }

          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            send("connection-error", '{"connected":false}');
            void cleanup();
          }
        });
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    console.error("Private messages events:", error);
    return new Response("Realtime-Verbindung fehlgeschlagen.", {
      status: 500,
    });
  }
}
