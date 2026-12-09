-- 게임 모드 2차: 🏁 레이스, 🗺️ 영토 전쟁

-- ---------- 레이스 ----------
-- 위치는 따로 저장하지 않고 답안에서 계산해요(점수 끄기, 외치기 되돌리기와 자동으로 맞음)
-- 한 문제: 맞히면 1칸, 빠르게(기본 점수 750 이상) 맞히면 2칸, 바로 앞 문제도 맞혔으면 부스터 +1칸, 2배 문제는 두 배
-- 외치기 점수 한 번 = 1칸. 문제를 내는 중에는 지금 문제 결과를 숨겨요
create or replace function public._race(r rooms) returns json
language sql stable security definer set search_path = public as $$
  with g as (
    select (x.i - 1)::int as idx, x.q from jsonb_array_elements(r.questions) with ordinality as x(q, i)
    where x.q->>'type' in ('mc','ox') and _scored(r, (x.i - 1)::int)),
  gp as (select idx, q, lag(idx) over (order by idx) as prev from g),
  st as (
    select a.player_id, a.q_idx,
      ((case when a.points >= (case when _q_score(gp.q) = 'double' then 1500 else 750 end) then 2 else 1 end)
       + (case when gp.prev is not null and exists(select 1 from answers b where b.player_id = a.player_id and b.q_idx = gp.prev and b.correct) then 1 else 0 end))
       * (case when _q_score(gp.q) = 'double' then 2 else 1 end) as steps
    from answers a join gp on gp.idx = a.q_idx
    where a.room_id = r.id and a.correct and not (r.status = 'question' and a.q_idx = r.current_idx)),
  bo as (select player_id, q_idx, count(*)::int as steps from bonus where room_id = r.id and _scored(r, q_idx) group by player_id, q_idx),
  al as (select player_id, q_idx, steps from st union all select player_id, q_idx, steps from bo)
  select json_build_object('len', greatest(3, (select count(*) from g)::int * 3),
    'players', coalesce((select json_agg(json_build_object('id', p.id,
        'pos', coalesce((select sum(al.steps) from al where al.player_id = p.id), 0),
        'last', coalesce((select sum(al.steps) from al where al.player_id = p.id and al.q_idx = r.current_idx), 0)))
      from players p where p.room_id = r.id), '[]'::json))
$$;

-- ---------- 영토 전쟁 ----------
create table if not exists public.territory (
  room_id uuid not null references public.rooms(id) on delete cascade,
  cell int not null,
  team int not null,
  player_id uuid references public.players(id) on delete set null,
  q_idx int,
  updated_at timestamptz not null default now(),
  primary key (room_id, cell));
create table if not exists public.territory_log (
  id bigserial primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  player_id uuid references public.players(id) on delete cascade,
  q_idx int not null, cell int not null, from_team int, team int not null,
  created_at timestamptz not null default now());
create index if not exists territory_log_room on public.territory_log(room_id, q_idx);
alter table public.territory enable row level security;
alter table public.territory_log enable row level security;

create or replace function public._terr_cols(r rooms) returns int language sql immutable as $$
  select case coalesce(r.settings->>'grid','m') when 's' then 8 when 'l' then 12 else 10 end $$;
create or replace function public._terr_rows(r rooms) returns int language sql immutable as $$
  select case coalesce(r.settings->>'grid','m') when 's' then 5 when 'l' then 8 else 6 end $$;

create or replace function public._territory(r rooms) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('cols', _terr_cols(r), 'rows', _terr_rows(r),
    'attack', coalesce((r.settings->>'attack')::boolean, true),
    'cells', coalesce((select json_agg(json_build_array(cell, team, coalesce(q_idx = r.current_idx, false)) order by cell) from territory where room_id = r.id), '[]'::json),
    'counts', coalesce((select json_object_agg(team, n) from (select team, count(*) as n from territory where room_id = r.id group by team) x), '{}'::json),
    'feed', coalesce((select json_agg(f order by f.id desc) from (
        select l.id, l.cell, l.team, l.from_team, p.nickname as who from territory_log l left join players p on p.id = l.player_id
        where l.room_id = r.id order by l.id desc limit 6) f), '[]'::json))
$$;

create or replace function public._terr_left(r rooms, p players) returns int
language sql stable security definer set search_path = public as $$
  select case when coalesce(r.settings->>'mode','classic') <> 'territory' or r.status not in ('reveal','leaderboard') or p.team is null then 0
    when not exists(select 1 from answers a where a.player_id = p.id and a.q_idx = r.current_idx and a.correct) or not _scored(r, r.current_idx) then 0
    else greatest(0, (case when _q_score(r.questions -> r.current_idx) = 'double' then 2 else 1 end)
      - (select count(*) from territory_log l where l.player_id = p.id and l.q_idx = r.current_idx)::int) end
$$;

create or replace function public.territory_claim(p_player uuid, p_secret uuid, p_cell int) returns json
language plpgsql security definer set search_path = public as $$
declare p players; r rooms; cur territory; lft int;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then raise exception 'gone'; end if;
  select * into r from rooms where id = p.room_id for update;   -- 같은 칸을 동시에 눌러도 한 명만
  if coalesce(r.settings->>'mode','classic') <> 'territory' then raise exception 'closed'; end if;
  lft := _terr_left(r, p);
  if lft <= 0 then raise exception 'closed'; end if;
  if p_cell is null or p_cell < 0 or p_cell >= _terr_cols(r) * _terr_rows(r) then raise exception 'bad_payload'; end if;
  select * into cur from territory where room_id = r.id and cell = p_cell;
  if cur.room_id is not null then
    if cur.team = p.team then raise exception 'own_cell'; end if;
    if not coalesce((r.settings->>'attack')::boolean, true) then raise exception 'taken'; end if;
    if cur.q_idx = r.current_idx then raise exception 'shield'; end if;   -- 이번 문제에 칠한 땅은 다음 문제까지 지켜져요
  end if;
  insert into territory(room_id, cell, team, player_id, q_idx, updated_at) values (r.id, p_cell, p.team, p.id, r.current_idx, now())
    on conflict (room_id, cell) do update set team = excluded.team, player_id = excluded.player_id, q_idx = excluded.q_idx, updated_at = now();
  insert into territory_log(room_id, player_id, q_idx, cell, from_team, team) values (r.id, p.id, r.current_idx, p_cell, cur.team, p.team);
  return json_build_object('ok', true, 'left', lft - 1, 'stolen', cur.team);
end $$;
grant execute on function public.territory_claim(uuid, uuid, int) to anon, authenticated;

-- ---------- 상태에 레이스.영토 넣기 ----------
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
    'stats', case when r.status in ('reveal','leaderboard','question') then _room_stats(r) else null end);
end $$;

create or replace function public.player_state(p_player uuid, p_secret uuid) returns json
language plpgsql security definer set search_path = public as $$
declare p players; r rooms; a answers; rk int; tot int; teams json; tl treasure_log; tr json := null; treasure boolean; md text;
        rc json := null; rj json; mypos int; mylast int; tj json := null;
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
    'teams', teams);
end $$;
