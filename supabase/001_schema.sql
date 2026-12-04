-- quiz-live 1단계 스키마
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.admin_config (
  id int primary key default 1 check (id = 1),
  pin_hash text not null,
  created_at timestamptz default now()
);
create table if not exists public.admin_fail (
  id bigint generated always as identity primary key,
  at timestamptz default now()
);
create table if not exists public.quiz_sets (
  id uuid primary key default gen_random_uuid(),
  title text not null default '새 퀴즈',
  questions jsonb not null default '[]'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  pin text not null,
  host_token uuid not null default gen_random_uuid(),
  set_title text,
  questions jsonb not null,
  settings jsonb not null default '{}'::jsonb,
  status text not null default 'lobby',
  current_idx int not null default -1,
  q_started_at timestamptz,
  locked boolean not null default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists rooms_pin_idx on public.rooms(pin) where status <> 'ended';
create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  secret uuid not null default gen_random_uuid(),
  nickname text not null,
  team int,
  score int not null default 0,
  correct_count int not null default 0,
  created_at timestamptz default now()
);
create index if not exists players_room_idx on public.players(room_id);
create table if not exists public.answers (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  q_idx int not null,
  payload jsonb not null,
  correct boolean,
  points int not null default 0,
  elapsed_ms int,
  created_at timestamptz default now(),
  unique (player_id, q_idx)
);
create index if not exists answers_room_q_idx on public.answers(room_id, q_idx);

alter table public.admin_config enable row level security;
alter table public.admin_fail enable row level security;
alter table public.quiz_sets enable row level security;
alter table public.rooms enable row level security;
alter table public.players enable row level security;
alter table public.answers enable row level security;
-- 정책 없음: 모든 접근은 아래 함수로만

