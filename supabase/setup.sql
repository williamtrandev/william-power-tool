-- William Tool · accounts + shared command library
-- Run once in Supabase → SQL Editor. Safe to re-run (idempotent).
--
-- Access model
--   * People sign in with Google. Anyone can sign up, but a new account is "pending" and cannot use the app
--     until an admin approves it (in the app: tab "Thành viên").
--   * Approved members read every shared command and may add their own; they can only
--     edit / delete commands they created. Admins can edit every shared command.
--   * A command marked private is visible to its owner only (admins included).
--   * All rules are enforced by Row Level Security, so they hold even if someone
--     calls the REST API directly with the public anon key.
--
-- First admin: sign up in the app, then run
--   update public.app_members set status = 'approved', role = 'admin' where email = 'ten@congty.vn';

-- ── members ───────────────────────────────────────────────────────────────────

create table if not exists public.app_members (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  email        text not null,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'blocked')),
  role         text not null default 'member' check (role in ('member', 'admin')),
  requested_at timestamptz not null default now(),
  decided_by   text,
  decided_at   timestamptz
);

-- name / photo from the Google profile, shown on the members page
alter table public.app_members add column if not exists full_name text;
alter table public.app_members add column if not exists avatar_url text;
-- dev / QC, for the monthly OKR of the Build tab (see "builds" at the end); set by admins
alter table public.app_members add column if not exists team_role text;
alter table public.app_members drop constraint if exists app_members_team_role_check;
alter table public.app_members add constraint app_members_team_role_check check (team_role is null or team_role in ('dev', 'qc'));

create or replace function public.current_email() returns text
  language sql stable
  as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

create or replace function public.is_member() returns boolean
  language sql stable security definer set search_path = public
  as $$ select exists (select 1 from public.app_members where user_id = auth.uid() and status = 'approved') $$;

create or replace function public.is_app_admin() returns boolean
  language sql stable security definer set search_path = public
  as $$ select exists (select 1 from public.app_members where user_id = auth.uid() and status = 'approved' and role = 'admin') $$;

-- every new account starts as a pending request
create or replace function public.handle_new_user() returns trigger
  language plpgsql security definer set search_path = public
  as $$
begin
  insert into public.app_members (user_id, email, full_name, avatar_url)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture')
  )
  on conflict (user_id) do update
    set full_name  = coalesce(excluded.full_name, public.app_members.full_name),
        avatar_url = coalesce(excluded.avatar_url, public.app_members.avatar_url);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
-- refresh name / photo when the profile changes (e.g. first Google sign-in of an email account)
drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated after update of raw_user_meta_data on auth.users for each row execute function public.handle_new_user();

-- accounts that existed before this script ran
insert into public.app_members (user_id, email, full_name, avatar_url)
  select id, lower(email),
         coalesce(raw_user_meta_data ->> 'full_name', raw_user_meta_data ->> 'name'),
         coalesce(raw_user_meta_data ->> 'avatar_url', raw_user_meta_data ->> 'picture')
    from auth.users where email is not null
  on conflict (user_id) do update
    set full_name  = coalesce(excluded.full_name, public.app_members.full_name),
        avatar_url = coalesce(excluded.avatar_url, public.app_members.avatar_url);

-- safety net if the trigger did not run for some account
create or replace function public.request_access() returns void
  language sql security definer set search_path = public
  as $$ insert into public.app_members (user_id, email) select auth.uid(), public.current_email() where auth.uid() is not null on conflict (user_id) do nothing $$;

-- admins approve / block / promote other accounts (never their own)
create or replace function public.set_member(target uuid, new_status text, new_role text) returns void
  language plpgsql security definer set search_path = public
  as $$
begin
  if not public.is_app_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if target = auth.uid() then raise exception 'cannot change your own account' using errcode = '42501'; end if;
  update public.app_members
     set status = new_status, role = new_role, decided_by = public.current_email(), decided_at = now()
   where user_id = target;
end $$;

-- ── commands ──────────────────────────────────────────────────────────────────

create table if not exists public.commands (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 1 and 200),
  kind        text not null check (kind in ('shell', 'sql', 'note')),
  category    text not null default 'Chung' check (char_length(category) between 1 and 60),
  tags        text[] not null default '{}',
  description text not null default '' check (char_length(description) <= 4000),
  body        text not null check (char_length(body) between 1 and 20000),
  uses        integer not null default 0,
  owner_id    uuid default auth.uid(),
  created_by  text,
  updated_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- 'note' (links, test accounts…) was added later: widen the check on existing databases
alter table public.commands drop constraint if exists commands_kind_check;
alter table public.commands add constraint commands_kind_check check (kind in ('shell', 'sql', 'note'));

-- private commands: only the owner can see them — not other members, not app admins
alter table public.commands add column if not exists is_private boolean not null default false;

create index if not exists commands_category_idx on public.commands (category);
create index if not exists commands_uses_idx on public.commands (uses desc);

create table if not exists public.command_history (
  id          bigserial primary key,
  command_id  uuid not null,
  action      text not null check (action in ('insert', 'update', 'delete')),
  data        jsonb not null,
  changed_by  text,
  changed_at  timestamptz not null default now()
);

create index if not exists command_history_cmd_idx on public.command_history (command_id, changed_at desc);

