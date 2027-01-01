-- Amethyst accounts (Supabase project "amethyst"): a username, an email and a password, for the backup and Friends.
--
-- * Supabase Auth keeps the email and the password. Only the Edge Function `amethyst-account` (functions/ here) sees a
--   password: it signs people up, lets them in, sends a link to verify the email and a code to whoever forgot the
--   password, and deletes accounts. The `amethyst_admin_*` functions below are its own: only the server's secret key can
--   call them.
-- * Once in, each phone has a secret of its own (24 characters, Crockford base32, 120 bits) that goes with every call.
--   Only its SHA-256 is stored. Logging out deletes it, and a new password deletes those of the other phones.
-- * Each account has its own copies of the backup. Friends is still for whoever turns it on, and now it hangs from the
--   account: what you hand out is the username.
-- * What was there before accounts (the backup key; the secret and the code of Friends) is taken to the account by the
--   phone that has it, with amethyst_account_bring. The tables of cloud-backup.sql are only read. A phone with an older
--   version of the app goes on as before until it's updated.
--
-- Runs after cloud-backup.sql and friends.sql, and replaces five functions of the latter: friend_me, friend_name,
-- friend_state, amethyst_friends_join and amethyst_friends_ask. tests/accounts-sql.test.ts runs it.

create table private.accounts (
  -- the email and the password are there
  id uuid primary key references auth.users (id) on delete cascade,
  -- what a friend types: nothing that can't be told apart or typed on any keyboard. The app has the same rule
  username text not null unique check (username ~ '^[a-z][a-z0-9]*([._-][a-z0-9]+)*$' and char_length(username) between 3 and 20),
  created_at timestamptz not null default now()
);
create index accounts_created_at_idx on private.accounts (created_at);

