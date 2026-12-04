create table dingtalk_settings (
  singleton boolean primary key default true check (singleton),
  client_id text not null,
  client_secret_encrypted text not null,
  agent_id text not null check (agent_id ~ '^[1-9][0-9]{0,15}$')
);
