create table deepseek_configuration (
  singleton boolean primary key default true check (singleton),
  encrypted_api_key text not null
);