-- stamp owner / author / time (clients cannot spoof them) and keep a history row for every change
create or replace function public.commands_audit() returns trigger
  language plpgsql security definer set search_path = public
  as $$
begin
  if tg_op = 'INSERT' then
    new.owner_id := auth.uid();
    new.created_by := public.current_email();
    new.updated_by := new.created_by;
    new.created_at := now();
    new.updated_at := now();
    new.uses := 0;
    insert into public.command_history (command_id, action, data, changed_by) values (new.id, 'insert', to_jsonb(new), new.created_by);
    return new;
  elsif tg_op = 'UPDATE' then
    -- a usage bump is not an edit
    if (to_jsonb(new) - 'uses' - 'updated_at') = (to_jsonb(old) - 'uses' - 'updated_at') then
      return new;
    end if;
    new.owner_id := old.owner_id;
    -- an admin editing someone else's command must not be able to hide it from its owner's team
    if new.is_private and not old.is_private and new.owner_id is distinct from auth.uid() then
      raise exception 'only the owner can make a command private' using errcode = '42501';
    end if;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.updated_by := public.current_email();
    new.updated_at := now();
    insert into public.command_history (command_id, action, data, changed_by) values (old.id, 'update', to_jsonb(old), new.updated_by);
    return new;
  else
    insert into public.command_history (command_id, action, data, changed_by) values (old.id, 'delete', to_jsonb(old), public.current_email());
    return old;
  end if;
end $$;

drop trigger if exists commands_audit_ins on public.commands;
drop trigger if exists commands_audit_upd on public.commands;
drop trigger if exists commands_audit_del on public.commands;
create trigger commands_audit_ins before insert on public.commands for each row execute function public.commands_audit();
create trigger commands_audit_upd before update on public.commands for each row execute function public.commands_audit();
create trigger commands_audit_del after delete on public.commands for each row execute function public.commands_audit();

-- members count a use (copy) without needing write access to the row
create or replace function public.bump_command_use(cid uuid) returns void
  language sql security definer set search_path = public
  as $$ update public.commands set uses = uses + 1
         where id = cid and public.is_member() and (not is_private or owner_id = auth.uid()) $$;

-- history follows the command's visibility (also for versions saved before it became private)
create or replace function public.history_visible(cid uuid, d jsonb) returns boolean
  language sql stable security definer set search_path = public
  as $$
    select case
      when exists (select 1 from public.commands where id = cid)
        then exists (select 1 from public.commands where id = cid and (not is_private or owner_id = auth.uid()))
      else coalesce((d ->> 'is_private')::boolean, false) = false or (d ->> 'owner_id')::uuid = auth.uid()
    end
  $$;

-- ── row level security ────────────────────────────────────────────────────────

alter table public.app_members enable row level security;
alter table public.commands enable row level security;
alter table public.command_history enable row level security;

drop policy if exists members_read on public.app_members;
create policy members_read on public.app_members for select to authenticated using (user_id = auth.uid() or public.is_app_admin());
-- (no write policies: rows are created by the trigger and changed through set_member only)

drop policy if exists commands_read on public.commands;
drop policy if exists commands_insert on public.commands;
drop policy if exists commands_update on public.commands;
drop policy if exists commands_delete on public.commands;
create policy commands_read   on public.commands for select to authenticated
  using (public.is_member() and (not is_private or owner_id = auth.uid()));
create policy commands_insert on public.commands for insert to authenticated with check (public.is_member());
-- owners edit their own; admins edit everyone's shared commands, never someone's private ones
create policy commands_update on public.commands for update to authenticated
  using (public.is_member() and (owner_id = auth.uid() or (public.is_app_admin() and not is_private)))
  with check (public.is_member() and (owner_id = auth.uid() or (public.is_app_admin() and not is_private)));
create policy commands_delete on public.commands for delete to authenticated
  using (public.is_member() and (owner_id = auth.uid() or (public.is_app_admin() and not is_private)));

drop policy if exists history_read on public.command_history;
create policy history_read on public.command_history for select to authenticated
  using (public.is_member() and public.history_visible(command_id, data));

-- nothing for anonymous visitors
revoke all on public.app_members, public.commands, public.command_history from anon;
revoke execute on function public.bump_command_use(uuid), public.set_member(uuid, text, text), public.request_access() from anon, public;
grant select on public.app_members, public.command_history to authenticated;
grant select, insert, update, delete on public.commands to authenticated;
revoke execute on function public.history_visible(uuid, jsonb) from anon, public;
grant execute on function public.history_visible(uuid, jsonb) to authenticated;
grant execute on function public.bump_command_use(uuid), public.set_member(uuid, text, text), public.request_access(), public.is_member(), public.is_app_admin() to authenticated;

