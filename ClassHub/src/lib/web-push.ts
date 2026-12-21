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

async function sendPushToUsers(
  recipientIds: string[],
  payload: { title: string; body: string; url: string; tag: string },
) {
  if (!configureVapid()) return;
  const uniqueRecipientIds = [...new Set(recipientIds)];
  if (!uniqueRecipientIds.length) return;
  try {
    const { data: subscriptions, error } = await supabaseAdmin
      .from("push_subscriptions")
      .select("id, user_id, endpoint, p256dh, auth")
      .in("user_id", uniqueRecipientIds);
    if (error) throw error;
    if (!subscriptions?.length) return;
    await Promise.all(
      (subscriptions as PushSubscriptionRow[]).map(async (row) => {
        try {
          await webpush.sendNotification(
            { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
            JSON.stringify(payload),
            { TTL: 60 * 60 },
          );
        } catch (error) {
          const statusCode =
            typeof error === "object" && error !== null && "statusCode" in error
              ? Number((error as { statusCode?: number }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410)
            await supabaseAdmin.from("push_subscriptions").delete().eq("id", row.id);
          else console.error("Web Push Versand fehlgeschlagen:", error);
        }
      }),
    );
  } catch (error) {
    console.error("Push konnte nicht versendet werden:", error);
  }
}

async function getSenderName(senderId: string) {
  const { data } = await supabaseAdmin
    .from("profiles")
    .select("username")
    .eq("id", senderId)
    .maybeSingle();
  return data?.username || "Jemand";
}

function getMessagePreview(messageBody: string) {
  const preview = messageBody.trim();
  return preview ? preview.slice(0, 120) : "Hat eine Datei geteilt.";
}

export async function sendGroupPushNotifications(args: {
  groupId: string;
  senderId: string;
  messageBody: string;
}) {
  try {
    const [{ data: members, error: membersError }, { data: group }, senderName] = await Promise.all(
      [
        supabaseAdmin
          .from("group_members")
          .select("user_id")
          .eq("group_id", args.groupId)
          .neq("user_id", args.senderId),
        supabaseAdmin.from("groups").select("name").eq("id", args.groupId).maybeSingle(),
        getSenderName(args.senderId),
      ],
    );
    if (membersError) throw membersError;
    await sendPushToUsers(
      (members ?? []).map((member) => member.user_id),
      {
        title: group?.name ? "Neue Nachricht in " + group.name : "Neue ClassHub-Gruppennachricht",
        body: senderName + ": " + getMessagePreview(args.messageBody),
        url: "/hub",
        tag: "classhub-group-" + args.groupId,
      },
    );
  } catch (error) {
    console.error("Gruppen-Push konnte nicht vorbereitet werden:", error);
  }
}

export async function sendPrivatePushNotification(args: {
  conversationId: string;
  senderId: string;
  messageBody: string;
}) {
  try {
    const [{ data: conversation, error }, senderName] = await Promise.all([
      supabaseAdmin
        .from("private_conversations")
        .select("user_one_id, user_two_id")
        .eq("id", args.conversationId)
        .maybeSingle(),
      getSenderName(args.senderId),
    ]);
    if (error) throw error;
    if (!conversation) return;
    const recipientId =
      conversation.user_one_id === args.senderId
        ? conversation.user_two_id
        : conversation.user_one_id;
    await sendPushToUsers([recipientId], {
      title: "Neue Nachricht von " + senderName,
      body: getMessagePreview(args.messageBody),
      url: "/private?conversationId=" + encodeURIComponent(args.conversationId),
      tag: "classhub-private-" + args.conversationId,
    });
  } catch (error) {
    console.error("Privater Push konnte nicht vorbereitet werden:", error);
  }
}

export async function sendGroupCallPushNotification(args: {
  groupId: string;
  callerId: string;
  callType: "audio" | "video";
}) {
  try {
    const [{ data: members, error: membersError }, { data: group }, callerName] = await Promise.all(
      [
        supabaseAdmin
          .from("group_members")
          .select("user_id")
          .eq("group_id", args.groupId)
          .neq("user_id", args.callerId),
        supabaseAdmin.from("groups").select("name").eq("id", args.groupId).maybeSingle(),
        getSenderName(args.callerId),
      ],
    );
    if (membersError) throw membersError;
    await sendPushToUsers(
      (members ?? []).map((member) => member.user_id),
      {
        title: "Gruppenanruf: " + (group?.name || "ClassHub"),
        body:
          callerName +
          " startet einen " +
          (args.callType === "video" ? "Videoanruf" : "Sprachanruf") +
          ".",
        url: "/hub",
        tag: "classhub-group-call-" + args.groupId,
      },
    );
  } catch (error) {
    console.error("Gruppenanruf-Push konnte nicht vorbereitet werden:", error);
  }
}

export async function sendPrivateCallPushNotification(args: {
  conversationId: string;
  callerId: string;
  calleeId: string;
  callType: "audio" | "video";
}) {
  try {
    const callerName = await getSenderName(args.callerId);
    await sendPushToUsers([args.calleeId], {
      title: "Eingehender Anruf von " + callerName,
      body:
        "Jemand startet einen " + (args.callType === "video" ? "Videoanruf" : "Sprachanruf") + ".",
      url: "/private?conversationId=" + encodeURIComponent(args.conversationId),
      tag: "classhub-private-call-" + args.conversationId,
    });
  } catch (error) {
    console.error("Privatanruf-Push konnte nicht vorbereitet werden:", error);
  }
}
