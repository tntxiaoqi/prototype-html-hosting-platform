alter table dingtalk_settings add column login_enabled boolean not null default false;

alter table users
  alter column password_hash drop not null,
  add column mobile text;

create table dingtalk_login_attempts (
  token_hash text primary key,
  client_id text not null,
  return_to text not null,
  expires_at timestamptz not null,
  ding_user_id text,
  ding_union_id text,
  display_name text,
  mobile text,
  check (
    (ding_user_id is null and ding_union_id is null and display_name is null and mobile is null)
    or (ding_user_id is not null and ding_union_id is not null and display_name is not null)
  )
);

create index dingtalk_login_attempts_expires_at_idx on dingtalk_login_attempts (expires_at);
