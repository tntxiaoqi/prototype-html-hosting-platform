import "server-only";

import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { projectReviewPath } from "@/lib/app-path";
import { demoStore } from "@/lib/demo-store";

export async function createAnnotationMentionNotifications(client: PoolClient | undefined, event: {
  projectId: string;
  annotationId: string;
  version: number;
  recipients: string[];
}) {
  const { projectId, annotationId, version, recipients } = event;
  if (!recipients.length) return;
  const kind = "annotation_mention";
  const projectName = "团队批注";
  const title = "你在批注中被提及";
  const summary = "有人在团队批注中 @ 了你，点击查看。";
  const viewerUrl = projectReviewPath(projectId, version, annotationId);
  if (!client) {
    for (const userId of recipients) {
      if (demoStore.notifications.some((entry) =>
        entry.userId === userId && entry.annotationId === annotationId && entry.notification.projectId === projectId)) continue;
      demoStore.notifications.unshift({
        userId, annotationId,
        notification: {
          id: randomUUID(), kind, projectId, version, projectName, title, summary, viewerUrl,
          createdAt: new Date().toISOString(), readAt: null,
        },
      });
    }
    return;
  }
  await client.query(
    `with inbox as (
       insert into user_notifications (user_id, project_id, version, kind, annotation_id, project_name, title, summary, viewer_url)
       select u.id, $1, $3, 'annotation_mention', $2, $4, $5, $6, $7
         from users u where u.id = any($8::uuid[]) and u.status = 'active'
       on conflict (user_id, project_id, annotation_id) where annotation_id is not null do nothing
       returning id, user_id
     )
     insert into inbox_dingtalk_jobs (notification_id, binding_at)
     select i.id, b.bound_at from inbox i join user_dingtalk_bindings b on b.user_id = i.user_id`,
    [projectId, annotationId, version, projectName, title, summary, viewerUrl, recipients],
  );
}
