alter table prototype_templates
  add column updated_at timestamptz,
  add column bundle_id uuid,
  add column preview_status text not null default 'pending'
    check (preview_status in ('pending', 'ready', 'failed')),
  add column preview_image bytea,
  add column preview_attempts integer not null default 0,
  add column preview_next_attempt_at timestamptz default now();

update prototype_templates set updated_at = created_at, bundle_id = id;

alter table prototype_templates
  alter column updated_at set default now(),
  alter column updated_at set not null,
  alter column bundle_id set not null;

create unique index prototype_templates_bundle_idx on prototype_templates (bundle_id);
drop index prototype_templates_latest_idx;
create index prototype_templates_latest_idx on prototype_templates (updated_at desc, id desc);
create index prototype_templates_preview_queue_idx
  on prototype_templates (preview_next_attempt_at, id)
  where preview_next_attempt_at is not null;