-- ── shared accounts (login + password + OTP) ──────────────────────────────────
-- One row per account of some system: link, username, note, and optionally a password and a
-- TOTP secret. Any member can add one; its owner (and admins, unless it is private) manage it.
-- Shared with the whole team, selected members, or nobody else (private: owner only, admins
-- included). Password and secret live in a table nobody can read through the API — not
-- members, not app admins. Members get them through functions that check access and log
-- every request: acct_password() returns the password, acct_code() computes the current OTP
-- in the database so the TOTP secret never reaches a browser after it has been added.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.team_accounts (
  id            uuid primary key default gen_random_uuid(),
  system        text not null default '' check (char_length(system) <= 100),
  username      text not null check (char_length(username) between 1 and 200),
  url           text not null default '' check (char_length(url) <= 2000),
  note          text not null default '' check (char_length(note) <= 2000),
  password      text check (char_length(password) <= 500),
  otp_secret    text,
  otp_algorithm text not null default 'SHA1' check (otp_algorithm in ('SHA1', 'SHA256', 'SHA512')),
  otp_digits    integer not null default 6 check (otp_digits in (6, 7, 8)),
  otp_period    integer not null default 30 check (otp_period between 10 and 300),
  everyone      boolean not null default true,
  created_by    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- who may use an account when everyone = false
create table if not exists public.team_account_access (
  account_id uuid not null references public.team_accounts (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  primary key (account_id, user_id)
);

create table if not exists public.team_account_log (
  id         bigserial primary key,
  account_id uuid,
  account    text not null,
  action     text not null check (action in ('code', 'copy', 'password', 'create', 'update', 'delete', 'offline')),
  user_email text,
  at         timestamptz not null default now()
);
create index if not exists team_account_log_at_idx on public.team_account_log (at desc);

-- added later: who owns an account (members can add their own) and owner-only accounts
alter table public.team_accounts add column if not exists owner_id uuid references auth.users (id) on delete set null;
alter table public.team_accounts add column if not exists is_private boolean not null default false;
update public.team_accounts a set owner_id = m.user_id
  from public.app_members m where a.owner_id is null and m.email = a.created_by;
-- added later: environment within a system (Dev, UAT, Prod…), and logging copied OTP codes
alter table public.team_accounts add column if not exists env text not null default '' check (char_length(env) <= 40);
alter table public.team_account_log drop constraint if exists team_account_log_action_check;
alter table public.team_account_log add constraint team_account_log_action_check
  check (action in ('code', 'copy', 'password', 'create', 'update', 'delete', 'offline'));
create index if not exists team_account_log_recent_idx on public.team_account_log (account_id, user_email, action, at desc);
-- added later: SSO login links carry long query strings, 500 characters was too short
alter table public.team_accounts drop constraint if exists team_accounts_url_check;
alter table public.team_accounts add constraint team_accounts_url_check check (char_length(url) <= 2000);

alter table public.team_accounts enable row level security;
alter table public.team_account_access enable row level security;
alter table public.team_account_log enable row level security;
-- no policies at all: every read and write goes through the functions below
revoke all on public.team_accounts, public.team_account_access, public.team_account_log from anon, authenticated;

create or replace function public.base32_decode(s text) returns bytea
  language plpgsql immutable
  as $$
declare
  alphabet constant text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  clean text := upper(regexp_replace(s, '[\s=-]', '', 'g'));
  buf bigint := 0;
  bits int := 0;
  idx int;
  out bytea := ''::bytea;
begin
  if clean = '' then raise exception 'invalid base32 secret'; end if;
  for i in 1 .. length(clean) loop
    idx := strpos(alphabet, substr(clean, i, 1)) - 1;
    if idx < 0 then raise exception 'invalid base32 secret'; end if;
    buf := (buf << 5) | idx;
    bits := bits + 5;
    if bits >= 8 then
      bits := bits - 8;
      out := out || set_byte('\x00'::bytea, 0, ((buf >> bits) & 255)::int);
      buf := buf & ((1::bigint << bits) - 1);
    end if;
  end loop;
  return out;
end $$;

-- RFC 6238 time-based one-time password
create or replace function public.totp(secret text, alg text, digits int, period int, at timestamptz) returns text
  language plpgsql stable
  as $$
declare
  counter bigint := floor(extract(epoch from at) / period)::bigint;
  msg bytea := '\x0000000000000000'::bytea;
  h bytea;
  off int;
  bin bigint;
begin
  for i in 0 .. 7 loop
    msg := set_byte(msg, 7 - i, ((counter >> (8 * i)) & 255)::int);
  end loop;
  h := extensions.hmac(msg, public.base32_decode(secret), lower(alg));
  off := get_byte(h, length(h) - 1) & 15;
  bin := ((get_byte(h, off) & 127)::bigint << 24) | (get_byte(h, off + 1)::bigint << 16)
       | (get_byte(h, off + 2)::bigint << 8) | get_byte(h, off + 3);
  return lpad((bin % power(10, digits)::bigint)::text, digits, '0');
end $$;

-- private: owner only. Otherwise the owner, admins, and the team or the selected members.
create or replace function public.can_use_account(aid uuid) returns boolean
  language sql stable security definer set search_path = public
  as $$
    select public.is_member() and exists (
      select 1 from public.team_accounts a
       where a.id = aid
         and (a.owner_id = auth.uid()
              or (not a.is_private and (public.is_app_admin() or a.everyone
                  or exists (select 1 from public.team_account_access x where x.account_id = a.id and x.user_id = auth.uid())))))
  $$;

-- edit / delete / see who has access: the owner, or an admin for anything not private
create or replace function public.can_manage_account(aid uuid) returns boolean
  language sql stable security definer set search_path = public
  as $$
    select public.is_member() and exists (
      select 1 from public.team_accounts a
       where a.id = aid and (a.owner_id = auth.uid() or (public.is_app_admin() and not a.is_private)))
  $$;

create or replace function public.account_name(a public.team_accounts) returns text
  language sql immutable
  as $$ select concat_ws(' · ', nullif(a.system, ''), nullif(a.env, ''), a.username) $$;

-- approved members, so anyone sharing an account can pick who gets it, and dev / QC for a build
-- (dropped first: it once returned fewer columns, and a function cannot change its columns in place)
drop function if exists public.member_directory();
create or replace function public.member_directory()
  returns table (user_id uuid, email text, full_name text, avatar_url text, team_role text)
  language sql stable security definer set search_path = public
  as $$
    select m.user_id, m.email, m.full_name, m.avatar_url, m.team_role from public.app_members m
     where public.is_member() and m.status = 'approved'
     order by lower(coalesce(m.full_name, m.email))
  $$;

-- accounts this user may use: everything except the password and the OTP secret
drop function if exists public.acct_list();
create or replace function public.acct_list()
  returns table (id uuid, system text, env text, username text, url text, note text, has_password boolean, has_otp boolean,
                 otp_digits int, otp_period int, everyone boolean, is_private boolean, owner_id uuid, can_manage boolean,
                 created_by text, updated_at timestamptz)
  language sql stable security definer set search_path = public
  as $$
    select a.id, a.system, a.env, a.username, a.url, a.note, a.password is not null, a.otp_secret is not null,
           a.otp_digits, a.otp_period, a.everyone, a.is_private, a.owner_id, public.can_manage_account(a.id),
           a.created_by, a.updated_at
      from public.team_accounts a
     where public.can_use_account(a.id)
     order by lower(a.system), lower(a.env), lower(a.username)
  $$;

-- the password; logged
create or replace function public.acct_password(aid uuid) returns text
  language plpgsql security definer set search_path = public
  as $$
declare a public.team_accounts;
begin
  if not public.can_use_account(aid) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into a from public.team_accounts where id = aid;
  if a.password is null then raise exception 'no password stored'; end if;
  insert into public.team_account_log (account_id, account, action, user_email) values (a.id, public.account_name(a), 'password', public.current_email());
  return a.password;
end $$;

-- the current OTP (and the next one, so a code about to expire is not a problem); logged
create or replace function public.acct_code(aid uuid)
  returns table (code text, next_code text, remaining int, period int)
  language plpgsql security definer set search_path = public
  as $$
declare
  a public.team_accounts;
  now_ts timestamptz := clock_timestamp();
begin
  if not public.can_use_account(aid) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into a from public.team_accounts where team_accounts.id = aid;
  if a.otp_secret is null then raise exception 'no otp stored'; end if;
  insert into public.team_account_log (account_id, account, action, user_email) values (a.id, public.account_name(a), 'code', public.current_email());
  return query select
    public.totp(a.otp_secret, a.otp_algorithm, a.otp_digits, a.otp_period, now_ts),
    public.totp(a.otp_secret, a.otp_algorithm, a.otp_digits, a.otp_period, now_ts + make_interval(secs => a.otp_period)),
    (a.otp_period - (floor(extract(epoch from now_ts))::bigint % a.otp_period))::int,
    a.otp_period;
end $$;

-- current and next OTP of several accounts at once, for codes shown without a click. Seeing a
-- code is logged at most once an hour per person and account; copying one is always logged.
create or replace function public.acct_codes(ids uuid[])
  returns table (id uuid, code text, next_code text, remaining int, period int)
  language plpgsql security definer set search_path = public
  as $$
declare
  a public.team_accounts;
  now_ts timestamptz := clock_timestamp();
  me text := public.current_email();
begin
  if not public.is_member() then raise exception 'not allowed' using errcode = '42501'; end if;
  for a in select * from public.team_accounts t where t.id = any(ids[1:200]) and t.otp_secret is not null loop
    continue when not public.can_use_account(a.id);
    if not exists (select 1 from public.team_account_log l
                    where l.account_id = a.id and l.user_email = me and l.action = 'code' and l.at > now_ts - interval '1 hour') then
      insert into public.team_account_log (account_id, account, action, user_email) values (a.id, public.account_name(a), 'code', me);
    end if;
    id := a.id;
    code := public.totp(a.otp_secret, a.otp_algorithm, a.otp_digits, a.otp_period, now_ts);
    next_code := public.totp(a.otp_secret, a.otp_algorithm, a.otp_digits, a.otp_period, now_ts + make_interval(secs => a.otp_period));
    remaining := (a.otp_period - (floor(extract(epoch from now_ts))::bigint % a.otp_period))::int;
    period := a.otp_period;
    return next;
  end loop;
end $$;

-- the codes of the next hours (at most 4) of several accounts, so the app and the extension can still put in an
-- OTP while the server cannot be reached (a VPN blocking it). Never the secret: what is handed out stops working
-- when the window ends. Logged at most once an hour per person and account.
create or replace function public.acct_codes_ahead(ids uuid[], hours int default 4)
  returns table (id uuid, start_step bigint, period int, codes text[])
  language plpgsql security definer set search_path = public
  as $$
declare
  a public.team_accounts;
  now_ts timestamptz := clock_timestamp();
  me text := public.current_email();
  n int;
begin
  if not public.is_member() then raise exception 'not allowed' using errcode = '42501'; end if;
  for a in select * from public.team_accounts t where t.id = any(ids[1:100]) and t.otp_secret is not null loop
    continue when not public.can_use_account(a.id);
    if not exists (select 1 from public.team_account_log l
                    where l.account_id = a.id and l.user_email = me and l.action = 'offline' and l.at > now_ts - interval '1 hour') then
      insert into public.team_account_log (account_id, account, action, user_email) values (a.id, public.account_name(a), 'offline', me);
    end if;
    id := a.id;
    period := a.otp_period;
    start_step := floor(extract(epoch from now_ts))::bigint / a.otp_period;
    n := least(greatest(hours, 1), 4) * 3600 / a.otp_period;
    select array_agg(public.totp(a.otp_secret, a.otp_algorithm, a.otp_digits, a.otp_period, to_timestamp((start_step + i) * a.otp_period)) order by i)
      into codes from generate_series(0, n - 1) i;
    return next;
  end loop;
end $$;

-- a member copied an OTP code
create or replace function public.acct_copied(aid uuid) returns void
  language plpgsql security definer set search_path = public
  as $$
declare a public.team_accounts;
begin
  if not public.can_use_account(aid) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into a from public.team_accounts where id = aid;
  insert into public.team_account_log (account_id, account, action, user_email) values (a.id, public.account_name(a), 'copy', public.current_email());
end $$;

-- add (any member) or edit (owner / admin). p_password / p_otp_secret: null keeps the stored
-- value, '' removes it. Only the owner can make an account private.
drop function if exists public.acct_save(uuid, text, text, text, text, text, text, text, int, int, boolean, uuid[]);
drop function if exists public.acct_save(uuid, text, text, text, text, text, text, text, int, int, boolean, uuid[], boolean);
create or replace function public.acct_save(
  aid uuid, p_system text, p_env text, p_username text, p_url text, p_note text, p_password text,
  p_otp_secret text, p_otp_algorithm text, p_otp_digits int, p_otp_period int,
  p_everyone boolean, p_members uuid[], p_private boolean
) returns uuid
  language plpgsql security definer set search_path = public
  as $$
declare
  rid uuid := aid;
  sec text := case when p_otp_secret is null then null else upper(regexp_replace(p_otp_secret, '[\s=-]', '', 'g')) end;
  priv boolean := coalesce(p_private, false);
  a public.team_accounts;
begin
  if not public.is_member() then raise exception 'not allowed' using errcode = '42501'; end if;
  if sec <> '' then perform public.base32_decode(sec); end if; -- validates
  if rid is null then
    insert into public.team_accounts (system, env, username, url, note, password, otp_secret, otp_algorithm, otp_digits, otp_period,
                                      everyone, is_private, owner_id, created_by)
      values (coalesce(p_system, ''), coalesce(p_env, ''), p_username, coalesce(p_url, ''), coalesce(p_note, ''), nullif(p_password, ''), nullif(sec, ''),
              coalesce(p_otp_algorithm, 'SHA1'), coalesce(p_otp_digits, 6), coalesce(p_otp_period, 30),
              coalesce(p_everyone, true) and not priv, priv, auth.uid(), public.current_email())
      returning * into a;
    rid := a.id;
  else
    if not public.can_manage_account(rid) then raise exception 'not allowed' using errcode = '42501'; end if;
    select * into a from public.team_accounts where id = rid;
    if priv and not a.is_private and a.owner_id is distinct from auth.uid() then
      raise exception 'only the owner can make an account private' using errcode = '42501';
    end if;
    update public.team_accounts set
      system = coalesce(p_system, ''), env = coalesce(p_env, ''), username = p_username, url = coalesce(p_url, ''), note = coalesce(p_note, ''),
      password = case when p_password is null then password else nullif(p_password, '') end,
      otp_secret = case when sec is null then otp_secret else nullif(sec, '') end,
      otp_algorithm = coalesce(p_otp_algorithm, otp_algorithm), otp_digits = coalesce(p_otp_digits, otp_digits),
      otp_period = coalesce(p_otp_period, otp_period),
      everyone = coalesce(p_everyone, everyone) and not priv, is_private = priv, updated_at = now()
    where id = rid
    returning * into a;
  end if;
  delete from public.team_account_access where account_id = rid;
  if not a.everyone and not a.is_private and p_members is not null then
    insert into public.team_account_access (account_id, user_id) select rid, unnest(p_members) on conflict do nothing;
  end if;
  insert into public.team_account_log (account_id, account, action, user_email)
    values (rid, public.account_name(a), case when aid is null then 'create' else 'update' end, public.current_email());
  return rid;
end $$;

create or replace function public.acct_delete(aid uuid) returns void
  language plpgsql security definer set search_path = public
  as $$
declare a public.team_accounts;
begin
  if not public.can_manage_account(aid) then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from public.team_accounts where id = aid returning * into a;
  if found then
    insert into public.team_account_log (account_id, account, action, user_email) values (aid, public.account_name(a), 'delete', public.current_email());
  end if;
end $$;

-- who has access to an account (when shared with selected members)
create or replace function public.acct_members(aid uuid) returns setof uuid
  language plpgsql stable security definer set search_path = public
  as $$
begin
  if not public.can_manage_account(aid) then raise exception 'not allowed' using errcode = '42501'; end if;
  return query select user_id from public.team_account_access where account_id = aid;
end $$;

-- recent activity: admins see everything except private accounts; others see the accounts they own
create or replace function public.acct_activity(max_rows int default 200)
  returns table (id bigint, account_id uuid, account text, action text, user_email text, at timestamptz)
  language plpgsql stable security definer set search_path = public
  as $$
begin
  if not public.is_member() then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
    select l.id, l.account_id, l.account, l.action, l.user_email, l.at
      from public.team_account_log l
      left join public.team_accounts a on a.id = l.account_id
     where (a.id is not null and (a.owner_id = auth.uid() or (public.is_app_admin() and not a.is_private)))
        or (a.id is null and public.is_app_admin())
     order by l.at desc
     limit least(max_rows, 1000);
end $$;

revoke execute on function public.acct_list(), public.acct_password(uuid), public.acct_code(uuid),
  public.acct_save(uuid, text, text, text, text, text, text, text, text, int, int, boolean, uuid[], boolean),
  public.acct_codes(uuid[]), public.acct_codes_ahead(uuid[], int), public.acct_copied(uuid),
  public.acct_delete(uuid), public.acct_members(uuid), public.acct_activity(int), public.member_directory(),
  public.can_use_account(uuid), public.can_manage_account(uuid),
  public.totp(text, text, int, int, timestamptz), public.base32_decode(text) from anon, public;
grant execute on function public.acct_list(), public.acct_password(uuid), public.acct_code(uuid),
  public.acct_save(uuid, text, text, text, text, text, text, text, text, int, int, boolean, uuid[], boolean),
  public.acct_codes(uuid[]), public.acct_codes_ahead(uuid[], int), public.acct_copied(uuid),
  public.acct_delete(uuid), public.acct_members(uuid), public.acct_activity(int), public.member_directory() to authenticated;

-- ── overtime log ──────────────────────────────────────────────────────────────
--   * ot_people is the team's OT roster, separate from sign-in accounts: anyone can be listed, even
--     without an account, under the name the team uses (not the Google profile name).
--   * The whole tab is shared by the team: every approved member sees everyone's hours, adds people to the
--     roster and logs / fixes OT for anyone, including people without an account. Only admins delete
--     someone from the roster (and only while they have no OT logged).
--   * One OT row per person per day per group: hours + what they did. A day can have several groups
--     ("LIVE gencode" and "Dựng RL") and one person can log hours in each; '' is no group.
--   * periods optionally says when and what, as JSON: [{"start":"17:30","end":"19:30","what":"Golive hệ thống A"}];
--     the app works the hours and the note ("17h30 - 19h30: Golive hệ thống A") out from it.
--   * Every add / edit / delete of an OT row lands in ot_log (who, when, before → after), visible to all.
--   * ot_days held a shared title per day before groups existed; the titles were moved into the groups (see the
--     end of this section) and the app no longer reads or writes it. Kept so nothing is lost.

create table if not exists public.ot_people (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 60),
  full_name  text not null default '' check (char_length(full_name) <= 120),
  email      text check (email is null or email = lower(btrim(email))),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists ot_people_email_key on public.ot_people (email) where email is not null;

create table if not exists public.ot_entries (
  id         uuid primary key default gen_random_uuid(),
  person_id  uuid references public.ot_people (id) on delete restrict,
  work_date  date not null,
  hours      numeric(4, 2) not null check (hours > 0 and hours <= 24),
  note       text not null default '' check (char_length(note) <= 2000),
  updated_by text,
  updated_at timestamptz not null default now()
);

-- earlier versions keyed OT by sign-in account: move those rows onto roster people
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ot_entries' and column_name = 'user_id') then
    insert into public.ot_people (name, full_name, email)
      select distinct on (m.email) coalesce(substring(btrim(m.full_name) from '(\S+)$'), split_part(m.email, '@', 1)), coalesce(m.full_name, ''), m.email
        from public.ot_entries e join public.app_members m on m.user_id = e.user_id
      on conflict do nothing;
    alter table public.ot_entries add column if not exists person_id uuid references public.ot_people (id) on delete restrict;
    update public.ot_entries e set person_id = p.id
      from public.app_members m join public.ot_people p on p.email = m.email
     where m.user_id = e.user_id and e.person_id is null;
    alter table public.ot_entries drop column user_id;
  end if;
end $$;
alter table public.ot_entries alter column person_id set not null;
alter table public.ot_entries add column if not exists task text not null default '' check (char_length(task) <= 80);
alter table public.ot_entries add column if not exists periods text not null default '' check (char_length(periods) <= 4000);
alter table public.ot_entries drop constraint if exists ot_entries_person_day_key;
alter table public.ot_entries drop constraint if exists ot_entries_person_day_task_key;
alter table public.ot_entries add constraint ot_entries_person_day_task_key unique (person_id, work_date, task);
create index if not exists ot_entries_date_idx on public.ot_entries (work_date);

create table if not exists public.ot_days (
  work_date  date primary key,
  label      text not null check (char_length(label) between 1 and 80),
  updated_by text,
  updated_at timestamptz not null default now()
);

create or replace function public.ot_touch() returns trigger
  language plpgsql
  as $$
begin
  new.updated_by := public.current_email();
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists ot_entries_touch on public.ot_entries;
create trigger ot_entries_touch before insert or update on public.ot_entries for each row execute function public.ot_touch();
drop trigger if exists ot_days_touch on public.ot_days;
create trigger ot_days_touch before insert or update on public.ot_days for each row execute function public.ot_touch();

alter table public.ot_people enable row level security;
alter table public.ot_entries enable row level security;
alter table public.ot_days enable row level security;

drop policy if exists ot_people_read on public.ot_people;
drop policy if exists ot_people_insert on public.ot_people;
drop policy if exists ot_people_update on public.ot_people;
drop policy if exists ot_people_delete on public.ot_people;
create policy ot_people_read   on public.ot_people for select to authenticated using (public.is_member());
create policy ot_people_insert on public.ot_people for insert to authenticated with check (public.is_member());
create policy ot_people_update on public.ot_people for update to authenticated using (public.is_member()) with check (public.is_member());
create policy ot_people_delete on public.ot_people for delete to authenticated using (public.is_app_admin());

drop policy if exists ot_read on public.ot_entries;
drop policy if exists ot_insert on public.ot_entries;
drop policy if exists ot_update on public.ot_entries;
drop policy if exists ot_delete on public.ot_entries;
create policy ot_read   on public.ot_entries for select to authenticated using (public.is_member());
create policy ot_insert on public.ot_entries for insert to authenticated with check (public.is_member());
create policy ot_update on public.ot_entries for update to authenticated using (public.is_member()) with check (public.is_member());
create policy ot_delete on public.ot_entries for delete to authenticated using (public.is_member());
-- earlier versions limited members to their own rows through this helper
drop function if exists public.ot_is_mine(uuid);

drop policy if exists ot_days_read on public.ot_days;
drop policy if exists ot_days_write on public.ot_days;
create policy ot_days_read  on public.ot_days for select to authenticated using (public.is_member());
create policy ot_days_write on public.ot_days for all to authenticated using (public.is_member()) with check (public.is_member());

-- change history: every add / edit / delete of an OT row, written by a trigger so nobody can skip or
-- forge it, readable by every member. Names and old values are copied in, so a row stays readable after
-- the entry or the person is gone.
create table if not exists public.ot_log (
  id              bigint generated always as identity primary key,
  at              timestamptz not null default now(),
  actor           text,
  action          text not null check (action in ('insert', 'update', 'delete')),
  person_id       uuid,
  person_name     text,
  work_date       date,
  hours           numeric(4, 2),
  note            text,
  old_person_name text,
  old_work_date   date,
  old_hours       numeric(4, 2),
  old_note        text
);
alter table public.ot_log add column if not exists task text;
alter table public.ot_log add column if not exists old_task text;
alter table public.ot_log add column if not exists periods text;
alter table public.ot_log add column if not exists old_periods text;
create index if not exists ot_log_at_idx on public.ot_log (at desc);
create index if not exists ot_log_date_idx on public.ot_log (work_date);

create or replace function public.ot_audit() returns trigger
  language plpgsql security definer set search_path = public
  as $$
declare
  who text := public.current_email();
  name_new text;
  name_old text;
begin
  if tg_op <> 'INSERT' then select name into name_old from public.ot_people where id = old.person_id; end if;
  if tg_op <> 'DELETE' then select name into name_new from public.ot_people where id = new.person_id; end if;
  if tg_op = 'INSERT' then
    insert into public.ot_log (actor, action, person_id, person_name, work_date, task, hours, note, periods)
    values (who, 'insert', new.person_id, name_new, new.work_date, new.task, new.hours, new.note, new.periods);
  elsif tg_op = 'DELETE' then
    insert into public.ot_log (actor, action, person_id, person_name, work_date, task, old_hours, old_note, old_periods)
    values (who, 'delete', old.person_id, name_old, old.work_date, old.task, old.hours, old.note, old.periods);
  elsif (new.person_id, new.work_date, new.task, new.hours, new.note, new.periods) is distinct from (old.person_id, old.work_date, old.task, old.hours, old.note, old.periods) then
    insert into public.ot_log (actor, action, person_id, person_name, work_date, task, hours, note, periods, old_person_name, old_work_date, old_task, old_hours, old_note, old_periods)
    values (who, 'update', new.person_id, name_new, new.work_date, new.task, new.hours, new.note, new.periods,
            case when new.person_id is distinct from old.person_id then name_old end,
            case when new.work_date is distinct from old.work_date then old.work_date end,
            case when new.task is distinct from old.task then old.task end,
            old.hours, old.note, old.periods);
  end if;
  return null;
end $$;

drop trigger if exists ot_entries_audit on public.ot_entries;
create trigger ot_entries_audit after insert or update or delete on public.ot_entries for each row execute function public.ot_audit();

alter table public.ot_log enable row level security;
drop policy if exists ot_log_read on public.ot_log;
create policy ot_log_read on public.ot_log for select to authenticated using (public.is_member());
-- no write policies: only the trigger writes, and nobody edits or deletes history

revoke all on public.ot_people, public.ot_entries, public.ot_days from anon;
revoke all on public.ot_log from anon, authenticated;
grant select on public.ot_log to authenticated;
revoke execute on function public.ot_audit() from anon, public, authenticated;
grant select, insert, update, delete on public.ot_people, public.ot_entries, public.ot_days to authenticated;

-- day titles became groups: a row without a group takes its day's old title, unless that person already has a
-- row in a group of that name that day. Safe to re-run: ot_days no longer changes.
update public.ot_entries e set task = d.label
  from public.ot_days d
 where e.work_date = d.work_date and e.task = ''
   and not exists (select 1 from public.ot_entries x where x.person_id = e.person_id and x.work_date = e.work_date and x.task = d.label);

-- ── accounts: show the OTP QR again ──────────────────────────────────────────
-- the OTP secret, to scan it into another authenticator app: whoever may edit the account only (they could replace
-- it anyway); every look is logged as 'qr'
alter table public.team_account_log drop constraint if exists team_account_log_action_check;
alter table public.team_account_log add constraint team_account_log_action_check
  check (action in ('code', 'copy', 'password', 'create', 'update', 'delete', 'offline', 'qr'));

create or replace function public.acct_otp(aid uuid)
  returns table (system text, env text, username text, secret text, algorithm text, digits int, period int)
  language plpgsql security definer set search_path = public
  as $$
declare a public.team_accounts;
begin
  if not public.can_manage_account(aid) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into a from public.team_accounts t where t.id = aid;
  if a.otp_secret is null then raise exception 'no otp stored'; end if;
  insert into public.team_account_log (account_id, account, action, user_email) values (a.id, public.account_name(a), 'qr', public.current_email());
  return query select a.system, a.env, a.username, a.otp_secret, a.otp_algorithm, a.otp_digits, a.otp_period;
end $$;

revoke execute on function public.acct_otp(uuid) from anon, public;
grant execute on function public.acct_otp(uuid) to authenticated;

-- ── builds: monthly OKR ──────────────────────────────────────────────────────
-- Access model
--   * Every member has a team role (app_members.team_role, dev or QC), set by an admin in the "Thành viên" tab —
--     admins set their own too. member_directory() returns it so anyone can pick people for a build.
--   * A build is a version shipped on a day, with the QC who tested it and its features, each with the devs who
--     built it. At the end of the month devs report their features and QC their builds.
--   * Shared by the team like OT: every approved member reads, adds and edits builds; only admins delete them.

create or replace function public.set_team_role(target uuid, new_role text) returns void
  language plpgsql security definer set search_path = public
  as $$
begin
  if not public.is_app_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.app_members set team_role = new_role where user_id = target;
end $$;

create table if not exists public.builds (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 120),
  build_date date not null,
  note       text not null default '' check (char_length(note) <= 2000),
  -- user ids of the QC who tested it
  qc         uuid[] not null default '{}',
  -- [{"title": "Đăng nhập OTP", "devs": ["<user id>"]}]
  features   jsonb not null default '[]' check (jsonb_typeof(features) = 'array'),
  updated_by text,
  updated_at timestamptz not null default now()
);
create index if not exists builds_date_idx on public.builds (build_date);

drop trigger if exists builds_touch on public.builds;
create trigger builds_touch before insert or update on public.builds for each row execute function public.ot_touch();

alter table public.builds enable row level security;
drop policy if exists builds_read on public.builds;
drop policy if exists builds_insert on public.builds;
drop policy if exists builds_update on public.builds;
drop policy if exists builds_delete on public.builds;
create policy builds_read   on public.builds for select to authenticated using (public.is_member());
create policy builds_insert on public.builds for insert to authenticated with check (public.is_member());
create policy builds_update on public.builds for update to authenticated using (public.is_member()) with check (public.is_member());
create policy builds_delete on public.builds for delete to authenticated using (public.is_app_admin());

revoke all on public.builds from anon;
grant select, insert, update, delete on public.builds to authenticated;
revoke execute on function public.set_team_role(uuid, text) from anon, public;
grant execute on function public.set_team_role(uuid, text) to authenticated;

-- ── builds: systems and report patterns ──────────────────────────────────────
--   * A build names its system ("SBB"), so the OKR groups features by system. Builds from before it have ''
--     and are grouped by their name without the version.
--   * okr_templates holds the report pattern of each role (dev / QC), shared by the team: every member reads it,
--     only admins change it. An empty pattern means the app's default.
alter table public.builds add column if not exists system text not null default '' check (char_length(system) <= 60);

create table if not exists public.okr_templates (
  role       text primary key check (role in ('dev', 'qc')),
  body       text not null default '' check (char_length(body) <= 4000),
  updated_by text,
  updated_at timestamptz not null default now()
);
drop trigger if exists okr_templates_touch on public.okr_templates;
create trigger okr_templates_touch before insert or update on public.okr_templates for each row execute function public.ot_touch();

alter table public.okr_templates enable row level security;
drop policy if exists okr_templates_read on public.okr_templates;
drop policy if exists okr_templates_write on public.okr_templates;
create policy okr_templates_read  on public.okr_templates for select to authenticated using (public.is_member());
create policy okr_templates_write on public.okr_templates for all to authenticated using (public.is_app_admin()) with check (public.is_app_admin());

revoke all on public.okr_templates from anon;
grant select, insert, update, delete on public.okr_templates to authenticated;
