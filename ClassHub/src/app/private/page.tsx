import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function PrivateMessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ conversationId?: string }>;
}) {
  const { conversationId } = await searchParams;
  redirect(
    conversationId
      ? `/hub?conversationId=${encodeURIComponent(conversationId)}`
      : "/hub?panel=contacts",
  );
}
