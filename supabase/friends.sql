-- Amethyst friends (Supabase project "amethyst"): seeing each other's finished workouts and records.
--
-- This is how it was before accounts. accounts.sql runs after it and hangs each person from their account: the secret is
-- the phone's, and what's handed out is the username. Until somebody updates the app, theirs goes on like this:
-- * Turning Friends on makes a random secret on the phone (24 characters, Crockford base32, 120 bits) and every
--   function below takes it. Only its SHA-256 is stored: whoever has the secret is that person.
-- * Each person gets a friend code (8 characters) to hand out. With somebody's code you can only ask to be friends,
--   and you see the name and avatar they chose; nothing else until they accept.
-- * What is shared is what the app sends: finished workouts (no notes, no tags) and a board with records, streak and
--   this week. It only takes them while `sharing` is on. Turning it off deletes them; leaving deletes the person.
-- * Everything lives in the `private` schema, which the Data API does not expose. The tables of cloud-backup.sql are
--   not used here.
--
-- tests/friends-sql.test.ts runs this file.

create schema if not exists private;
revoke all on schema private from public;

create table private.friend_people (
  id bigint generated always as identity primary key,
  secret_hash text not null unique check (secret_hash ~ '^[0-9a-f]{64}$'),
  code text not null unique check (code ~ '^[0-9A-HJKMNP-TV-Z]{8}$'),
  name text not null check (char_length(name) between 1 and 30),
  -- the avatar: body, outfit, hair and their colors
  look jsonb not null default '{}' check (jsonb_typeof(look) = 'object' and octet_length(look::text) <= 1000),
  sharing boolean not null default false,
  -- records, streak and this week, as the app sends them
  board jsonb check (jsonb_typeof(board) = 'object' and octet_length(board::text) <= 30000),
  created_at timestamptz not null default now(),
  check (sharing or board is null)
);
create index friend_people_created_at_idx on private.friend_people (created_at);

-- One row per pair of people: a request until `since` is set, friends from then on.
create table private.friend_links (
  asker bigint not null references private.friend_people (id) on delete cascade,
  asked bigint not null references private.friend_people (id) on delete cascade,
  since timestamptz,
  created_at timestamptz not null default now(),
  primary key (asker, asked),
  check (asker <> asked)
);
create unique index friend_links_pair_idx on private.friend_links (least(asker, asked), greatest(asker, asked));
create index friend_links_asked_idx on private.friend_links (asked);

create table private.friend_workouts (
  person bigint not null references private.friend_people (id) on delete cascade,
  -- the id it has on the phone that shared it
  workout text not null check (char_length(workout) between 1 and 64),
  start timestamptz not null,
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 100000),
  primary key (person, workout)
);
create index friend_workouts_newest_idx on private.friend_workouts (person, start desc);

-- No policies: only the functions below, which run as the tables' owner, can read or write.
alter table private.friend_people enable row level security;
alter table private.friend_links enable row level security;
alter table private.friend_workouts enable row level security;
revoke all on private.friend_people, private.friend_links, private.friend_workouts from public, anon, authenticated, service_role;

-- ------------------------------------------------------------------ helpers

create function private.friend_hash(p_secret text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_secret is null or p_secret !~ '^[0-9A-HJKMNP-TV-Z]{24}$' then
    raise exception 'bad_secret';
  end if;
  return encode(sha256(convert_to(p_secret, 'UTF8')), 'hex');
end;
$$;

-- Whose secret it is.
create function private.friend_me(p_secret text)
returns bigint
language plpgsql
stable
set search_path = ''
as $$
declare
  v_id bigint;
begin
  select id into v_id from private.friend_people where secret_hash = private.friend_hash(p_secret);
  if v_id is null then
    raise exception 'unknown_secret';
  end if;
  return v_id;
end;
$$;

create function private.friend_new_code()
returns text
language sql
volatile
set search_path = ''
as $$
  -- 8 characters of 5 bits, from the first 40 bits of a random UUID (all of them random)
  select string_agg(substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + ((r.bits >> (5 * i)) & 31)::integer, 1), '')
  from (select ('x' || substr(encode(uuid_send(gen_random_uuid()), 'hex'), 1, 10))::bit(40)::bigint as bits) r,
    generate_series(0, 7) i
$$;