-- The phones that are in.
create table private.account_phones (
  secret_hash text primary key check (secret_hash ~ '^[0-9a-f]{64}$'),
  account uuid not null references private.accounts (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index account_phones_account_idx on private.account_phones (account, created_at desc);

-- The code that was sent to whoever forgot the password: the last one, for an hour and five tries.
create table private.account_codes (
  account uuid primary key references private.accounts (id) on delete cascade,
  code_hash text not null,
  tries smallint not null default 0,
  created_at timestamptz not null default now()
);

-- What was tried in the last day, to stop whoever tries too much. `who` is a hash.
create table private.account_tries (
  what text not null,
  who text not null,
  at timestamptz not null default now()
);
create index account_tries_idx on private.account_tries (what, who, at);
create index account_tries_at_idx on private.account_tries (at);

-- Copies of the backup file, as in private.backups but each with its owner.
create table private.account_copies (
  id bigint generated always as identity primary key,
  account uuid not null references private.accounts (id) on delete cascade,
  created_at timestamptz not null default now(),
  workouts integer not null default 0 check (workouts >= 0),
  last_workout timestamptz,
  bytes integer not null check (bytes >= 0),
  format smallint not null default 1,
  data jsonb not null,
  -- the one of private.backups it was taken from
  old_id bigint,
  unique (account, old_id)
);
create index account_copies_newest_idx on private.account_copies (account, created_at desc, id desc);

-- Whose place in Friends it is. Without one, somebody who hasn't made an account yet.
alter table private.friend_people add column account uuid unique references private.accounts (id) on delete cascade;

-- No policies: only the functions below, which run as the tables' owner, can read or write.
alter table private.accounts enable row level security;
alter table private.account_phones enable row level security;
alter table private.account_codes enable row level security;
alter table private.account_tries enable row level security;
alter table private.account_copies enable row level security;
revoke all on private.accounts, private.account_phones, private.account_codes, private.account_tries, private.account_copies
  from public, anon, authenticated, service_role;

-- Deleting somebody in Supabase Auth takes everything of theirs. These two then run as Auth, that can't see `private`.
alter function private.friend_reactions_unfriended() security definer;
alter function private.friend_tags_unfriended() security definer;

-- ------------------------------------------------------------------ helpers

create function private.account_username(p_username text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_username text := lower(btrim(coalesce(p_username, '')));
begin
  if v_username !~ '^[a-z][a-z0-9]*([._-][a-z0-9]+)*$' or char_length(v_username) not between 3 and 20 then
    raise exception 'bad_username';
  end if;
  return v_username;
end;
$$;

-- Whose phone it is.
create function private.account_me(p_secret text)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select account into v_id from private.account_phones where secret_hash = private.friend_hash(p_secret);
  if v_id is null then
    raise exception 'unknown_secret';
  end if;
  return v_id;
end;
$$;

create function private.account_state(p_account uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('id', a.id, 'username', a.username, 'email', u.email)
  from private.accounts a
  join auth.users u on u.id = a.id
  where a.id = p_account
$$;

-- The hash of a secret that nobody has.
create function private.account_no_secret()
returns text
language sql
volatile
set search_path = ''
as $$
  select encode(sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid())), 'hex')
$$;

create function private.account_code_hash(p_account uuid, p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(p_account::text || ':' || coalesce(p_code, ''), 'UTF8')), 'hex')
$$;

-- True, and counted, if there's still a try left: p_max in p_in.
create function private.account_try(p_what text, p_who text, p_max integer, p_in interval)
returns boolean
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_who text := encode(sha256(convert_to(coalesce(p_who, ''), 'UTF8')), 'hex');
begin
  -- many at once count one by one
  perform pg_advisory_xact_lock(hashtextextended(p_what || v_who, 0));
  if (select count(*) from private.account_tries where what = p_what and who = v_who and at > now() - p_in) >= p_max then
    return false;
  end if;
  insert into private.account_tries (what, who) values (p_what, v_who);
  return true;
end;
$$;

-- What the copies of everybody take: past 150 MB each account keeps only three, and there are no new accounts.
create function private.account_crowded()
returns boolean
language sql
stable
set search_path = ''
as $$
  select pg_total_relation_size('private.account_copies') > 150 * 1024 * 1024
$$;

-- An account keeps its newest 30 copies and one per month, as far as they fit in 4 MB, and always the newest three.
create function private.account_prune(p_account uuid)
returns void
language sql
volatile
set search_path = ''
as $$
  with all_of_them as (
    select id, created_at, pg_column_size(data) as size,
      row_number() over (order by created_at desc, id desc) as n,
      row_number() over (partition by date_trunc('month', created_at) order by created_at desc, id desc) as of_month
    from private.account_copies
    where account = p_account
  ),
  added_up as (
    select id, n, n <= 30 or of_month = 1 as wanted,
      sum(size) filter (where n <= 30 or of_month = 1) over (order by created_at desc, id desc) as total
    from all_of_them
  )
  delete from private.account_copies c
  using added_up a
  where c.id = a.id and a.n > 3 and (not a.wanted or a.total > 4 * 1024 * 1024 or private.account_crowded())
$$;

revoke all on function private.account_username(text) from public, anon, authenticated, service_role;
revoke all on function private.account_me(text) from public, anon, authenticated, service_role;
revoke all on function private.account_state(uuid) from public, anon, authenticated, service_role;
revoke all on function private.account_no_secret() from public, anon, authenticated, service_role;
revoke all on function private.account_code_hash(uuid, text) from public, anon, authenticated, service_role;
revoke all on function private.account_try(text, text, integer, interval) from public, anon, authenticated, service_role;
revoke all on function private.account_crowded() from public, anon, authenticated, service_role;
revoke all on function private.account_prune(uuid) from public, anon, authenticated, service_role;

-- ------------------------------------------------------------------ the app calls these
-- They fail with a word as the message: bad_secret, unknown_secret (this phone is no longer in), bad_username,
-- username_taken, bad_data, too_big, full.

create function public.amethyst_account_me(p_secret text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return private.account_state(private.account_me(p_secret));
end;
$$;

create function public.amethyst_account_rename(p_secret text, p_username text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.account_me(p_secret);
begin
  update private.accounts set username = private.account_username(p_username) where id = v_me;
  return private.account_state(v_me);
exception when unique_violation then
  raise exception 'username_taken';
end;
$$;

-- Log out: this phone is no longer in.
create function public.amethyst_account_close(p_secret text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.account_phones where secret_hash = private.friend_hash(p_secret);
end;
$$;

-- What this phone had from before accounts: with the backup key its copies come too, and with the secret of Friends the
-- place it had there, unless the account already has one. From then on that secret opens nothing. The same again (the
-- answer got lost) changes nothing. Returns how many copies came and whether the account is in Friends.
create function public.amethyst_account_bring(p_secret text, p_key text default null, p_friends text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.account_me(p_secret);
  v_copies integer := 0;
begin
  if private.backup_key_status(p_key) = 'owner' then
    insert into private.account_copies (account, created_at, workouts, last_workout, bytes, format, data, old_id)
    select v_me, b.created_at, b.workouts, b.last_workout, b.bytes, b.format, b.data - 'friends', b.id
    from private.backups b
    on conflict (account, old_id) do nothing;
    get diagnostics v_copies = row_count;
    perform private.account_prune(v_me);
  end if;
  if p_friends ~ '^[0-9A-HJKMNP-TV-Z]{24}$' and not exists (select 1 from private.friend_people where account = v_me) then
    update private.friend_people set account = v_me, secret_hash = private.account_no_secret()
    where secret_hash = private.friend_hash(p_friends) and account is null;
  end if;
  return jsonb_build_object('copies', v_copies, 'friends', exists (select 1 from private.friend_people where account = v_me));
end;
$$;

-- Save a copy of the backup file.
create function public.amethyst_copy_save(p_secret text, p_data jsonb, p_workouts integer, p_last_workout timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.account_me(p_secret);
  v_bytes integer;
  v_id bigint;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' or p_data ->> 'app' is distinct from 'amethyst' then
    raise exception 'bad_data';
  end if;
  v_bytes := octet_length(p_data::text);
  if v_bytes > 10000000 then
    raise exception 'too_big';
  end if;
  if pg_total_relation_size('private.account_copies') > 200 * 1024 * 1024 then
    raise exception 'full';
  end if;
  insert into private.account_copies (account, workouts, last_workout, bytes, format, data)
  values (
    v_me,
    greatest(coalesce(p_workouts, 0), 0),
    p_last_workout,
    v_bytes,
    case when p_data ->> 'version' ~ '^[0-9]{1,4}$' then (p_data ->> 'version')::smallint else 1 end,
    p_data
  )
  returning id into v_id;
  perform private.account_prune(v_me);
  return (
    select jsonb_build_object('id', c.id, 'created_at', c.created_at, 'workouts', c.workouts, 'bytes', c.bytes)
    from private.account_copies c where c.id = v_id
  );
end;
$$;

-- My copies, newest first (without their data).
create function public.amethyst_copy_list(p_secret text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.account_me(p_secret);
begin
  return coalesce((
    select jsonb_agg(
      jsonb_build_object('id', c.id, 'created_at', c.created_at, 'workouts', c.workouts, 'last_workout', c.last_workout, 'bytes', c.bytes)
      order by c.created_at desc, c.id desc
    )
    from private.account_copies c
    where c.account = v_me
  ), '[]'::jsonb);
end;
$$;

-- One of my copies with its data: p_id, or the newest without it. Null when there is none.
create function public.amethyst_copy_get(p_secret text, p_id bigint default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.account_me(p_secret);
begin
  return (
    select jsonb_build_object('id', c.id, 'created_at', c.created_at, 'workouts', c.workouts, 'data', c.data)
    from private.account_copies c
    where c.account = v_me and (p_id is null or c.id = p_id)
    order by c.created_at desc, c.id desc
    limit 1
  );
end;
$$;

-- New functions in public are executable by everyone by default on this project:
-- allow only the browser (anon) to call these.
revoke all on function public.amethyst_account_me(text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_account_rename(text, text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_account_close(text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_account_bring(text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_copy_save(text, jsonb, integer, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_copy_list(text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_copy_get(text, bigint) from public, anon, authenticated, service_role;
grant execute on function public.amethyst_account_me(text) to anon;
grant execute on function public.amethyst_account_rename(text, text) to anon;
grant execute on function public.amethyst_account_close(text) to anon;
grant execute on function public.amethyst_account_bring(text, text, text) to anon;
grant execute on function public.amethyst_copy_save(text, jsonb, integer, timestamptz) to anon;
grant execute on function public.amethyst_copy_list(text) to anon;
grant execute on function public.amethyst_copy_get(text, bigint) to anon;

-- ------------------------------------------------------------------ the Edge Function calls these

-- Whether somebody can go on: null, or why not (too_many: they've tried too much; full: there's no room for more
-- accounts). p_ip is a hash of where they come from: a whole gym can share one, so it's let do more.
create function public.amethyst_admin_allow(p_what text, p_ip text, p_who text default '')
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ok boolean;
begin
  delete from private.account_tries where at < now() - interval '1 day';
  case p_what
    when 'call' then
      v_ok := private.account_try('call ip', p_ip, 300, '1 hour');
    when 'signup' then
      if (select count(*) from private.accounts where created_at > now() - interval '1 day') >= 200
        or (select count(*) from private.accounts) >= 5000
        or private.account_crowded() then
        return 'full';
      end if;
      v_ok := private.account_try('signup ip', p_ip, 20, '1 day');
    when 'login' then
      v_ok := case when private.account_try('login', p_who || ' ' || p_ip, 10, '15 minutes') then private.account_try('login who', p_who, 60, '1 hour') else false end;
    when 'forgot' then
      v_ok := case when private.account_try('forgot', p_who, 3, '1 hour') then private.account_try('forgot ip', p_ip, 15, '1 hour') else false end;
    -- the mails that do go out: whoever carries them has its own limit
    when 'mail' then
      v_ok := private.account_try('mail', 'all', 300, '1 day');
  end case;
  return case when not v_ok then 'too_many' end;
end;
$$;

-- Whose username or email it is: {id, email, username}. Without a username, somebody whose account was left half done.
create function public.amethyst_admin_find(p_who text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', u.id, 'email', u.email, 'username', a.username)
  from auth.users u
  left join private.accounts a on a.id = u.id
  where case when p_who like '%@%' then u.email = lower(btrim(p_who)) else a.username = lower(btrim(p_who)) end
  limit 1
$$;

-- The account a phone is in, or null.
create function public.amethyst_admin_phone(p_secret text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.account_state(f.account) from private.account_phones f where f.secret_hash = private.friend_hash(p_secret)
$$;

-- Lets a phone in: the password was right. With a username, the account starts here. Fails with bad_username,
-- username_taken or no_account.
create function public.amethyst_admin_open(p_user uuid, p_secret text, p_username text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_username is not null then
    begin
      insert into private.accounts (id, username) values (p_user, private.account_username(p_username)) on conflict (id) do nothing;
    exception when unique_violation then
      raise exception 'username_taken';
    end;
  end if;
  if not exists (select 1 from private.accounts where id = p_user) then
    raise exception 'no_account';
  end if;
  insert into private.account_phones as f (secret_hash, account) values (private.friend_hash(p_secret), p_user)
  on conflict (secret_hash) do update set account = excluded.account, created_at = now();
  delete from private.account_phones
  where account = p_user and secret_hash in (
    select secret_hash from private.account_phones where account = p_user order by created_at desc, secret_hash offset 20
  );
  return private.account_state(p_user);
end;
$$;

-- The code that is on its way to somebody, instead of the one before.
create function public.amethyst_admin_code(p_user uuid, p_code text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.account_codes (account, code_hash) values (p_user, private.account_code_hash(p_user, p_code))
  on conflict (account) do update set code_hash = excluded.code_hash, tries = 0, created_at = now()
$$;

-- Whether it's their code. Each call is one of its five tries.
create function public.amethyst_admin_check(p_user uuid, p_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ok boolean;
begin
  update private.account_codes set tries = tries + 1
  where account = p_user and tries < 5 and created_at > now() - interval '1 hour'
  returning code_hash = private.account_code_hash(p_user, p_code) into v_ok;
  return coalesce(v_ok, false);
end;
$$;

-- The password changed: every phone is out, but p_secret's, and the code is spent.
create function public.amethyst_admin_shut(p_user uuid, p_secret text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.account_phones
  where account = p_user and (p_secret is null or secret_hash <> private.friend_hash(p_secret));
  delete from private.account_codes where account = p_user;
end;
$$;

revoke all on function public.amethyst_admin_allow(text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_admin_find(text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_admin_phone(text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_admin_open(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_admin_code(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_admin_check(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_admin_shut(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.amethyst_admin_allow(text, text, text) to service_role;
grant execute on function public.amethyst_admin_find(text) to service_role;
grant execute on function public.amethyst_admin_phone(text) to service_role;
grant execute on function public.amethyst_admin_open(uuid, text, text) to service_role;
grant execute on function public.amethyst_admin_code(uuid, text) to service_role;
grant execute on function public.amethyst_admin_check(uuid, text) to service_role;
grant execute on function public.amethyst_admin_shut(uuid, text) to service_role;

-- ------------------------------------------------------------------ Friends, with accounts

-- Whose secret it is: the phone's one, or from before accounts the person's own. Fails with not_in if the account
-- isn't in Friends.
create or replace function private.friend_me(p_secret text)
returns bigint
language plpgsql
stable
set search_path = ''
as $$
declare
  v_hash text := private.friend_hash(p_secret);
  v_account uuid;
  v_id bigint;
begin
  select account into v_account from private.account_phones where secret_hash = v_hash;
  if v_account is not null then
    select id into v_id from private.friend_people where account = v_account;
    if v_id is null then
      raise exception 'not_in';
    end if;
    return v_id;
  end if;
  select id into v_id from private.friend_people where secret_hash = v_hash;
  if v_id is null then
    raise exception 'unknown_secret';
  end if;
  return v_id;
end;
$$;

-- A name to show to others: letters, numbers, spaces, hyphens, apostrophes and full stops, starting with a letter. The
-- app has the same rule. The names from before it stay until they're changed.
create or replace function private.friend_name(p_name text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_name text := btrim(regexp_replace(translate(normalize(coalesce(p_name, ''), NFC), '’‘ʼ´`', ''''''''''''), '\s+', ' ', 'g'));
begin
  if char_length(v_name) not between 2 and 30 or v_name !~ '^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ0-9]*([ ''.-]+[A-Za-zÀ-ÖØ-öø-ÿ0-9]+)*\.?$' then
    raise exception 'bad_name';
  end if;
  return v_name;
end;
$$;

-- As before, and the username of each one who has an account.
create or replace function private.friend_state(p_me bigint)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'me', jsonb_build_object(
      'code', me.code,
      'name', me.name,
      'look', me.look,
      'sharing', me.sharing,
      'shared', (select count(*) from private.friend_workouts w where w.person = me.id)
    ),
    'friends', coalesce((
      select jsonb_agg(
        jsonb_build_object('id', p.id, 'username', a.username, 'name', p.name, 'look', p.look, 'since', l.since, 'sharing', p.sharing, 'board', p.board)
        order by lower(p.name), p.id
      )
      from private.friend_links l
      join private.friend_people p on p.id = case when l.asker = me.id then l.asked else l.asker end
      left join private.accounts a on a.id = p.account
      where (l.asker = me.id or l.asked = me.id) and l.since is not null
    ), '[]'::jsonb),
    'asked_me', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'username', a.username, 'name', p.name, 'look', p.look, 'at', l.created_at) order by l.created_at desc, p.id)
      from private.friend_links l
      join private.friend_people p on p.id = l.asker
      left join private.accounts a on a.id = p.account
      where l.asked = me.id and l.since is null
    ), '[]'::jsonb),
    'i_asked', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'username', a.username, 'name', p.name, 'look', p.look, 'at', l.created_at) order by l.created_at desc, p.id)
      from private.friend_links l
      join private.friend_people p on p.id = l.asked
      left join private.accounts a on a.id = p.account
      where l.asker = me.id and l.since is null
    ), '[]'::jsonb)
  )
  from private.friend_people me
  where me.id = p_me
$$;

-- Turn Friends on, for the account whose phone it is. An account already in Friends stays as it is.
create or replace function public.amethyst_friends_join(p_secret text, p_name text, p_look jsonb default '{}', p_sharing boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text := private.friend_hash(p_secret);
  v_name text := private.friend_name(p_name);
  v_account uuid;
  v_id bigint;
begin
  select account into v_account from private.account_phones where secret_hash = v_hash;
  if v_account is not null then
    v_hash := private.account_no_secret();
  end if;
  select id into v_id from private.friend_people where secret_hash = v_hash or account = v_account;
  if v_id is null and (
    -- made-up people can't fill the database
    (select count(*) from private.friend_people where created_at > now() - interval '1 day') >= 200
    or (select count(*) from private.friend_people) >= 5000
    or private.friend_full()
  ) then
    raise exception 'full';
  end if;
  while v_id is null loop
    insert into private.friend_people (secret_hash, code, name, look, sharing, account)
    values (v_hash, private.friend_new_code(), v_name, coalesce(p_look, '{}'), coalesce(p_sharing, false), v_account)
    on conflict do nothing
    returning id into v_id;
    if v_id is null then
      -- a code somebody has: another one. Or the same request twice at once: it's there now
      select id into v_id from private.friend_people where secret_hash = v_hash or account = v_account;
    end if;
  end loop;
  return private.friend_state(v_id);
end;
$$;

-- Ask somebody to be friends, by their username or, in capitals, by a code from before accounts. If they had already
-- asked me, that makes us friends. Fails with not_in_friends if that username hasn't turned Friends on.
create or replace function public.amethyst_friends_ask(p_secret text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me bigint := private.friend_me(p_secret);
  v_account uuid;
  v_them bigint;
begin
  if p_code ~ '^[0-9A-HJKMNP-TV-Z]{8}$' then
    select id into v_them from private.friend_people where code = p_code;
  end if;
  if v_them is null then
    select id into v_account from private.accounts where username = lower(btrim(p_code));
    select id into v_them from private.friend_people where account = v_account;
  end if;
  if v_them is null then
    raise exception '%', case when v_account is null then 'no_such_code' else 'not_in_friends' end;
  elsif v_them = v_me then
    raise exception 'own_code';
  end if;
  if not exists (
    select 1 from private.friend_links
    where (asker = v_me and asked = v_them) or (asker = v_them and asked = v_me)
  ) then
    if (select count(*) from private.friend_links where asker = v_me or asked = v_me) >= 200
      or (select count(*) from private.friend_links where asked = v_them and since is null) >= 50 then
      raise exception 'too_many';
    end if;
    insert into private.friend_links (asker, asked) values (v_me, v_them) on conflict do nothing;
  end if;
  update private.friend_links set since = now() where asker = v_them and asked = v_me and since is null;
  return private.friend_state(v_me) || jsonb_build_object('person', v_them);
end;
$$;

-- ------------------------------------------------------------------ the email is theirs
-- An email with a link says it, and nothing waits for that: until it's opened, only Settings says that it isn't. The
-- link carries whose it is and which address, signed by the Edge Function: nothing about it is kept here.

-- The address its owner proved to have. It's only that one: a new email isn't proved until its own link is opened.
alter table private.accounts add column proved text;

create or replace function private.account_state(p_account uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('id', a.id, 'username', a.username, 'email', u.email, 'proved', coalesce(a.proved = u.email, false))
  from private.accounts a
  join auth.users u on u.id = a.id
  where a.id = p_account
$$;

-- Somebody opened the link that was sent to that address, or typed the code that was. Null if the account has another
-- one by now, or is gone. The same again changes nothing.
create function public.amethyst_admin_prove(p_user uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.accounts a set proved = u.email from auth.users u where u.id = a.id and a.id = p_user and u.email = p_email;
  return case when found then private.account_state(p_user) end;
end;
$$;

revoke all on function public.amethyst_admin_prove(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.amethyst_admin_prove(uuid, text) to service_role;

-- ------------------------------------------------------------------ Continue with Google
-- Google says who somebody is with a number of its own that never changes, whatever their email is by then: the account that
-- has it lets them in. Only the Edge Function asks Google (functions/amethyst-account/google.ts).

alter table private.accounts
  add column google text unique,
  -- it began with Google, and nobody has made a password for it yet: a code by email does for what asks for one
  add column no_password boolean not null default false;

create or replace function private.account_state(p_account uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', a.id, 'username', a.username, 'email', u.email, 'proved', coalesce(a.proved = u.email, false), 'password', not a.no_password
  )
  from private.accounts a
  join auth.users u on u.id = a.id
  where a.id = p_account
$$;

-- As before, and whether the email is proved and some Google gets in already.
create or replace function public.amethyst_admin_find(p_who text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', u.id, 'email', u.email, 'username', a.username, 'proved', coalesce(a.proved = u.email, false), 'google', a.google is not null
  )
  from auth.users u
  left join private.accounts a on a.id = u.id
  where case when p_who like '%@%' then u.email = lower(btrim(p_who)) else a.username = lower(btrim(p_who)) end
  limit 1
$$;

-- As before, and from then on it has a password.
create or replace function public.amethyst_admin_shut(p_user uuid, p_secret text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.account_phones
  where account = p_user and (p_secret is null or secret_hash <> private.friend_hash(p_secret));
  delete from private.account_codes where account = p_user;
  update private.accounts set no_password = false where id = p_user and no_password;
end;
$$;

-- Whose Google it is, or null.
create function public.amethyst_admin_google(p_google text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.account_state(a.id) from private.accounts a where a.google = p_google
$$;

-- An account that begins with Google, for somebody who's already in Supabase Auth. p_sure: that address is of Google's own,
-- so it's proved. Fails with bad_username or username_taken.
create function public.amethyst_admin_join(p_user uuid, p_username text, p_google text, p_sure boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.accounts (id, username, google, no_password, proved)
  select u.id, private.account_username(p_username), p_google, true, case when p_sure then u.email end
  from auth.users u where u.id = p_user;
exception when unique_violation then
  raise exception 'username_taken';
end;
$$;

-- From now on that Google gets into this account; with null, none does.
create function public.amethyst_admin_link(p_user uuid, p_google text, p_sure boolean default false)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.accounts a set google = p_google, proved = case when p_sure then u.email else a.proved end
  from auth.users u where u.id = a.id and a.id = p_user
$$;

revoke all on function public.amethyst_admin_google(text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_admin_join(uuid, text, text, boolean) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_admin_link(uuid, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.amethyst_admin_google(text) to service_role;
grant execute on function public.amethyst_admin_join(uuid, text, text, boolean) to service_role;
grant execute on function public.amethyst_admin_link(uuid, text, boolean) to service_role;

-- ------------------------------------------------------------------ a Gmail, however it's written
-- To Gmail the dots of an address are nothing, and googlemail.com is gmail.com. Somebody may write theirs without the dots
-- that Google says it with, and it's still one person with one account. What comes after a + does count: it's how whoever
-- makes an account for somebody else uses their own mail.

create function private.account_mailbox(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_email ~ '^[^@]+@(gmail|googlemail)\.com$' then replace(split_part(p_email, '@', 1), '.', '') || '@gmail.com'
    else p_email
  end
$$;

-- As before, and an email is found however it was written.
create or replace function public.amethyst_admin_find(p_who text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', u.id, 'email', u.email, 'username', a.username, 'proved', coalesce(a.proved = u.email, false), 'google', a.google is not null
  )
  from auth.users u
  left join private.accounts a on a.id = u.id
  where case when p_who like '%@%' then private.account_mailbox(u.email) = private.account_mailbox(lower(btrim(p_who))) else a.username = lower(btrim(p_who)) end
  -- the one that's written just like that, if there were two
  order by u.email = lower(btrim(p_who)) desc, a.id is null, u.created_at
  limit 1
$$;

revoke all on function private.account_mailbox(text) from public, anon, authenticated, service_role;
