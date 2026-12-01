create table mcp_access_tokens (
  user_id uuid primary key references users(id) on delete cascade,
  token_hash text not null unique,
  encrypted_token text not null,
  session_version integer not null
);

create table mcp_publications (
  user_id uuid not null references users(id) on delete cascade,
  operation_id uuid not null,
  fingerprint text not null,
  result jsonb not null,
  primary key (user_id, operation_id)
);
