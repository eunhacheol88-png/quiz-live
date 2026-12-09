-- 반 명단으로 입장: 명단을 저장해 두고, 학생은 자기 이름을 눌러 들어와요(장난 이름 막기, 미입장자 확인)
alter table public.players add column if not exists roster_no int;
create unique index if not exists players_roster_one on public.players(room_id, roster_no) where roster_no is not null;

create table if not exists public.rosters (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  names text not null default '',
  updated_at timestamptz not null default now());
alter table public.rosters enable row level security;

create or replace function public.admin_list_rosters(p_pin text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  return coalesce((select json_agg(json_build_object('id', id, 'title', title, 'names', names) order by updated_at desc) from rosters), '[]'::json);
end $$;

create or replace function public.admin_save_roster(p_pin text, p_id uuid, p_title text, p_names text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  if trim(coalesce(p_title,'')) = '' then raise exception 'no_name'; end if;
  if p_id is not null and exists(select 1 from rosters where id = p_id) then
    update rosters set title = left(trim(p_title), 60), names = left(coalesce(p_names,''), 20000), updated_at = now() where id = p_id returning id into v;
  else
    insert into rosters(title, names) values (left(trim(p_title), 60), left(coalesce(p_names,''), 20000)) returning id into v;
  end if;
  return v;
end $$;

create or replace function public.admin_delete_roster(p_pin text, p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  delete from rosters where id = p_id; return found;
end $$;

-- 명단 한 줄("5 김지우" 또는 "김지우")에서 화면 이름만 꺼내기
create or replace function public._roster_name(label text) returns text language sql immutable as $$
  select left(trim(regexp_replace(coalesce(label,''), '^\s*([0-9]+\s*[-.)번]?\s*)+', '')), 12) $$;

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
    'theme', r.settings->'theme', 'set_title', r.set_title,
    'roster', case when jsonb_typeof(r.settings->'roster') = 'array' and jsonb_array_length(r.settings->'roster') > 0 then
      (select json_agg(json_build_object('i', (x.i - 1)::int, 'label', x.v #>> '{}',
         'taken', exists(select 1 from players p where p.room_id = r.id and p.roster_no = (x.i - 1)::int)) order by x.i)
       from jsonb_array_elements(r.settings->'roster') with ordinality as x(v, i)) else null end);
end $$;

create or replace function public.join_roster(p_room_pin text, p_idx int, p_team int default null) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms; base text; nick text; k int := 1; tc int; v_team int; p players;
begin
  select * into r from rooms where pin = p_room_pin and status <> 'ended' order by created_at desc limit 1 for update;
  if r.id is null then raise exception 'no_room'; end if;
  if r.locked then raise exception 'locked'; end if;
  if jsonb_typeof(r.settings->'roster') <> 'array' or p_idx is null or p_idx < 0 or p_idx >= jsonb_array_length(r.settings->'roster') then raise exception 'bad_payload'; end if;
  if exists(select 1 from players where room_id = r.id and roster_no = p_idx) then raise exception 'roster_taken'; end if;
  base := _roster_name(r.settings->'roster'->>p_idx);
  if base = '' then raise exception 'no_name'; end if;
  nick := base;
  while exists(select 1 from players where room_id = r.id and nickname = nick) loop k := k + 1; nick := left(base, 10) || k; end loop;
  if coalesce((r.settings->>'team_mode')::boolean,false) then
    tc := greatest(2, least(coalesce((r.settings->>'team_count')::int,2), 8));
    if p_team is not null and coalesce(r.settings->>'team_pick','auto') = 'choose' and p_team between 0 and tc-1 then v_team := p_team;
    else select t into v_team from generate_series(0, tc-1) t order by (select count(*) from players where room_id = r.id and team = t), random() limit 1;
    end if;
  end if;
  insert into players(room_id, nickname, team, roster_no) values (r.id, nick, v_team, p_idx) returning * into p;
  return json_build_object('player_id', p.id, 'secret', p.secret, 'nickname', p.nickname, 'team', p.team, 'room_id', r.id);
end $$;

-- 명단만 받기로 한 방은 이름을 직접 써서 들어올 수 없어요
create or replace function public.join_room(p_room_pin text, p_nickname text, p_team integer default null) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms; nick text; base text; k int := 1; pc int; tc int; v_team int; p players; maxp int;
begin
  select * into r from rooms where pin = p_room_pin and status <> 'ended' order by created_at desc limit 1 for update;
  if r.id is null then raise exception 'no_room'; end if;
  if r.locked then raise exception 'locked'; end if;
  if jsonb_typeof(r.settings->'roster') = 'array' and jsonb_array_length(r.settings->'roster') > 0 then raise exception 'roster_only'; end if;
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

grant execute on function public.admin_list_rosters(text), public.admin_save_roster(text, uuid, text, text), public.admin_delete_roster(text, uuid),
  public.join_roster(text, int, int) to anon, authenticated;

-- 강사 화면에 명단 번호 넣기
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
        'score', score, 'stars', stars, 'correct', correct_count, 'avatar', avatar, 'roster_no', roster_no) order by score desc, created_at) from players where room_id = r.id), '[]'::json),
    'answered', ans,
    'answered_ids', coalesce((select json_agg(player_id) from answers where room_id = r.id and q_idx = r.current_idx), '[]'::json),
    'bonus_ids', coalesce((select json_agg(distinct player_id) from bonus where room_id = r.id and q_idx = r.current_idx), '[]'::json),
    'feed', case when md = 'treasure' then _treasure_feed(r) else null end,
    'race', case when md = 'race' then _race(r) else null end,
    'territory', case when md = 'territory' then _territory(r) else null end,
    'survival', case when md = 'survival' then _survival(r) else null end,
    'stats', case when r.status in ('reveal','leaderboard','question') then _room_stats(r) else null end);
end $$;

