import { requireUser } from "@/lib/auth";
import { listUserNotifications } from "@/lib/user-notifications";
import { NotificationsInbox } from "@/components/notifications-inbox";

export default async function NotificationsPage() {
  const user = await requireUser();
  const data = await listUserNotifications(user.id);
  return <NotificationsInbox initial={data} />;
}
