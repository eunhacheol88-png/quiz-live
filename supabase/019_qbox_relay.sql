-- 학생 화면 표시(질문함.문제 내기 켜짐, 친구가 낸 문제) + 팀 대항 릴레이 모드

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
    'multi', jsonb_array_length(coalesce(q->'correct','[]'::jsonb)) > 1,
    'student', coalesce(q->>'by', '') <> '');
end $$;

-- ---------- 릴레이 ----------
-- 점수 문제(객관식.OX)마다 팀에서 한 명씩 차례로 나와요. 차례는 들어온 순서대로 돌아가요.
create or replace function public._relay_turn(r rooms, p_idx int) returns boolean
language plpgsql stable set search_path = public as $$
declare q jsonb;
begin
  if p_idx < 0 or p_idx >= jsonb_array_length(r.questions) then return false; end if;
  q := r.questions -> p_idx;
  return (q->>'type') in ('mc','ox') and _scored(r, p_idx);
end $$;

create or replace function public._relay(r rooms) returns json
language plpgsql stable set search_path = public as $$
declare k int := 0; i int;
begin
  if not _relay_turn(r, r.current_idx) then return json_build_object('turn', false); end if;
  for i in 0 .. r.current_idx - 1 loop
    if _relay_turn(r, i) then k := k + 1; end if;
  end loop;
  return json_build_object('turn', true, 'k', k, 'teams', coalesce((
    select json_agg(json_build_object('team', t.team, 'runner_id', t.ids[(k % t.n) + 1], 'runner', t.names[(k % t.n) + 1],
        'next', t.names[((k + 1) % t.n) + 1], 'n', t.n) order by t.team)
    from (select team, count(*)::int as n, array_agg(id order by created_at, id) as ids, array_agg(nickname order by created_at, id) as names
          from players where room_id = r.id and team is not null group by team) t), '[]'::json));
end $$;

create or replace function public.host_relay(p_token uuid) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where host_token = p_token;
  if r.id is null then raise exception 'not_found'; end if;
  return _relay(r);
end $$;

create or replace function public.submit_answer(p_player uuid, p_secret uuid, p_idx integer, p_payload jsonb, p_client_ms integer)
 returns json language plpgsql security definer set search_path to 'public' as $function$
declare p players; r rooms; q jsonb; t text; lim int; server_ms int; el int; ok boolean := null; pts int := 0;
        corr jsonb; ch jsonb; txt text; v int; rl json;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then raise exception 'gone'; end if;
  select * into r from rooms where id = p.room_id;
  if r.status <> 'question' or r.current_idx <> p_idx then raise exception 'closed'; end if;
  if r.settings->>'mode' = 'relay' and _relay_turn(r, p_idx) then
    rl := _relay(r);
    if not exists(select 1 from json_array_elements(rl->'teams') e where e->>'runner_id' = p.id::text) then raise exception 'not_your_turn'; end if;
  end if;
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
end $function$;

grant execute on function public.host_relay(uuid) to anon, authenticated;

CREATE OR REPLACE FUNCTION public.player_state(p_player uuid, p_secret uuid)
 RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare p players; r rooms; a answers; rk int; tot int; teams json; tl treasure_log; tr json := null; treasure boolean; md text;
        rc json := null; rj json; mypos int; mylast int; tj json := null; sv json := null; sj json; mylv int; rl json := null; rlj json;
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
      select team, (case when md = 'relay' then sum(score) else round(avg(score)) end)::int as avg, count(*) as n from players where room_id = r.id group by team) x;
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
      'revived_now', coalesce((e->>'revived_now')::boolean, false), 'revival', (sj->>'revival')::boolean,
      'max', (sj->>'max')::int, 'alive', (sj->>'alive')::int) into sv from json_array_elements(sj->'players') e where e->>'id' = p.id::text;
  end if;
  if md = 'territory' then
    tj := (_territory(r)::jsonb || jsonb_build_object('left', _terr_left(r, p), 'my_team', p.team))::json;
  end if;
  if md = 'relay' and r.status in ('question','reveal','leaderboard') then
    rlj := _relay(r);
    if (rlj->>'turn')::boolean then
      select json_build_object('turn', true, 'mine', e->>'runner_id' = p.id::text, 'runner', e->>'runner', 'next', e->>'next', 'n', (e->>'n')::int)
        into rl from json_array_elements(rlj->'teams') e where (e->>'team')::int = p.team;
    else rl := json_build_object('turn', false); end if;
  end if;
  return json_build_object(
    'now', now(),
    'room', json_build_object('status', r.status, 'current_idx', r.current_idx, 'q_started_at', r.q_started_at,
       'theme', r.settings->'theme', 'team_mode', coalesce((r.settings->>'team_mode')::boolean,false), 'set_title', r.set_title,
       'mode', md, 'qbox', coalesce((r.settings->>'qbox')::boolean, false), 'squiz', coalesce((r.settings->>'student_quiz')::boolean, false)),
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
    'relay', rl,
    'teams', teams);
end $function$;

-- 질문함은 강사가 켰을 때만 받아요
create or replace function public.ask_question(p_player uuid, p_secret uuid, p_text text) returns json
language plpgsql security definer set search_path = public as $$
declare p players; r rooms; t text; n int;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then raise exception 'gone'; end if;
  select * into r from rooms where id = p.room_id;
  if r.status = 'ended' or not coalesce((r.settings->>'qbox')::boolean, false) then raise exception 'closed'; end if;
  t := left(trim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')), 200);
  if t = '' then raise exception 'bad_payload'; end if;
  select count(*) into n from room_questions where player_id = p.id and created_at > now() - interval '1 minute';
  if n >= 3 then raise exception 'too_fast'; end if;
  insert into room_questions(room_id, player_id, text, status)
    values (r.id, p.id, t, case when coalesce((r.settings->>'qbox_auto')::boolean, false) then 'shown' else 'pending' end);
  return json_build_object('ok', true, 'auto', coalesce((r.settings->>'qbox_auto')::boolean, false));
end $$;