-------------------------------------------------- 강사 PIN
create or replace function public._pin_ok(p_pin text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare h text; fails int;
begin
  select count(*) into fails from admin_fail where at > now() - interval '10 minutes';
  if fails >= 30 then raise exception 'too_many_attempts'; end if;
  select pin_hash into h from admin_config where id = 1;
  if h is null then return false; end if;
  if crypt(coalesce(p_pin,''), h) = h then return true; end if;
  insert into admin_fail default values;
  delete from admin_fail where at < now() - interval '1 day';
  return false;
end $$;

create or replace function public.admin_status() returns json
language sql security definer set search_path = public as $$
  select json_build_object('has_pin', exists(select 1 from admin_config));
$$;

create or replace function public.admin_setup(p_pin text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  if exists(select 1 from admin_config) then raise exception 'already_set'; end if;
  if length(coalesce(p_pin,'')) < 4 then raise exception 'pin_too_short'; end if;
  insert into admin_config(id, pin_hash) values (1, crypt(p_pin, gen_salt('bf')));
  return true;
end $$;

create or replace function public.admin_check(p_pin text) returns boolean
language sql security definer set search_path = public as $$ select _pin_ok(p_pin); $$;

create or replace function public.admin_change_pin(p_pin text, p_new text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  if length(coalesce(p_new,'')) < 4 then raise exception 'pin_too_short'; end if;
  update admin_config set pin_hash = crypt(p_new, gen_salt('bf')) where id = 1;
  return true;
end $$;

-------------------------------------------------- 퀴즈 세트
create or replace function public.admin_list_sets(p_pin text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  return coalesce((select json_agg(json_build_object('id', id, 'title', title,
      'count', jsonb_array_length(questions), 'updated_at', updated_at) order by updated_at desc)
    from quiz_sets), '[]'::json);
end $$;

create or replace function public.admin_get_set(p_pin text, p_id uuid) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  return (select row_to_json(s) from (select id, title, questions from quiz_sets where id = p_id) s);
end $$;

create or replace function public.admin_save_set(p_pin text, p_id uuid, p_title text, p_questions jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  if jsonb_typeof(p_questions) <> 'array' then raise exception 'bad_questions'; end if;
  if jsonb_array_length(p_questions) > 200 then raise exception 'too_many_questions'; end if;
  if p_id is null then
    insert into quiz_sets(title, questions) values (left(coalesce(nullif(p_title,''),'새 퀴즈'),100), p_questions) returning id into v_id;
  else
    update quiz_sets set title = left(coalesce(nullif(p_title,''),'새 퀴즈'),100), questions = p_questions, updated_at = now()
      where id = p_id returning id into v_id;
    if v_id is null then raise exception 'not_found'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.admin_delete_set(p_pin text, p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  delete from quiz_sets where id = p_id;
  return true;
end $$;

create or replace function public.admin_duplicate_set(p_pin text, p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  insert into quiz_sets(title, questions)
    select left(title || ' (복사본)', 100), questions from quiz_sets where id = p_id returning id into v_id;
  return v_id;
end $$;

-------------------------------------------------- 방
create or replace function public.host_create_room(p_pin text, p_set_id uuid, p_settings jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare v_pin text; v_room rooms; s quiz_sets; tries int := 0;
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  select * into s from quiz_sets where id = p_set_id;
  if s.id is null then raise exception 'not_found'; end if;
  if jsonb_array_length(s.questions) = 0 then raise exception 'empty_set'; end if;
  -- 오래된 방 정리
  delete from rooms where created_at < now() - interval '3 days';
  update rooms set status = 'ended' where status <> 'ended' and updated_at < now() - interval '12 hours';
  loop
    v_pin := lpad((floor(random()*900000)+100000)::int::text, 6, '0');
    exit when not exists(select 1 from rooms where pin = v_pin and status <> 'ended');
    tries := tries + 1; if tries > 50 then raise exception 'pin_fail'; end if;
  end loop;
  insert into rooms(pin, set_title, questions, settings)
    values (v_pin, s.title, s.questions, coalesce(p_settings,'{}'::jsonb)) returning * into v_room;
  return json_build_object('room_id', v_room.id, 'room_pin', v_room.pin, 'host_token', v_room.host_token);
end $$;

-- 학생에게 보낼 공개 문제(정답 제외)
create or replace function public._public_q(r rooms) returns jsonb
language plpgsql stable set search_path = public as $$
declare q jsonb;
begin
  if r.current_idx < 0 or r.current_idx >= jsonb_array_length(r.questions) then return null; end if;
  q := r.questions -> r.current_idx;
  return jsonb_build_object(
    'idx', r.current_idx, 'total', jsonb_array_length(r.questions),
    'type', q->>'type', 'text', q->>'text', 'image', q->>'image',
    'choices', coalesce(q->'choices','[]'::jsonb),
    'time', coalesce((q->>'time')::int, 0), 'double', coalesce((q->>'double')::boolean,false),
    'multi', jsonb_array_length(coalesce(q->'correct','[]'::jsonb)) > 1);
end $$;

create or replace function public._room_stats(r rooms) returns jsonb
language plpgsql stable set search_path = public as $$
declare q jsonb; t text; res jsonb;
begin
  if r.current_idx < 0 then return null; end if;
  q := r.questions -> r.current_idx; t := q->>'type';
  if t in ('mc','ox','poll') then
    select coalesce(jsonb_agg(c order by i), '[]'::jsonb) into res from (
      select i, (select count(*) from answers a where a.room_id = r.id and a.q_idx = r.current_idx
                  and (a.payload->'choice') @> to_jsonb(i)) c
      from generate_series(0, greatest(jsonb_array_length(coalesce(q->'choices','[]'::jsonb))-1,0)) i) x;
    return jsonb_build_object('counts', res);
  elsif t = 'scale' then
    select jsonb_build_object(
      'counts', (select jsonb_agg((select count(*) from answers a where a.room_id=r.id and a.q_idx=r.current_idx and (a.payload->>'value')::int = v) order by v) from generate_series(1,5) v),
      'avg', (select round(avg((payload->>'value')::numeric),2) from answers where room_id=r.id and q_idx=r.current_idx)) into res;
    return res;
  else
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'text', a.payload->>'text', 'nick', p.nickname) order by a.id), '[]'::jsonb)
      into res from answers a join players p on p.id = a.player_id where a.room_id = r.id and a.q_idx = r.current_idx;
    return jsonb_build_object('texts', res);
  end if;
end $$;

create or replace function public.host_state(p_token uuid) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms; ans int;
begin
  select * into r from rooms where host_token = p_token;
  if r.id is null then raise exception 'not_found'; end if;
  select count(*) into ans from answers where room_id = r.id and q_idx = r.current_idx;
  return json_build_object(
    'room', json_build_object('id', r.id, 'pin', r.pin, 'status', r.status, 'current_idx', r.current_idx,
        'q_started_at', r.q_started_at, 'locked', r.locked, 'settings', r.settings, 'set_title', r.set_title,
        'total', jsonb_array_length(r.questions)),
    'questions', r.questions,
    'now', now(),
    'players', coalesce((select json_agg(json_build_object('id', id, 'nickname', nickname, 'team', team,
        'score', score, 'correct', correct_count) order by score desc, created_at) from players where room_id = r.id), '[]'::json),
    'answered', ans,
    'answered_ids', coalesce((select json_agg(player_id) from answers where room_id = r.id and q_idx = r.current_idx), '[]'::json),
    'stats', case when r.status in ('reveal','leaderboard','question') then _room_stats(r) else null end);
end $$;

create or replace function public.host_action(p_token uuid, p_action text, p_arg jsonb default '{}'::jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms; n int;
begin
  select * into r from rooms where host_token = p_token for update;
  if r.id is null then raise exception 'not_found'; end if;
  n := jsonb_array_length(r.questions);
  if p_action = 'goto' then
    -- 특정 문제 시작 (arg.idx)
    update rooms set current_idx = (p_arg->>'idx')::int, status = 'question', q_started_at = now(), updated_at = now() where id = r.id;
  elsif p_action = 'next' then
    if r.current_idx + 1 >= n then
      update rooms set status = 'ended', updated_at = now() where id = r.id;
    else
      update rooms set current_idx = r.current_idx + 1, status = 'question', q_started_at = now(), updated_at = now() where id = r.id;
    end if;
  elsif p_action in ('reveal','leaderboard','ended','lobby') then
    update rooms set status = p_action, updated_at = now() where id = r.id;
  elsif p_action = 'lock' then
    update rooms set locked = coalesce((p_arg->>'locked')::boolean, not r.locked), updated_at = now() where id = r.id;
  elsif p_action = 'kick' then
    delete from players where id = (p_arg->>'player_id')::uuid and room_id = r.id;
  elsif p_action = 'settings' then
    update rooms set settings = r.settings || coalesce(p_arg,'{}'::jsonb), updated_at = now() where id = r.id;
  elsif p_action = 'hide_text' then
    delete from answers where id = (p_arg->>'answer_id')::bigint and room_id = r.id;
  else
    raise exception 'bad_action';
  end if;
  return host_state(p_token);
end $$;

-------------------------------------------------- 참가자
create or replace function public.room_info(p_room_pin text) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where pin = p_room_pin and status <> 'ended' order by created_at desc limit 1;
  if r.id is null then return null; end if;
  return json_build_object('room_id', r.id, 'status', r.status, 'locked', r.locked,
    'team_mode', coalesce((r.settings->>'team_mode')::boolean,false),
    'team_count', coalesce((r.settings->>'team_count')::int,2),
    'team_pick', coalesce(r.settings->>'team_pick','auto'),
    'theme', r.settings->'theme', 'set_title', r.set_title);
end $$;

create or replace function public.join_room(p_room_pin text, p_nickname text, p_team int default null) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms; nick text; base text; k int := 1; pc int; tc int; v_team int; p players; maxp int;
begin
  select * into r from rooms where pin = p_room_pin and status <> 'ended' order by created_at desc limit 1 for update;
  if r.id is null then raise exception 'no_room'; end if;
  if r.locked then raise exception 'locked'; end if;
  maxp := coalesce((r.settings->>'max_players')::int, 190);
  select count(*) into pc from players where room_id = r.id;
  if pc >= maxp then raise exception 'full'; end if;
  base := left(regexp_replace(trim(coalesce(p_nickname,'')), '\s+', ' ', 'g'), 12);
  if base = '' then raise exception 'no_name'; end if;
  nick := base;
  while exists(select 1 from players where room_id = r.id and nickname = nick) loop
    k := k + 1; nick := left(base, 10) || k;
  end loop;
  if coalesce((r.settings->>'team_mode')::boolean,false) then
    tc := greatest(2, least(coalesce((r.settings->>'team_count')::int,2), 8));
    if p_team is not null and coalesce(r.settings->>'team_pick','auto') = 'choose' and p_team between 0 and tc-1 then
      v_team := p_team;
    else
      select t into v_team from generate_series(0, tc-1) t
        order by (select count(*) from players where room_id = r.id and team = t), random() limit 1;
    end if;
  end if;
  insert into players(room_id, nickname, team) values (r.id, nick, v_team) returning * into p;
  return json_build_object('player_id', p.id, 'secret', p.secret, 'nickname', p.nickname, 'team', p.team, 'room_id', r.id);
end $$;

create or replace function public.player_state(p_player uuid, p_secret uuid) returns json
language plpgsql security definer set search_path = public as $$
declare p players; r rooms; a answers; rk int; tot int; teams json;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then return json_build_object('gone', true); end if;
  select * into r from rooms where id = p.room_id;
  select * into a from answers where player_id = p.id and q_idx = r.current_idx;
  select count(*) + 1 into rk from players where room_id = r.id and score > p.score;
  select count(*) into tot from players where room_id = r.id;
  if coalesce((r.settings->>'team_mode')::boolean,false) and r.status in ('leaderboard','ended') then
    select json_agg(x order by x.avg desc) into teams from (
      select team, round(avg(score))::int as avg, count(*) as n from players where room_id = r.id group by team) x;
  end if;
  return json_build_object(
    'now', now(),
    'room', json_build_object('status', r.status, 'current_idx', r.current_idx, 'q_started_at', r.q_started_at,
       'theme', r.settings->'theme', 'team_mode', coalesce((r.settings->>'team_mode')::boolean,false), 'set_title', r.set_title),
    'q', case when r.status in ('question','reveal','leaderboard') then _public_q(r) else null end,
    'correct', case when r.status in ('reveal','leaderboard') then (r.questions -> r.current_idx -> 'correct') else null end,
    'me', json_build_object('nickname', p.nickname, 'team', p.team, 'score', p.score, 'rank', rk, 'total', tot, 'correct_count', p.correct_count),
    'answer', case when a.id is null then null else json_build_object('payload', a.payload,
        'correct', case when r.status in ('reveal','leaderboard','ended') then a.correct else null end,
        'points', case when r.status in ('reveal','leaderboard','ended') then a.points else null end) end,
    'teams', teams);
end $$;

create or replace function public.submit_answer(p_player uuid, p_secret uuid, p_idx int, p_payload jsonb, p_client_ms int) returns json
language plpgsql security definer set search_path = public as $$
declare p players; r rooms; q jsonb; t text; lim int; server_ms int; el int; ok boolean := null; pts int := 0;
        corr jsonb; ch jsonb; txt text; v int;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then raise exception 'gone'; end if;
  select * into r from rooms where id = p.room_id;
  if r.status <> 'question' or r.current_idx <> p_idx then raise exception 'closed'; end if;
  q := r.questions -> p_idx; t := q->>'type'; lim := coalesce((q->>'time')::int, 0);
  server_ms := (extract(epoch from (now() - r.q_started_at)) * 1000)::int;
  if lim > 0 and server_ms > lim * 1000 + 2500 then raise exception 'late'; end if;
  el := least(greatest(coalesce(p_client_ms, server_ms), server_ms - 4000, 0), server_ms);
  if lim > 0 then el := least(el, lim * 1000); end if;

  if t in ('mc','ox','poll') then
    ch := p_payload->'choice';
    if jsonb_typeof(ch) <> 'array' or jsonb_array_length(ch) = 0 then raise exception 'bad_payload'; end if;
    p_payload := jsonb_build_object('choice', ch);
    if t <> 'poll' then
      corr := coalesce(q->'correct','[]'::jsonb);
      ok := (ch @> corr) and (corr @> ch);
      if ok then
        if lim > 0 then pts := round(1000 * (1 - (el::numeric / (lim * 1000)) / 2));
        else pts := round(1000 * (1 - least(el, 30000)::numeric / 60000)); end if;
        if coalesce((q->>'double')::boolean,false) then pts := pts * 2; end if;
      end if;
    end if;
  elsif t = 'scale' then
    v := (p_payload->>'value')::int;
    if v is null or v < 1 or v > 5 then raise exception 'bad_payload'; end if;
    p_payload := jsonb_build_object('value', v);
  else
    txt := left(trim(coalesce(p_payload->>'text','')), case when t = 'wordcloud' then 20 else 200 end);
    if txt = '' then raise exception 'bad_payload'; end if;
    p_payload := jsonb_build_object('text', txt);
  end if;

  begin
    insert into answers(room_id, player_id, q_idx, payload, correct, points, elapsed_ms)
      values (r.id, p.id, p_idx, p_payload, ok, pts, el);
  exception when unique_violation then raise exception 'already';
  end;
  if pts > 0 or ok then
    update players set score = score + pts, correct_count = correct_count + case when ok then 1 else 0 end where id = p.id;
  end if;
  return json_build_object('ok', true);
end $$;

-------------------------------------------------- 권한
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function public.admin_status(), public.admin_setup(text), public.admin_check(text),
  public.admin_change_pin(text,text), public.admin_list_sets(text), public.admin_get_set(text,uuid),
  public.admin_save_set(text,uuid,text,jsonb), public.admin_delete_set(text,uuid), public.admin_duplicate_set(text,uuid),
  public.host_create_room(text,uuid,jsonb), public.host_state(uuid), public.host_action(uuid,text,jsonb),
  public.room_info(text), public.join_room(text,text,int), public.player_state(uuid,uuid),
  public.submit_answer(uuid,uuid,int,jsonb,int), public.keep_alive()
  to anon, authenticated;

-------------------------------------------------- 이미지 저장소
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('quiz-images', 'quiz-images', true, 3145728, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update set public = true, file_size_limit = 3145728,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif'];

drop policy if exists "quiz images upload" on storage.objects;
create policy "quiz images upload" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'quiz-images');
