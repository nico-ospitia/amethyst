-- Amethyst cloud backup (Supabase project "amethyst"), from before accounts.
--
-- Each account now has copies of its own (accounts.sql). This one stays for a phone with an older version of the app,
-- and the phone that has the key takes what's in it to its account: nothing here is deleted.
--
-- * Copies live in the `private` schema, which the Data API does not expose.
-- * The app holds a random 24-character backup key (Crockford base32, 120 bits) and calls
--   the four functions below with it. Only the SHA-256 of the key is stored.
-- * The first key that saves a copy owns the backup; every other key is refused.
-- * The newest 30 copies are kept, plus the newest copy of each month.

create schema if not exists private;
revoke all on schema private from public;

create table private.backup_owner (
  singleton boolean primary key default true check (singleton),
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

create table private.backups (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  workouts integer not null default 0 check (workouts >= 0),
  last_workout timestamptz,
  bytes integer not null check (bytes >= 0),
  format smallint not null default 1,
  data jsonb not null
);
create index backups_created_at_idx on private.backups (created_at desc, id desc);

-- No policies: only the functions below, which run as the tables' owner, can read or write.
alter table private.backup_owner enable row level security;
alter table private.backups enable row level security;
revoke all on private.backup_owner, private.backups from public, anon, authenticated, service_role;

-- 'bad' (malformed key), 'none' (no owner yet), 'owner' or 'wrong'
create function private.backup_key_status(p_key text)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_key is null or p_key !~ '^[0-9A-HJKMNP-TV-Z]{24}$' then 'bad'
    when not exists (select 1 from private.backup_owner) then 'none'
    when exists (
      select 1 from private.backup_owner
      where key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex')
    ) then 'owner'
    else 'wrong'
  end
$$;
revoke all on function private.backup_key_status(text) from public, anon, authenticated, service_role;

-- Save a copy. The first save claims the backup for this key.
create function public.amethyst_backup_save(
  p_key text,
  p_data jsonb,
  p_workouts integer,
  p_last_workout timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text := private.backup_key_status(p_key);
  v_bytes integer;
  v_row private.backups;
begin
  if v_status = 'bad' then
    raise exception 'bad_key' using errcode = '22023';
  elsif v_status = 'wrong' then
    raise exception 'wrong_key' using errcode = '28000';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or p_data ->> 'app' is distinct from 'amethyst' then
    raise exception 'bad_data' using errcode = '22023';
  end if;
  v_bytes := octet_length(p_data::text);
  if v_bytes > 50000000 then
    raise exception 'too_big' using errcode = '54000';
  end if;

  if v_status = 'none' then
    insert into private.backup_owner (key_hash)
    values (encode(sha256(convert_to(p_key, 'UTF8')), 'hex'));
  end if;

  insert into private.backups (workouts, last_workout, bytes, format, data)
  values (
    greatest(coalesce(p_workouts, 0), 0),
    p_last_workout,
    v_bytes,
    case when p_data ->> 'version' ~ '^[0-9]{1,4}$' then (p_data ->> 'version')::smallint else 1 end,
    p_data
  )
  returning * into v_row;

  -- keep the newest 30 copies plus the newest copy of every month
  delete from private.backups b
  where b.id not in (
      select id from private.backups order by created_at desc, id desc limit 30
    )
    and b.id not in (
      select distinct on (date_trunc('month', created_at)) id
      from private.backups
      order by date_trunc('month', created_at), created_at desc, id desc
    );

  return jsonb_build_object(
    'id', v_row.id,
    'created_at', v_row.created_at,
    'workouts', v_row.workouts,
    'bytes', v_row.bytes,
    'claimed', v_status = 'none'
  );
end;
$$;

-- The copies, newest first (without their data).
create function public.amethyst_backup_list(p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_status text := private.backup_key_status(p_key);
begin
  if v_status = 'bad' then
    raise exception 'bad_key' using errcode = '22023';
  elsif v_status = 'wrong' then
    raise exception 'wrong_key' using errcode = '28000';
  end if;
  return jsonb_build_object(
    'claimed', v_status = 'owner',
    'copies', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', id,
          'created_at', created_at,
          'workouts', workouts,
          'last_workout', last_workout,
          'bytes', bytes
        )
        order by created_at desc, id desc
      )
      from private.backups
      where v_status = 'owner'
    ), '[]'::jsonb)
  );
end;
$$;

-- One copy with its data: p_id, or the newest when p_id is null. Null when there is none.
create function public.amethyst_backup_get(p_key text, p_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_status text := private.backup_key_status(p_key);
  v_row private.backups;
begin
  if v_status = 'bad' then
    raise exception 'bad_key' using errcode = '22023';
  elsif v_status = 'wrong' then
    raise exception 'wrong_key' using errcode = '28000';
  elsif v_status = 'none' then
    return null;
  end if;
  select * into v_row
  from private.backups
  where p_id is null or id = p_id
  order by created_at desc, id desc
  limit 1;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'id', v_row.id,
    'created_at', v_row.created_at,
    'workouts', v_row.workouts,
    'data', v_row.data
  );
end;
$$;

-- Delete every copy and release the backup, so a new key can claim it.
create function public.amethyst_backup_delete_all(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text := private.backup_key_status(p_key);
  v_count integer := 0;
begin
  if v_status = 'bad' then
    raise exception 'bad_key' using errcode = '22023';
  elsif v_status = 'wrong' then
    raise exception 'wrong_key' using errcode = '28000';
  elsif v_status = 'owner' then
    delete from private.backups where id is not null;
    get diagnostics v_count = row_count;
    delete from private.backup_owner where singleton;
  end if;
  return jsonb_build_object('deleted', v_count);
end;
$$;

-- New functions in public are executable by everyone by default on this project:
-- allow only the browser (anon) to call these four.
revoke all on function public.amethyst_backup_save(text, jsonb, integer, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_backup_list(text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_backup_get(text, bigint) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_backup_delete_all(text) from public, anon, authenticated, service_role;
grant execute on function public.amethyst_backup_save(text, jsonb, integer, timestamptz) to anon;
grant execute on function public.amethyst_backup_list(text) to anon;
grant execute on function public.amethyst_backup_get(text, bigint) to anon;
grant execute on function public.amethyst_backup_delete_all(text) to anon;
