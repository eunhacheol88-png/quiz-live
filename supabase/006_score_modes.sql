-- 점수 방식(기본, 2배, 연습), 진행 중 점수 반영 켜고 끄기, 외치기 강사 점수, 보물 쟁탈전
alter table public.players add column if not exists stars int not null default 0;

create table if not exists public.bonus (
  id bigserial primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  q_idx int not null, points int not null, created_at timestamptz not null default now());
alter table public.bonus enable row level security;

create table if not exists public.treasure_log (
  id bigserial primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  q_idx int not null, kind text not null, delta int not null default 0,
  target uuid, target_delta int not null default 0, created_at timestamptz not null default now());
alter table public.treasure_log enable row level security;
create unique index if not exists treasure_one_pick on public.treasure_log(player_id, q_idx) where kind <> 'bonus';

-- 문제 점수 방식: normal, double, practice
create or replace function public._q_score(q jsonb) returns text
language sql immutable as $$
  select case when q->>'score' in ('normal','double','practice') then q->>'score'
              when coalesce((q->>'double')::boolean,false) then 'double' else 'normal' end $$;

-- 이 문제 점수가 지금 반영되는지 (진행 중 강사가 바꾼 값이 우선)
create or replace function public._scored(r rooms, p_idx int) returns boolean
language plpgsql stable set search_path = public as $$
declare ov text;
begin
  ov := r.settings->'score_override'->>(p_idx::text);
  if ov is not null then return ov::boolean; end if;
  return _q_score(r.questions -> p_idx) <> 'practice';
end $$;

create or replace function public._recalc(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where id = p_room;
  update players pl set
    score = coalesce((select sum(a.points) from answers a where a.player_id = pl.id and _scored(r, a.q_idx)), 0)
          + coalesce((select sum(b.points) from bonus b where b.player_id = pl.id and _scored(r, b.q_idx)), 0),
    correct_count = coalesce((select count(*) from answers a where a.player_id = pl.id and a.correct and _scored(r, a.q_idx)), 0)
  where pl.room_id = r.id;
end $$;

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
    'time', coalesce((q->>'time')::int, 0), 'double', _q_score(q) = 'double',
    'scored', _scored(r, r.current_idx),
    'multi', jsonb_array_length(coalesce(q->'correct','[]'::jsonb)) > 1);
end $$;

