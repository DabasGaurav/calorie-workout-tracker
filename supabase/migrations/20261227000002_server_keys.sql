-- Keys the server makes for itself, so nobody has to create, copy or see them.
-- No policies and no grants to app users: only server functions can read this table.
create table app_secrets (name text primary key, value text not null, created_at timestamptz not null default now());
alter table app_secrets enable row level security;
revoke all on app_secrets from public, anon, authenticated;
grant select, insert on app_secrets to service_role;

insert into app_secrets (name, value) values ('cron_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));

create function get_server_keys() returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_object_agg(name, value), '{}') from app_secrets;
$$;
-- Both keys go in as one row, so two first calls at once can't mix their halves.
create function init_push_keys(p_value text) returns void language sql set search_path = public as $$
  insert into app_secrets (name, value) values ('vapid', p_value) on conflict do nothing;
$$;
revoke all on function get_server_keys() from public, anon, authenticated;
revoke all on function init_push_keys(text) from public, anon, authenticated;
grant execute on function get_server_keys() to service_role;
grant execute on function init_push_keys(text) to service_role;
