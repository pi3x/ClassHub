import { redirect } from "next/navigation";
import { getGlobalAdminSessionUserId } from "@/lib/session";
import AnalyticsDashboard from "@/components/admin/AnalyticsDashboard";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const adminId = await getGlobalAdminSessionUserId();

  if (!adminId) {
    redirect("/hub");
  }

  return <AnalyticsDashboard />;
}
