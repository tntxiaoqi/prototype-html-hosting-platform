alter table projects
  add column deleted_at timestamptz,
  add column deleted_by uuid references users(id) on delete set null,
  add column deleted_by_name text,
  drop constraint projects_owner_id_fkey,
  add constraint projects_owner_id_fkey foreign key (owner_id) references users(id) on delete restrict;

create index projects_trash_order_idx on projects (deleted_at desc, id) where deleted_at is not null;
