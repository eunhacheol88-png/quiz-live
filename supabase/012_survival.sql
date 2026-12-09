-- 🛡️ 생존전: 점수 문제(객관식.OX)를 틀리거나 못 풀면 목숨이 줄고, 다 잃으면 탈락. 강사가 부활시킬 수 있어요.
create table if not exists public.survival_revive (
  id bigserial primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  q_idx int not null,
  created_at timestamptz not null default now());
alter table public.survival_revive enable row level security;
create index if not exists survival_revive_room on public.survival_revive(room_id);

create or replace function public._survival(r rooms) returns json
language plpgsql stable security definer set search_path = public as $$
declare mx int := greatest(1, least(3, coalesce((r.settings->>'lives')::int, 1)));
  g int[]; pl record; i int; lv int; outq int; lostq int; rv int[]; k int; res jsonb := '[]'::jsonb; alive int := 0;
begin
  select coalesce(array_agg(idx order by idx), '{}') into g from (
    select (x.i - 1)::int as idx from jsonb_array_elements(r.questions) with ordinality as x(q, i)
    where x.q->>'type' in ('mc','ox') and _scored(r, (x.i - 1)::int)
      and ((x.i - 1) < r.current_idx or ((x.i - 1) = r.current_idx and r.status in ('reveal','leaderboard','ended')))) s;
  for pl in select id from players where room_id = r.id loop
    lv := mx; outq := null; lostq := null;
    select coalesce(array_agg(q_idx order by q_idx, id), '{}') into rv from survival_revive where room_id = r.id and player_id = pl.id;
    k := 1;
    foreach i in array g loop
      while k <= coalesce(array_length(rv, 1), 0) and rv[k] < i loop
        if lv < mx then lv := lv + 1; end if; outq := case when lv > 0 then null else outq end; k := k + 1;
      end loop;
      if lv > 0 and not exists(select 1 from answers a where a.player_id = pl.id and a.q_idx = i and a.correct) then
        lv := lv - 1; lostq := i;
        if lv = 0 then outq := i; end if;
      end if;
    end loop;
    while k <= coalesce(array_length(rv, 1), 0) loop
      if lv < mx then lv := lv + 1; end if; if lv > 0 then outq := null; end if; k := k + 1;
    end loop;
    if lv > 0 then alive := alive + 1; end if;
    res := res || jsonb_build_object('id', pl.id, 'lives', lv, 'out', lv = 0, 'out_q', outq, 'lost_now', lostq = r.current_idx);
  end loop;
  return json_build_object('max', mx, 'alive', alive, 'players', res);
end $$;

create or replace function public.host_revive(p_token uuid, p_player uuid) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms; s json; e json;
begin
  select * into r from rooms where host_token = p_token;
  if r.id is null then raise exception 'not_found'; end if;
  s := _survival(r);
  for e in select * from json_array_elements(s->'players') loop
    if (e->>'out')::boolean and (p_player is null or (e->>'id')::uuid = p_player) then
      insert into survival_revive(room_id, player_id, q_idx) values (r.id, (e->>'id')::uuid, greatest(r.current_idx, 0));
    end if;
  end loop;
  return host_state(p_token);
end $$;
grant execute on function public.host_revive(uuid, uuid) to anon, authenticated;

-- 상태에 생존전 넣기
create or replace function public.host_state(p_token uuid) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms; ans int; md text;
begin
  select * into r from rooms where host_token = p_token;
  if r.id is null then raise exception 'not_found'; end if;
  md := coalesce(r.settings->>'mode','classic');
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
    'feed', case when md = 'treasure' then _treasure_feed(r) else null end,
    'race', case when md = 'race' then _race(r) else null end,
    'territory', case when md = 'territory' then _territory(r) else null end,
    'survival', case when md = 'survival' then _survival(r) else null end,
    'stats', case when r.status in ('reveal','leaderboard','question') then _room_stats(r) else null end);
end $$;

create or replace function public.player_state(p_player uuid, p_secret uuid) returns json
language plpgsql security definer set search_path = public as $$
declare p players; r rooms; a answers; rk int; tot int; teams json; tl treasure_log; tr json := null; treasure boolean; md text;
        rc json := null; rj json; mypos int; mylast int; tj json := null; sv json := null; sj json; mylv int;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then return json_build_object('gone', true); end if;
  select * into r from rooms where id = p.room_id;
  md := coalesce(r.settings->>'mode','classic');
  treasure := md = 'treasure';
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
  if md = 'race' then
    rj := _race(r);
    select (e->>'pos')::int, (e->>'last')::int into mypos, mylast from json_array_elements(rj->'players') e where e->>'id' = p.id::text;
    select count(*) + 1 into rk from json_array_elements(rj->'players') e where (e->>'pos')::int > coalesce(mypos, 0);
    rc := json_build_object('pos', coalesce(mypos, 0), 'last', coalesce(mylast, 0), 'len', (rj->>'len')::int);
  end if;
  if md = 'survival' then
    sj := _survival(r);
    select (e->>'lives')::int into mylv from json_array_elements(sj->'players') e where e->>'id' = p.id::text;
    select count(*) + 1 into rk from json_array_elements(sj->'players') e join players o on o.id = (e->>'id')::uuid
      where (e->>'lives')::int > coalesce(mylv, 0) or ((e->>'lives')::int = coalesce(mylv, 0) and o.score > p.score);
    select json_build_object('lives', (e->>'lives')::int, 'out', (e->>'out')::boolean, 'lost_now', (e->>'lost_now')::boolean,
      'max', (sj->>'max')::int, 'alive', (sj->>'alive')::int) into sv from json_array_elements(sj->'players') e where e->>'id' = p.id::text;
  end if;
  if md = 'territory' then
    tj := (_territory(r)::jsonb || jsonb_build_object('left', _terr_left(r, p), 'my_team', p.team))::json;
  end if;
  return json_build_object(
    'now', now(),
    'room', json_build_object('status', r.status, 'current_idx', r.current_idx, 'q_started_at', r.q_started_at,
       'theme', r.settings->'theme', 'team_mode', coalesce((r.settings->>'team_mode')::boolean,false), 'set_title', r.set_title,
       'mode', md),
    'q', case when r.status in ('question','reveal','leaderboard') then _public_q(r) else null end,
    'correct', case when r.status in ('reveal','leaderboard') then (r.questions -> r.current_idx -> 'correct') else null end,
    'me', json_build_object('nickname', p.nickname, 'team', p.team, 'score', p.score, 'stars', p.stars, 'rank', rk, 'total', tot, 'correct_count', p.correct_count, 'avatar', p.avatar),
    'answer', case when a.id is null then null else json_build_object('payload', a.payload,
        'correct', case when r.status in ('reveal','leaderboard','ended') then a.correct else null end,
        'points', case when r.status in ('reveal','leaderboard','ended') then a.points else null end) end,
    'treasure', tr,
    'race', rc,
    'territory', tj,
    'survival', sv,
    'teams', teams);
end $$;
