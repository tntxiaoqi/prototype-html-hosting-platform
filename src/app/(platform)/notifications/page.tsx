import { requireUser } from "@/lib/auth";
import { isDemoMode } from "@/lib/env";
import { listUserNotifications } from "@/lib/user-notifications";
import { NotificationsInbox } from "@/components/notifications-inbox";

export default async function NotificationsPage() {
  const user = await requireUser();
  const data = isDemoMode ? { notifications: [], unreadCount: 0, nextCursor: null } : await listUserNotifications(user.id);
  return <NotificationsInbox initial={data} />;
}