-- 연습 문제 하나 앞에 넣기
create or replace function public.host_create_room(p_pin text, p_set_id uuid, p_settings jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare v_pin text; v_room rooms; s quiz_sets; tries int := 0; qs jsonb;
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  select * into s from quiz_sets where id = p_set_id;
  if s.id is null then raise exception 'not_found'; end if;
  if jsonb_array_length(s.questions) = 0 then raise exception 'empty_set'; end if;
  qs := s.questions;
  if coalesce((p_settings->>'warmup')::boolean, false) then
    qs := jsonb_build_array(jsonb_build_object('type','ox','text','(연습) 휴대폰에서 O를 눌러 보세요','image','',
      'choices', jsonb_build_array('O','X'), 'correct', jsonb_build_array(0), 'time', 20, 'score','practice', 'rank', false,
      'explanation','이렇게 누르면 답이 제출돼요. 연습 문제라 점수에는 들어가지 않아요.')) || qs;
  end if;
  delete from rooms where created_at < now() - interval '3 days';
  update rooms set status = 'ended' where status <> 'ended' and updated_at < now() - interval '12 hours';
  loop
    v_pin := lpad((floor(random()*900000)+100000)::int::text, 6, '0');
    exit when not exists(select 1 from rooms where pin = v_pin and status <> 'ended');
    tries := tries + 1; if tries > 50 then raise exception 'pin_fail'; end if;
  end loop;
  insert into rooms(pin, set_title, questions, settings)
    values (v_pin, s.title, qs, coalesce(p_settings,'{}'::jsonb)) returning * into v_room;
  return json_build_object('room_id', v_room.id, 'room_pin', v_room.pin, 'host_token', v_room.host_token);
end $$;

create or replace function public.submit_answer(p_player uuid, p_secret uuid, p_idx integer, p_payload jsonb, p_client_ms integer) returns json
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
        if _q_score(q) = 'double' then pts := pts * 2; end if;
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
  if (pts > 0 or ok) and _scored(r, p_idx) then
    update players set score = score + pts, correct_count = correct_count + case when ok then 1 else 0 end where id = p.id;
  end if;
  return json_build_object('ok', true);
end $$;

-- ---------- 보물 쟁탈전 ----------
create or replace function public._treasure_feed(r rooms) returns json
language sql stable set search_path = public as $$
  select coalesce(json_agg(x order by x.id desc), '[]'::json) from (
    select t.id, t.kind, t.delta, t.target_delta, p.nickname as who, tp.nickname as target
    from treasure_log t join players p on p.id = t.player_id left join players tp on tp.id = t.target
    where t.room_id = r.id and t.kind in ('gain','double','steal','swap','none','bonus')
    order by t.id desc limit 8) x $$;

create or replace function public.treasure_open(p_player uuid, p_secret uuid) returns json
language plpgsql security definer set search_path = public as $$
declare p players; r rooms; a answers; roll int; v_kind text; d int := 0; attack boolean; others int; tl treasure_log;
begin
  select * into p from players where id = p_player and secret = p_secret for update;
  if p.id is null then raise exception 'gone'; end if;
  select * into r from rooms where id = p.room_id;
  if coalesce(r.settings->>'mode','classic') <> 'treasure' then raise exception 'closed'; end if;
  if r.status not in ('reveal','leaderboard') then raise exception 'closed'; end if;
  select * into a from answers where player_id = p.id and q_idx = r.current_idx;
  if a.id is null or not coalesce(a.correct,false) or not _scored(r, r.current_idx) then raise exception 'closed'; end if;
  select * into tl from treasure_log where player_id = p.id and q_idx = r.current_idx and treasure_log.kind <> 'bonus';
  if tl.id is not null then
    if tl.kind like '%\_pending' then
      return json_build_object('kind', replace(tl.kind, '_pending', ''), 'pending', true, 'stars', p.stars,
        'targets', coalesce((select json_agg(json_build_object('id', id, 'nickname', nickname, 'avatar', avatar, 'stars', stars) order by stars desc)
                             from players where room_id = r.id and id <> p.id), '[]'::json));
    end if;
    return json_build_object('kind', tl.kind, 'delta', tl.delta, 'stars', p.stars, 'again', true);
  end if;
  attack := coalesce((r.settings->>'attack')::boolean, true);
  select count(*) into others from players where room_id = r.id and id <> p.id;
  roll := floor(random()*100)::int;
  if roll < 32 then v_kind := 'gain'; d := 10 + floor(random()*31)::int;          -- 10~40
  elsif roll < 57 then v_kind := 'gain'; d := 50 + floor(random()*51)::int;      -- 50~100
  elsif roll < 69 then v_kind := 'double';
  elsif roll < 82 then v_kind := 'steal';
  elsif roll < 90 then v_kind := 'swap';
  else v_kind := 'none'; end if;
  if v_kind in ('steal','swap') and (not attack or others = 0) then v_kind := 'gain'; d := 40 + floor(random()*41)::int; end if;
  if v_kind = 'double' then d := greatest(p.stars, 30); end if;
  if v_kind in ('steal','swap') then
    insert into treasure_log(room_id, player_id, q_idx, kind) values (r.id, p.id, r.current_idx, v_kind || '_pending');
    return json_build_object('kind', v_kind, 'pending', true, 'stars', p.stars,
      'targets', coalesce((select json_agg(json_build_object('id', id, 'nickname', nickname, 'avatar', avatar, 'stars', stars) order by stars desc)
                           from players where room_id = r.id and id <> p.id), '[]'::json));
  end if;
  insert into treasure_log(room_id, player_id, q_idx, kind, delta) values (r.id, p.id, r.current_idx, v_kind, d);
  update players set stars = stars + d where id = p.id;
  return json_build_object('kind', v_kind, 'delta', d, 'stars', p.stars + d);
end $$;

create or replace function public.treasure_target(p_player uuid, p_secret uuid, p_target uuid) returns json
language plpgsql security definer set search_path = public as $$
declare p players; t players; r rooms; tl treasure_log; amt int;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then raise exception 'gone'; end if;
  select * into r from rooms where id = p.room_id;
  if r.status not in ('reveal','leaderboard') then raise exception 'closed'; end if;
  select * into tl from treasure_log where player_id = p.id and q_idx = r.current_idx and kind in ('steal_pending','swap_pending');
  if tl.id is null then raise exception 'closed'; end if;
  -- 두 사람을 같은 순서로 잠가서 엉키지 않게
  perform 1 from players where id in (p.id, p_target) and room_id = r.id order by id for update;
  select * into p from players where id = p.id;
  select * into t from players where id = p_target and room_id = r.id;
  if t.id is null or t.id = p.id then raise exception 'not_found'; end if;
  if tl.kind = 'steal_pending' then
    amt := ceil(t.stars * 0.25)::int;
    update players set stars = stars - amt where id = t.id;
    update players set stars = stars + amt where id = p.id;
    update treasure_log set kind = 'steal', delta = amt, target = t.id, target_delta = -amt where id = tl.id;
    return json_build_object('kind', 'steal', 'delta', amt, 'target', t.nickname, 'stars', p.stars + amt);
  else
    update players set stars = t.stars where id = p.id;
    update players set stars = p.stars where id = t.id;
    update treasure_log set kind = 'swap', delta = t.stars - p.stars, target = t.id, target_delta = p.stars - t.stars where id = tl.id;
    return json_build_object('kind', 'swap', 'delta', t.stars - p.stars, 'target', t.nickname, 'stars', t.stars);
  end if;
end $$;
grant execute on function public.treasure_open(uuid, uuid), public.treasure_target(uuid, uuid, uuid) to anon, authenticated;

-- ---------- 강사 동작: 점수 반영 켜고 끄기, 외치기 점수 주기 ----------
CREATE OR REPLACE FUNCTION public.host_action(p_token uuid, p_action text, p_arg jsonb DEFAULT '{}'::jsonb)
 RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare r rooms; n int; lim int; el int; newt int; nick text; idx int; pts int; pid uuid;
begin
  select * into r from rooms where host_token = p_token for update;
  if r.id is null then raise exception 'not_found'; end if;
  n := jsonb_array_length(r.questions);
  if p_action = 'goto' then
    update rooms set current_idx = (p_arg->>'idx')::int, status = 'question', q_started_at = now(), updated_at = now() where id = r.id;
  elsif p_action = 'next' then
    if r.current_idx + 1 >= n then
      update rooms set status = 'ended', updated_at = now() where id = r.id;
    else
      update rooms set current_idx = r.current_idx + 1, status = 'question', q_started_at = now(), updated_at = now() where id = r.id;
    end if;
  elsif p_action in ('reveal','leaderboard','ended','lobby') then
    update rooms set status = p_action, updated_at = now() where id = r.id;
  elsif p_action = 'time' then
    if r.status = 'question' and r.current_idx >= 0 then
      lim := coalesce((r.questions -> r.current_idx ->> 'time')::int, 0);
      if lim > 0 then
        el := ceil(extract(epoch from (now() - r.q_started_at)))::int;
        newt := least(600, greatest(el + 3, lim + coalesce((p_arg->>'delta')::int, 0)));
        update rooms set questions = jsonb_set(questions, array[r.current_idx::text, 'time'], to_jsonb(newt)), updated_at = now() where id = r.id;
      end if;
    end if;
  elsif p_action = 'score' then
    idx := coalesce((p_arg->>'idx')::int, r.current_idx);
    update rooms set settings = jsonb_set(coalesce(settings,'{}'::jsonb) || jsonb_build_object('score_override', coalesce(settings->'score_override','{}'::jsonb)),
        array['score_override', idx::text], to_jsonb(coalesce((p_arg->>'on')::boolean, true))), updated_at = now() where id = r.id;
    perform _recalc(r.id);
  elsif p_action = 'bonus' then
    pts := least(greatest(coalesce((p_arg->>'points')::int, 300), 0), 2000);
    for pid in select id from players where room_id = r.id and (coalesce((p_arg->>'all')::boolean,false)
               or id in (select (jsonb_array_elements_text(coalesce(p_arg->'player_ids','[]'::jsonb)))::uuid)) loop
      insert into bonus(room_id, player_id, q_idx, points) values (r.id, pid, r.current_idx, pts);
      if coalesce(r.settings->>'mode','classic') = 'treasure' then
        insert into treasure_log(room_id, player_id, q_idx, kind, delta) values (r.id, pid, r.current_idx, 'bonus', pts / 10);
        update players set stars = stars + pts / 10 where id = pid;
      end if;
    end loop;
    perform _recalc(r.id);
  elsif p_action = 'lock' then
    update rooms set locked = coalesce((p_arg->>'locked')::boolean, not r.locked), updated_at = now() where id = r.id;
  elsif p_action = 'kick' then
    delete from players where id = (p_arg->>'player_id')::uuid and room_id = r.id;
  elsif p_action = 'rename' then
    nick := _clean_nick(p_arg->>'name');
    if nick = '' then raise exception 'no_name'; end if;
    if exists(select 1 from players where room_id = r.id and nickname = nick and id <> (p_arg->>'player_id')::uuid) then raise exception 'name_taken'; end if;
    update players set nickname = nick where id = (p_arg->>'player_id')::uuid and room_id = r.id;
  elsif p_action = 'settings' then
    update rooms set settings = r.settings || coalesce(p_arg,'{}'::jsonb), updated_at = now() where id = r.id;
  elsif p_action = 'hide_text' then
    delete from answers where id = (p_arg->>'answer_id')::bigint and room_id = r.id;
  else
    raise exception 'bad_action';
  end if;
  return host_state(p_token);
end $function$;

CREATE OR REPLACE FUNCTION public.host_state(p_token uuid)
 RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare r rooms; ans int;
begin
  select * into r from rooms where host_token = p_token;
  if r.id is null then raise exception 'not_found'; end if;
  select count(*) into ans from answers where room_id = r.id and q_idx = r.current_idx;
  return json_build_object(
    'room', json_build_object('id', r.id, 'pin', r.pin, 'status', r.status, 'current_idx', r.current_idx,
        'q_started_at', r.q_started_at, 'locked', r.locked, 'settings', r.settings, 'set_title', r.set_title,
        'total', jsonb_array_length(r.questions), 'scored', case when r.current_idx >= 0 then _scored(r, r.current_idx) else true end),
    'questions', r.questions,
    'now', now(),
    'players', coalesce((select json_agg(json_build_object('id', id, 'nickname', nickname, 'team', team,
        'score', score, 'stars', stars, 'correct', correct_count, 'avatar', avatar) order by score desc, created_at) from players where room_id = r.id), '[]'::json),
    'answered', ans,
    'answered_ids', coalesce((select json_agg(player_id) from answers where room_id = r.id and q_idx = r.current_idx), '[]'::json),
    'bonus_ids', coalesce((select json_agg(distinct player_id) from bonus where room_id = r.id and q_idx = r.current_idx), '[]'::json),
    'feed', case when coalesce(r.settings->>'mode','classic') = 'treasure' then _treasure_feed(r) else null end,
    'stats', case when r.status in ('reveal','leaderboard','question') then _room_stats(r) else null end);
end $function$;

CREATE OR REPLACE FUNCTION public.player_state(p_player uuid, p_secret uuid)
 RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare p players; r rooms; a answers; rk int; tot int; teams json; tl treasure_log; tr json := null; treasure boolean;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then return json_build_object('gone', true); end if;
  select * into r from rooms where id = p.room_id;
  treasure := coalesce(r.settings->>'mode','classic') = 'treasure';
  select * into a from answers where player_id = p.id and q_idx = r.current_idx;
  select count(*) + 1 into rk from players where room_id = r.id and (case when treasure then stars > p.stars else score > p.score end);
  select count(*) into tot from players where room_id = r.id;
  if coalesce((r.settings->>'team_mode')::boolean,false) and r.status in ('leaderboard','ended') then
    select json_agg(x order by x.avg desc) into teams from (
      select team, round(avg(score))::int as avg, count(*) as n from players where room_id = r.id group by team) x;
  end if;
  if treasure and r.status in ('reveal','leaderboard') then
    select * into tl from treasure_log where player_id = p.id and q_idx = r.current_idx and kind <> 'bonus';
    tr := json_build_object(
      'can_open', a.id is not null and coalesce(a.correct,false) and _scored(r, r.current_idx) and tl.id is null,
      'pending', case when tl.kind in ('steal_pending','swap_pending') then replace(tl.kind,'_pending','') else null end,
      'targets', case when tl.kind in ('steal_pending','swap_pending') then coalesce((select json_agg(json_build_object('id', id, 'nickname', nickname, 'avatar', avatar, 'stars', stars) order by stars desc)
                           from players where room_id = r.id and id <> p.id), '[]'::json) else null end,
      'done', case when tl.id is not null and tl.kind not like '%_pending' then json_build_object('kind', tl.kind, 'delta', tl.delta) else null end);
  end if;
  return json_build_object(
    'now', now(),
    'room', json_build_object('status', r.status, 'current_idx', r.current_idx, 'q_started_at', r.q_started_at,
       'theme', r.settings->'theme', 'team_mode', coalesce((r.settings->>'team_mode')::boolean,false), 'set_title', r.set_title,
       'mode', coalesce(r.settings->>'mode','classic')),
    'q', case when r.status in ('question','reveal','leaderboard') then _public_q(r) else null end,
    'correct', case when r.status in ('reveal','leaderboard') then (r.questions -> r.current_idx -> 'correct') else null end,
    'me', json_build_object('nickname', p.nickname, 'team', p.team, 'score', p.score, 'stars', p.stars, 'rank', rk, 'total', tot, 'correct_count', p.correct_count, 'avatar', p.avatar),
    'answer', case when a.id is null then null else json_build_object('payload', a.payload,
        'correct', case when r.status in ('reveal','leaderboard','ended') then a.correct else null end,
        'points', case when r.status in ('reveal','leaderboard','ended') then a.points else null end) end,
    'treasure', tr,
    'teams', teams);
end $function$;
