alter table public.site_keys
  add column if not exists id bigint generated always as identity;

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'site_keys'
      and column_name = 'secret_hash'
  ) and not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'site_keys'
      and column_name = 'secret_key'
  ) then
    alter table public.site_keys rename column secret_hash to secret_key;
  elsif not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'site_keys'
      and column_name = 'secret_key'
  ) then
    alter table public.site_keys add column secret_key text;
  end if;

  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'site_keys'
      and column_name = 'revoked_at'
  ) then
    alter table public.site_keys drop column revoked_at;
  end if;
end
$$;

create unique index if not exists site_keys_id_uidx
  on public.site_keys (id);

comment on column public.site_keys.secret_key is
  'SHA-256 hex digest of the one-time-issued secret key; never store the raw secret.';
