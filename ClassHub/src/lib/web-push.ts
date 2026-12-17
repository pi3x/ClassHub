import webpush from "web-push";
import { supabaseAdmin } from "@/lib/supabase-admin";

type PushSubscriptionRow = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

let vapidConfigured = false;

function configureVapid() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;

  if (!publicKey || !privateKey || !subject) return false;

  if (!vapidConfigured) {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
  }

  return true;
}

export async function sendGroupPushNotifications(args: {
  groupId: string;
  senderId: string;
  messageBody: string;
}) {
  if (!configureVapid()) return;

  try {
    const { data: members, error: membersError } = await supabaseAdmin
      .from("group_members")
      .select("user_id")
      .eq("group_id", args.groupId)
      .neq("user_id", args.senderId);

    if (membersError) throw membersError;

    const recipientIds = [...new Set((members ?? []).map((member) => member.user_id))];
    if (!recipientIds.length) return;

    const { data: subscriptions, error: subscriptionsError } = await supabaseAdmin
      .from("push_subscriptions")
      .select("id, user_id, endpoint, p256dh, auth")
      .in("user_id", recipientIds);

    if (subscriptionsError) throw subscriptionsError;
    if (!subscriptions?.length) return;

    const { data: group } = await supabaseAdmin
      .from("groups")
      .select("name")
      .eq("id", args.groupId)
      .maybeSingle();

    const payload = JSON.stringify({
      title: group?.name ? `Neue Nachricht in ${group.name}` : "Neue ClassHub-Nachricht",
      body: "Es gibt eine neue Nachricht in deiner Gruppe.",
      url: "/hub",
      tag: `classhub-group-${args.groupId}`,
    });

    await Promise.all(
      (subscriptions as PushSubscriptionRow[]).map(async (row) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: row.endpoint,
              keys: { p256dh: row.p256dh, auth: row.auth },
            },
            payload,
            { TTL: 60 * 60 }
          );
        } catch (error) {
          const statusCode =
            typeof error === "object" && error !== null && "statusCode" in error
              ? Number((error as { statusCode?: number }).statusCode)
              : 0;

          if (statusCode === 404 || statusCode === 410) {
            await supabaseAdmin
              .from("push_subscriptions")
              .delete()
              .eq("id", row.id);
          } else {
            console.error("Web Push Versand fehlgeschlagen:", error);
          }
        }
      })
    );
  } catch (error) {
    // A push failure must never prevent a message from being delivered.
    console.error("Gruppen-Push konnte nicht versendet werden:", error);
  }
}
