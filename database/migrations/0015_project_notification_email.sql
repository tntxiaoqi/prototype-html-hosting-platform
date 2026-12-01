alter table users
  add column notification_email text,
  add column notification_email_changed_at timestamptz;

alter table project_update_notifications
  add column channel text not null default 'dingtalk' check (channel in ('dingtalk', 'email')),
  drop constraint project_update_notifications_pkey,
  add primary key (project_id, user_id, version, channel);

drop index project_update_notifications_pending_idx;
create index project_update_notifications_pending_idx
  on project_update_notifications (channel, available_at, lease_until) where status in ('queued', 'running');