-- The project's space is shared with the backup, which must never run out of it: Friends takes no more past 200 MB.
create function private.friend_full()
returns boolean
language sql
stable
set search_path = ''
as $$
  select pg_total_relation_size('private.friend_people') + pg_total_relation_size('private.friend_workouts') > 200 * 1024 * 1024
$$;

-- A name fit to be shown to others: one line, without control characters, invisible ones or marks that turn the text around.
create function private.friend_name(p_name text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_name text := btrim(regexp_replace(regexp_replace(coalesce(p_name, ''), '[\u061C\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]', '', 'g'), '[[:space:][:cntrl:]]+', ' ', 'g'));
begin
  if char_length(v_name) not between 1 and 30 then
    raise exception 'bad_name';
  end if;
  return v_name;
end;
$$;

-- What a phone needs to know: who I am, my friends with their boards, and the requests both ways.
create function private.friend_state(p_me bigint)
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
        jsonb_build_object('id', p.id, 'name', p.name, 'look', p.look, 'since', l.since, 'sharing', p.sharing, 'board', p.board)
        order by lower(p.name), p.id
      )
      from private.friend_links l
      join private.friend_people p on p.id = case when l.asker = me.id then l.asked else l.asker end
      where (l.asker = me.id or l.asked = me.id) and l.since is not null
    ), '[]'::jsonb),
    'asked_me', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'look', p.look, 'at', l.created_at) order by l.created_at desc, p.id)
      from private.friend_links l
      join private.friend_people p on p.id = l.asker
      where l.asked = me.id and l.since is null
    ), '[]'::jsonb),
    'i_asked', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'look', p.look, 'at', l.created_at) order by l.created_at desc, p.id)
      from private.friend_links l
      join private.friend_people p on p.id = l.asked
      where l.asker = me.id and l.since is null
    ), '[]'::jsonb)
  )
  from private.friend_people me
  where me.id = p_me
$$;

revoke all on function private.friend_hash(text) from public, anon, authenticated, service_role;
revoke all on function private.friend_me(text) from public, anon, authenticated, service_role;
revoke all on function private.friend_new_code() from public, anon, authenticated, service_role;
revoke all on function private.friend_full() from public, anon, authenticated, service_role;
revoke all on function private.friend_name(text) from public, anon, authenticated, service_role;
revoke all on function private.friend_state(bigint) from public, anon, authenticated, service_role;

-- ------------------------------------------------------------------ the app calls these
-- They fail with a word as the message: bad_secret, unknown_secret, bad_name, bad_data, full, no_such_code, own_code,
-- too_many, not_sharing.

