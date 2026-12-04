-- 강사 로그인 통행증(토큰), 화면 잠그기, 접속한 곳(IP)별 틀린 횟수 잠금
alter table public.admin_fail add column if not exists ip text;
create index if not exists admin_fail_ip_at on public.admin_fail(ip, at);

create table if not exists public.admin_tokens (
  token uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '12 hours'
);
alter table public.admin_tokens enable row level security;

-- 지금 요청을 보낸 곳의 IP (못 찾으면 'none')
create or replace function public._req_ip() returns text
language plpgsql stable set search_path = public as $$
declare h json; v text;
begin
  begin h := current_setting('request.headers', true)::json; exception when others then h := null; end;
  if h is null then return 'none'; end if;
  v := coalesce(h->>'cf-connecting-ip', h->>'x-real-ip', split_part(coalesce(h->>'x-forwarded-for',''), ',', 1));
  v := trim(coalesce(v, ''));
  return case when v = '' then 'none' else left(v, 64) end;
end $$;

-- 진짜 PIN 확인 (IP별 10분에 10번 틀리면 그 IP만 10분 잠금)
create or replace function public._pin_real(p_pin text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare h text; v_ip text := _req_ip(); fails int;
begin
  select count(*) into fails from admin_fail where admin_fail.ip = v_ip and at > now() - interval '10 minutes';
  if fails >= 10 then raise exception 'too_many_attempts'; end if;
  select pin_hash into h from admin_config where id = 1;
  if h is null then return false; end if;
  if crypt(coalesce(p_pin,''), h) = h then return true; end if;
  insert into admin_fail(ip) values (v_ip);
  delete from admin_fail where at < now() - interval '1 day';
  return false;
end $$;

-- 유효한 통행증만 통과 (기존 관리 함수들이 모두 이걸 써요).
-- PIN 자체는 admin_login 에서만 받아요. 다른 함수는 오류로 끝나면 틀린 기록이 지워지므로 PIN을 받지 않아요.
create or replace function public._pin_ok(p_pin text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_pin ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    delete from admin_tokens where expires_at < now();
    return exists(select 1 from admin_tokens where token = p_pin::uuid and expires_at > now());
  end if;
  return false;
end $$;

create or replace function public.admin_login(p_pin text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare t uuid;
begin
  if not _pin_real(p_pin) then return null; end if;  -- 오류를 내면 틀린 기록이 지워져요
  insert into admin_tokens default values returning token into t;
  return t::text;
end $$;

create or replace function public.admin_logout(p_token text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if p_token ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    delete from admin_tokens where token = p_token::uuid;
  end if;
  return true;
end $$;

-- PIN 바꾸기는 진짜 PIN으로만. 바꾸면 모든 기기의 통행증이 끊겨요
create or replace function public.admin_change_pin(p_pin text, p_new text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  if length(coalesce(p_new,'')) < 6 then raise exception 'pin_too_short'; end if;
  if not _pin_real(p_pin) then return false; end if;
  if length(coalesce(p_new,'')) < 6 then raise exception 'pin_too_short'; end if;
  update admin_config set pin_hash = crypt(p_new, gen_salt('bf')) where id = 1;
  delete from admin_tokens;
  return true;
end $$;

create or replace function public.admin_setup(p_pin text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  if exists(select 1 from admin_config) then raise exception 'already_set'; end if;
  if length(coalesce(p_pin,'')) < 6 then raise exception 'pin_too_short'; end if;
  insert into admin_config(id, pin_hash) values (1, crypt(p_pin, gen_salt('bf')));
  return true;
end $$;

revoke all on function public._pin_real(text), public._req_ip() from anon, authenticated, public;
grant execute on function public.admin_login(text), public.admin_logout(text) to anon, authenticated;
