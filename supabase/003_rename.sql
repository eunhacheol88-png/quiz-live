-- 이름 바꾸기: 학생은 입장 대기 중에 스스로, 강사는 언제든 바꿀 수 있음
create or replace function public._clean_nick(p text) returns text
language sql immutable as $$ select left(regexp_replace(trim(coalesce(p,'')), '\s+', ' ', 'g'), 12) $$;

create or replace function public.set_nickname(p_player uuid, p_secret uuid, p_name text) returns json
language plpgsql security definer set search_path = public as $$
declare p players; r rooms; nick text;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then raise exception 'not_found'; end if;
  select * into r from rooms where id = p.room_id;
  if r.status <> 'lobby' then raise exception 'not_lobby'; end if;
  nick := _clean_nick(p_name);
  if nick = '' then raise exception 'no_name'; end if;
  if exists(select 1 from players where room_id = p.room_id and nickname = nick and id <> p.id) then raise exception 'name_taken'; end if;
  update players set nickname = nick where id = p.id;
  return json_build_object('nickname', nick);
end $$;
grant execute on function public.set_nickname(uuid, uuid, text) to anon, authenticated;

CREATE OR REPLACE FUNCTION public.host_action(p_token uuid, p_action text, p_arg jsonb DEFAULT '{}'::jsonb)
 RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare r rooms; n int; lim int; el int; newt int; nick text;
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

-- 정답자 순위: 이번 문제 빨리 맞힌 사람 10명과 맞힌 사람 수
CREATE OR REPLACE FUNCTION public._room_stats(r rooms)
 RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO 'public'
AS $function$
declare q jsonb; t text; res jsonb; fast jsonb; cn int;
begin
  if r.current_idx < 0 then return null; end if;
  q := r.questions -> r.current_idx; t := q->>'type';
  if t in ('mc','ox','poll') then
    select coalesce(jsonb_agg(c order by i), '[]'::jsonb) into res from (
      select i, (select count(*) from answers a where a.room_id = r.id and a.q_idx = r.current_idx
                  and (a.payload->'choice') @> to_jsonb(i)) c
      from generate_series(0, greatest(jsonb_array_length(coalesce(q->'choices','[]'::jsonb))-1,0)) i) x;
    select coalesce(jsonb_agg(jsonb_build_object('nickname', f.nickname, 'avatar', f.avatar, 'team', f.team, 'ms', f.elapsed_ms, 'points', f.points) order by f.elapsed_ms, f.id), '[]'::jsonb)
      into fast from (select p.nickname, p.avatar, p.team, a.elapsed_ms, a.points, a.id from answers a join players p on p.id = a.player_id
        where a.room_id = r.id and a.q_idx = r.current_idx and a.correct order by a.elapsed_ms, a.id limit 10) f;
    select count(*) into cn from answers a where a.room_id = r.id and a.q_idx = r.current_idx and a.correct;
    return jsonb_build_object('counts', res, 'fastest', fast, 'correct_n', cn);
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
end $function$;

-- 정답자 순위: 빠른 정답자 10명과 정답자 수
CREATE OR REPLACE FUNCTION public._room_stats(r rooms)
 RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO 'public'
AS $function$
declare q jsonb; t text; res jsonb; fast jsonb; cn int;
begin
  if r.current_idx < 0 then return null; end if;
  q := r.questions -> r.current_idx; t := q->>'type';
  if t in ('mc','ox','poll') then
    select coalesce(jsonb_agg(c order by i), '[]'::jsonb) into res from (
      select i, (select count(*) from answers a where a.room_id = r.id and a.q_idx = r.current_idx
                  and (a.payload->'choice') @> to_jsonb(i)) c
      from generate_series(0, greatest(jsonb_array_length(coalesce(q->'choices','[]'::jsonb))-1,0)) i) x;
    select coalesce(jsonb_agg(jsonb_build_object('nickname', f.nickname, 'avatar', f.avatar, 'team', f.team, 'ms', f.elapsed_ms, 'points', f.points) order by f.elapsed_ms, f.id), '[]'::jsonb)
      into fast from (select p.nickname, p.avatar, p.team, a.elapsed_ms, a.points, a.id from answers a join players p on p.id = a.player_id
        where a.room_id = r.id and a.q_idx = r.current_idx and a.correct order by a.elapsed_ms, a.id limit 10) f;
    select count(*) into cn from answers a where a.room_id = r.id and a.q_idx = r.current_idx and a.correct;
    return jsonb_build_object('counts', res, 'fastest', fast, 'correct_n', cn);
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
end $function$;