-- Turn Friends on. Sharing starts off unless the person asked for it. Called again with the same secret (the answer
-- got lost), it's the same person.
create function public.amethyst_friends_join(p_secret text, p_name text, p_look jsonb default '{}', p_sharing boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text := private.friend_hash(p_secret);
  v_name text := private.friend_name(p_name);
  v_id bigint;
begin
  select id into v_id from private.friend_people where secret_hash = v_hash;
  if v_id is null and (
    -- made-up people can't fill the database
    (select count(*) from private.friend_people where created_at > now() - interval '1 day') >= 200
    or (select count(*) from private.friend_people) >= 5000
    or private.friend_full()
  ) then
    raise exception 'full';
  end if;
  while v_id is null loop
    insert into private.friend_people (secret_hash, code, name, look, sharing)
    values (v_hash, private.friend_new_code(), v_name, coalesce(p_look, '{}'), coalesce(p_sharing, false))
    on conflict do nothing
    returning id into v_id;
    if v_id is null then
      -- a code somebody has: another one. Or the same request twice at once: it's there now
      select id into v_id from private.friend_people where secret_hash = v_hash;
    end if;
  end loop;
  return private.friend_state(v_id);
end;
$$;

create function public.amethyst_friends_state(p_secret text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return private.friend_state(private.friend_me(p_secret));
end;
$$;

-- Change my name, avatar or code, or turn sharing on or off (off deletes what was shared). Null leaves it as it is.
create function public.amethyst_friends_edit(
  p_secret text,
  p_name text default null,
  p_look jsonb default null,
  p_sharing boolean default null,
  p_new_code boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me bigint := private.friend_me(p_secret);
begin
  -- first, so an upload on its way (amethyst_friends_share locks this row) is over, or finds it off
  if p_sharing is not null then
    update private.friend_people set sharing = p_sharing, board = case when p_sharing then board end where id = v_me;
    if not p_sharing then
      delete from private.friend_workouts where person = v_me;
    end if;
  end if;
  if p_name is not null then
    update private.friend_people set name = private.friend_name(p_name) where id = v_me;
  end if;
  if p_look is not null then
    update private.friend_people set look = p_look where id = v_me;
  end if;
  if p_new_code then
    for i in 1..5 loop
      begin
        update private.friend_people set code = private.friend_new_code() where id = v_me;
        exit;
      exception when unique_violation then
        null;
      end;
    end loop;
  end if;
  return private.friend_state(v_me);
end;
$$;

-- What I share: the board, new and changed workouts ([{id, start, data}], start in ms) and the ids of deleted ones.
-- p_restart: these instead of everything before. The newest 150 stay. Returns how many there are.
create function public.amethyst_friends_share(
  p_secret text,
  p_board jsonb,
  p_workouts jsonb default '[]',
  p_gone jsonb default '[]',
  p_restart boolean default false
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me bigint := private.friend_me(p_secret);
  v_sharing boolean;
begin
  select sharing into v_sharing from private.friend_people where id = v_me for update;
  if not v_sharing then
    raise exception 'not_sharing';
  end if;
  if jsonb_typeof(p_board) is distinct from 'object'
    or jsonb_typeof(p_workouts) is distinct from 'array' or jsonb_array_length(p_workouts) > 60
    or jsonb_typeof(p_gone) is distinct from 'array' or jsonb_array_length(p_gone) > 1000 then
    raise exception 'bad_data';
  end if;
  if jsonb_array_length(p_workouts) > 0 and private.friend_full() then
    raise exception 'full';
  end if;

  update private.friend_people set board = p_board where id = v_me;
  delete from private.friend_workouts
  where person = v_me and (p_restart or workout in (select jsonb_array_elements_text(p_gone)));
  insert into private.friend_workouts (person, workout, start, data)
  select distinct on (x ->> 'id') v_me, x ->> 'id', to_timestamp((x ->> 'start')::double precision / 1000), x -> 'data'
  from jsonb_array_elements(p_workouts) x
  order by x ->> 'id'
  on conflict (person, workout) do update set start = excluded.start, data = excluded.data;
  delete from private.friend_workouts
  where person = v_me and workout in (
    select workout from private.friend_workouts where person = v_me order by start desc, workout offset 150
  );
  return (select count(*) from private.friend_workouts where person = v_me);
end;
$$;

-- Ask the owner of a code to be friends. If they had already asked me, that makes us friends.
create function public.amethyst_friends_ask(p_secret text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me bigint := private.friend_me(p_secret);
  v_them bigint;
begin
  select id into v_them from private.friend_people where code = p_code;
  if v_them is null then
    raise exception 'no_such_code';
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

-- Say yes to somebody who asked.
create function public.amethyst_friends_accept(p_secret text, p_person bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me bigint := private.friend_me(p_secret);
begin
  update private.friend_links set since = now() where asker = p_person and asked = v_me and since is null;
  return private.friend_state(v_me);
end;
$$;

-- No longer friends; also declines a request, or takes back mine. For both, at once.
create function public.amethyst_friends_remove(p_secret text, p_person bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me bigint := private.friend_me(p_secret);
begin
  delete from private.friend_links
  where (asker = p_person and asked = v_me) or (asker = v_me and asked = p_person);
  return private.friend_state(v_me);
end;
$$;

-- Workouts of my friends, newest first, 40 at a time: everybody's or one person's, before a moment.
create function public.amethyst_friends_feed(p_secret text, p_person bigint default null, p_before timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me bigint := private.friend_me(p_secret);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('person', f.person, 'id', f.workout, 'data', f.data) order by f.start desc, f.person, f.workout)
    from (
      select w.*
      from private.friend_workouts w
      where w.person in (
          select case when l.asker = v_me then l.asked else l.asker end
          from private.friend_links l
          where (l.asker = v_me or l.asked = v_me) and l.since is not null
        )
        and (p_person is null or w.person = p_person)
        and (p_before is null or w.start < p_before)
      order by w.start desc, w.person, w.workout
      limit 40
    ) f
  ), '[]'::jsonb);
end;
$$;

-- Turn Friends off: the person, what they shared and their friendships are deleted.
create function public.amethyst_friends_leave(p_secret text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.friend_people where id = private.friend_me(p_secret);
end;
$$;

-- New functions in public are executable by everyone by default on this project:
-- allow only the browser (anon) to call these.
revoke all on function public.amethyst_friends_join(text, text, jsonb, boolean) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_friends_state(text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_friends_edit(text, text, jsonb, boolean, boolean) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_friends_share(text, jsonb, jsonb, jsonb, boolean) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_friends_ask(text, text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_friends_accept(text, bigint) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_friends_remove(text, bigint) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_friends_feed(text, bigint, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_friends_leave(text) from public, anon, authenticated, service_role;
grant execute on function public.amethyst_friends_join(text, text, jsonb, boolean) to anon;
grant execute on function public.amethyst_friends_state(text) to anon;
grant execute on function public.amethyst_friends_edit(text, text, jsonb, boolean, boolean) to anon;
grant execute on function public.amethyst_friends_share(text, jsonb, jsonb, jsonb, boolean) to anon;
grant execute on function public.amethyst_friends_ask(text, text) to anon;
grant execute on function public.amethyst_friends_accept(text, bigint) to anon;
grant execute on function public.amethyst_friends_remove(text, bigint) to anon;
grant execute on function public.amethyst_friends_feed(text, bigint, timestamptz) to anon;
grant execute on function public.amethyst_friends_leave(text) to anon;

-- ------------------------------------------------------------------ reactions
-- One per person and workout: a word, that the app shows as the avatar of whoever reacts acting it out. Only the
-- workout's owner sees who reacted; the others see their own, because the friends of a friend may not know each other.

create table private.friend_reactions (
  -- whose workout, and which. Not a reference to friend_workouts: sending everything again (p_restart) takes the
  -- workouts out and puts them back, and the reactions have to be there after that
  person bigint not null references private.friend_people (id) on delete cascade,
  workout text not null check (char_length(workout) between 1 and 64),
  -- who reacted
  who bigint not null references private.friend_people (id) on delete cascade,
  kind text not null check (kind ~ '^[a-z]{2,12}$'),
  at timestamptz not null default now(),
  primary key (person, workout, who),
  check (person <> who)
);
create index friend_reactions_newest_idx on private.friend_reactions (person, at desc);
create index friend_reactions_who_idx on private.friend_reactions (who, at desc);

alter table private.friend_reactions enable row level security;
revoke all on private.friend_reactions from public, anon, authenticated, service_role;

-- Sharing turned off: with the workouts go the reactions to them.
create function private.friend_reactions_unshared()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from private.friend_reactions where person = new.id;
  return null;
end;
$$;
create trigger friend_reactions_unshared
after update of sharing on private.friend_people
for each row when (old.sharing and not new.sharing)
execute function private.friend_reactions_unshared();

-- No longer friends: nothing of one stays with the other.
create function private.friend_reactions_unfriended()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from private.friend_reactions
  where (person = old.asker and who = old.asked) or (person = old.asked and who = old.asker);
  return null;
end;
$$;
create trigger friend_reactions_unfriended
after delete on private.friend_links
for each row execute function private.friend_reactions_unfriended();

-- Mine to a friend's workout: a word instead of the one before, or null to take it back. Fails with no_such_workout if
-- it isn't a workout that a friend shares, and with full past 20 MB.
create function public.amethyst_friends_react(p_secret text, p_person bigint, p_workout text, p_kind text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me bigint := private.friend_me(p_secret);
begin
  if p_kind is null then
    delete from private.friend_reactions where person = p_person and workout = p_workout and who = v_me;
    return;
  end if;
  if p_kind !~ '^[a-z]{2,12}$' then
    raise exception 'bad_data';
  end if;
  if not exists (select 1 from private.friend_workouts where person = p_person and workout = p_workout)
    or not exists (
      select 1 from private.friend_links
      where ((asker = v_me and asked = p_person) or (asker = p_person and asked = v_me)) and since is not null
    ) then
    raise exception 'no_such_workout';
  end if;
  -- those to workouts that were deleted a while ago
  delete from private.friend_reactions r
  where r.person = p_person and r.at < now() - interval '30 days'
    and not exists (select 1 from private.friend_workouts w where w.person = r.person and w.workout = r.workout);
  if pg_total_relation_size('private.friend_reactions') > 20 * 1024 * 1024 then
    raise exception 'full';
  end if;
  -- the same one again (the answer got lost) changes nothing
  insert into private.friend_reactions as r (person, workout, who, kind)
  values (p_person, p_workout, v_me, p_kind)
  on conflict (person, workout, who) do update set kind = excluded.kind, at = now() where r.kind <> excluded.kind;
end;
$$;

-- The newest reactions between friends, to workouts that are still shared: to mine with who left them, and those I left.
create function public.amethyst_friends_reactions(p_secret text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me bigint := private.friend_me(p_secret);
begin
  return (
    with pals as (
      select case when l.asker = v_me then l.asked else l.asker end as id
      from private.friend_links l
      where (l.asker = v_me or l.asked = v_me) and l.since is not null
    ),
    to_me as (
      select r.who, r.workout, r.kind, r.at
      from private.friend_reactions r
      join private.friend_workouts w on w.person = r.person and w.workout = r.workout
      where r.person = v_me and r.who in (select id from pals)
      order by r.at desc, r.who, r.workout
      limit 100
    ),
    mine as (
      select r.person, r.workout, r.kind, r.at
      from private.friend_reactions r
      join private.friend_workouts w on w.person = r.person and w.workout = r.workout
      where r.who = v_me and r.person in (select id from pals)
      order by r.at desc, r.person, r.workout
      limit 300
    )
    select jsonb_build_object(
      'to_me', coalesce((select jsonb_agg(to_jsonb(t) order by t.at desc, t.who, t.workout) from to_me t), '[]'::jsonb),
      'mine', coalesce((
        select jsonb_agg(jsonb_build_object('person', m.person, 'workout', m.workout, 'kind', m.kind) order by m.at desc, m.person, m.workout)
        from mine m
      ), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function private.friend_reactions_unshared() from public, anon, authenticated, service_role;
revoke all on function private.friend_reactions_unfriended() from public, anon, authenticated, service_role;
revoke all on function public.amethyst_friends_react(text, bigint, text, text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_friends_reactions(text) from public, anon, authenticated, service_role;
grant execute on function public.amethyst_friends_react(text, bigint, text, text) to anon;
grant execute on function public.amethyst_friends_reactions(text) to anon;

-- ------------------------------------------------------------------ photos
-- A picture in place of the avatar, for whoever wants one. With somebody's code you see their name and avatar, never
-- their photo: only their friends see it, and those they asked to be friends with.

create table private.friend_photos (
  person bigint primary key references private.friend_people (id) on delete cascade,
  -- the app sends a JPEG of 256 px and less than 40 KB
  photo bytea not null check (
    octet_length(photo) between 100 and 40960
    and (substr(photo, 1, 3) = '\xffd8ff'::bytea or (substr(photo, 1, 4) = '\x52494646'::bytea and substr(photo, 9, 4) = '\x57454250'::bytea))
  ),
  -- changes with the picture, so a phone asks for each one only once
  v text not null,
  at timestamptz not null default now()
);

alter table private.friend_photos enable row level security;
revoke all on private.friend_photos from public, anon, authenticated, service_role;

-- Set my photo (in base64), or take it away with null. Fails with bad_data if it isn't a small JPEG or WebP, and with
-- full past 40 MB.
create function public.amethyst_friends_photo(p_secret text, p_photo text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me bigint := private.friend_me(p_secret);
  v_photo bytea;
begin
  if p_photo is null then
    delete from private.friend_photos where person = v_me;
    return;
  end if;
  if octet_length(p_photo) > 56000 or p_photo !~ '^[A-Za-z0-9+/]+={0,2}$' or octet_length(p_photo) % 4 <> 0 then
    raise exception 'bad_data';
  end if;
  if pg_total_relation_size('private.friend_photos') > 40 * 1024 * 1024 then
    raise exception 'full';
  end if;
  v_photo := decode(p_photo, 'base64');
  -- the same one again (the answer got lost) changes nothing
  insert into private.friend_photos as f (person, photo, v)
  values (v_me, v_photo, left(encode(sha256(v_photo), 'hex'), 16))
  on conflict (person) do update set photo = excluded.photo, v = excluded.v, at = now() where f.v <> excluded.v;
exception when check_violation then
  raise exception 'bad_data';
end;
$$;

-- The photos I can see: [{person, v, photo}]. p_have says which ones this phone already has ({person: v}): those come
-- without the picture. So do the ones past the first 30, that come when asked again.
create function public.amethyst_friends_photos(p_secret text, p_have jsonb default '{}')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me bigint := private.friend_me(p_secret);
begin
  return coalesce((
    with pals as (
      select case when l.asker = v_me then l.asked else l.asker end as id
      from private.friend_links l
      where l.asked = v_me or (l.asker = v_me and l.since is not null)
    ),
    seen as (
      select f.person, f.v, coalesce(p_have ->> f.person::text = f.v, false) as here
      from private.friend_photos f
      where f.person in (select id from pals)
    ),
    numbered as (
      select s.*, row_number() over (partition by s.here order by s.person) as n from seen s
    )
    select jsonb_agg(
      jsonb_build_object('person', n.person, 'v', n.v)
        || case
          when n.here or n.n > 30 then '{}'::jsonb
          -- encode() breaks its lines
          else jsonb_build_object('photo', (select replace(encode(f.photo, 'base64'), chr(10), '') from private.friend_photos f where f.person = n.person))
        end
      order by n.person
    )
    from numbered n
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.amethyst_friends_photo(text, text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_friends_photos(text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.amethyst_friends_photo(text, text) to anon;
grant execute on function public.amethyst_friends_photos(text, jsonb) to anon;

-- ------------------------------------------------------------------ who was there
-- The friends somebody trained with, on a workout they share. Whoever is on one is told and gets the workout to copy it,
-- and can take themselves off. The rest of the owner's friends see them by the name and the avatar they chose, never by
-- their photo, and not at all if they aren't sharing.

create table private.friend_tags (
  -- whose workout, and which: like the reactions, not a reference to friend_workouts
  person bigint not null references private.friend_people (id) on delete cascade,
  workout text not null check (char_length(workout) between 1 and 64),
  -- who was there
  who bigint not null references private.friend_people (id) on delete cascade,
  -- they took themselves off. It stays here until the phone of the workout's owner has taken them off too, so that it
  -- doesn't put them back
  off boolean not null default false,
  at timestamptz not null default now(),
  primary key (person, workout, who),
  check (person <> who)
);
create index friend_tags_who_idx on private.friend_tags (who, at desc);

alter table private.friend_tags enable row level security;
revoke all on private.friend_tags from public, anon, authenticated, service_role;

create function private.friend_pals(p_me bigint)
returns setof bigint
language sql
stable
set search_path = ''
as $$
  select case when l.asker = p_me then l.asked else l.asker end
  from private.friend_links l
  where (l.asker = p_me or l.asked = p_me) and l.since is not null
$$;

-- Sharing turned off: with the workouts goes who was there.
create function private.friend_tags_unshared()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from private.friend_tags where person = new.id;
  return null;
end;
$$;
create trigger friend_tags_unshared
after update of sharing on private.friend_people
for each row when (old.sharing and not new.sharing)
execute function private.friend_tags_unshared();

-- No longer friends: neither is on a workout of the other.
create function private.friend_tags_unfriended()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from private.friend_tags
  where (person = old.asker and who = old.asked) or (person = old.asked and who = old.asker);
  return null;
end;
$$;
create trigger friend_tags_unfriended
after delete on private.friend_links
for each row execute function private.friend_tags_unfriended();

-- Who was there, in all the workouts I share: {workout: [person, …]}, instead of what there was. Leaves out who isn't
-- my friend and what I don't share. Fails with full past 10 MB.
create function public.amethyst_friends_tag(p_secret text, p_tags jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me bigint := private.friend_me(p_secret);
  v_sharing boolean;
begin
  select sharing into v_sharing from private.friend_people where id = v_me for update;
  if not v_sharing then
    raise exception 'not_sharing';
  end if;
  if jsonb_typeof(p_tags) is distinct from 'object' or octet_length(p_tags::text) > 60000
    or jsonb_path_exists(p_tags, 'strict $.* ? (@.type() != "array" || @.size() > 10)')
    or jsonb_path_exists(p_tags, 'strict $.*[*] ? (@.type() != "number" || @ < 1 || @ > 9000000000000000 || @.floor() != @)', '{}', true) then
    raise exception 'bad_data';
  end if;
  delete from private.friend_tags t
  where t.person = v_me and not coalesce(p_tags -> t.workout @> to_jsonb(t.who), false);
  if p_tags = '{}' then
    return;
  end if;
  if pg_total_relation_size('private.friend_tags') > 10 * 1024 * 1024 then
    raise exception 'full';
  end if;
  insert into private.friend_tags (person, workout, who)
  select v_me, w.workout, x.who::bigint
  from private.friend_workouts w
  cross join lateral jsonb_array_elements_text(coalesce(p_tags -> w.workout, '[]')) x(who)
  where w.person = v_me and x.who::bigint in (select private.friend_pals(v_me))
  on conflict do nothing;
end;
$$;

-- Take myself off a friend's workout.
create function public.amethyst_friends_untag(p_secret text, p_person bigint, p_workout text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me bigint := private.friend_me(p_secret);
begin
  update private.friend_tags set off = true where person = p_person and workout = p_workout and who = v_me;
end;
$$;

-- What there is to know about who was where, only of workouts that are still shared:
--   me      which of the people below I am
--   to_me   my friends' workouts of the last month that I was at, with everything they have, to copy them
--   theirs  who was at the newest workouts of my friends, [{person, workout, who: [person, …]}]
--   people  the ones in `theirs` that aren't my friends: their name and avatar
--   off     who took themselves off mine
create function public.amethyst_friends_tags(p_secret text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me bigint := private.friend_me(p_secret);
begin
  return (
    with pals as (
      select private.friend_pals(v_me) as id
    ),
    to_me as (
      select t.person, t.workout, t.at, w.data
      from private.friend_tags t
      join private.friend_workouts w on w.person = t.person and w.workout = t.workout
      where t.who = v_me and not t.off and t.at > now() - interval '30 days' and t.person in (select id from pals)
      order by t.at desc, t.person, t.workout
      limit 10
    ),
    theirs as (
      select t.person, t.workout, w.start, jsonb_agg(t.who order by t.at, t.who) as who
      from private.friend_tags t
      join private.friend_workouts w on w.person = t.person and w.workout = t.workout
      join private.friend_people p on p.id = t.who
      where t.person in (select id from pals) and not t.off and (p.sharing or t.who = v_me)
      group by t.person, t.workout, w.start
      order by w.start desc, t.person, t.workout
      limit 300
    )
    select jsonb_build_object(
      'me', v_me,
      'to_me', coalesce((
        select jsonb_agg(jsonb_build_object('person', m.person, 'id', m.workout, 'at', m.at, 'data', m.data) order by m.at desc, m.person, m.workout)
        from to_me m
      ), '[]'::jsonb),
      'theirs', coalesce((
        select jsonb_agg(jsonb_build_object('person', h.person, 'workout', h.workout, 'who', h.who) order by h.start desc, h.person, h.workout)
        from theirs h
      ), '[]'::jsonb),
      'people', coalesce((
        select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'look', p.look) order by p.id)
        from private.friend_people p
        where p.id <> v_me and p.id not in (select id from pals)
          and p.id in (select x::bigint from theirs h, jsonb_array_elements_text(h.who) x)
      ), '[]'::jsonb),
      'off', coalesce((
        select jsonb_agg(jsonb_build_object('workout', t.workout, 'who', t.who) order by t.at, t.workout, t.who)
        from private.friend_tags t
        where t.person = v_me and t.off
      ), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function private.friend_pals(bigint) from public, anon, authenticated, service_role;
revoke all on function private.friend_tags_unshared() from public, anon, authenticated, service_role;
revoke all on function private.friend_tags_unfriended() from public, anon, authenticated, service_role;
revoke all on function public.amethyst_friends_tag(text, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_friends_untag(text, bigint, text) from public, anon, authenticated, service_role;
revoke all on function public.amethyst_friends_tags(text) from public, anon, authenticated, service_role;
grant execute on function public.amethyst_friends_tag(text, jsonb) to anon;
grant execute on function public.amethyst_friends_untag(text, bigint, text) to anon;
grant execute on function public.amethyst_friends_tags(text) to anon;
