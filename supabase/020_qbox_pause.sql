-- 질문함 일시정지(새 질문 막기), 학생 화면에서 모두 숨기기, 나중에 답하기, 보고서에 질문 남기기

create or replace function public.ask_question(p_player uuid, p_secret uuid, p_text text) returns json
language plpgsql security definer set search_path = public as $$
declare p players; r rooms; t text; n int;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then raise exception 'gone'; end if;
  select * into r from rooms where id = p.room_id;
  if r.status = 'ended' or not coalesce((r.settings->>'qbox')::boolean, false) then raise exception 'closed'; end if;
  if coalesce((r.settings->>'qbox_paused')::boolean, false) then raise exception 'qbox_paused'; end if;
  t := left(trim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')), 200);
  if t = '' then raise exception 'bad_payload'; end if;
  select count(*) into n from room_questions where player_id = p.id and created_at > now() - interval '1 minute';
  if n >= 3 then raise exception 'too_fast'; end if;
  insert into room_questions(room_id, player_id, text, status) values (r.id, p.id, t, 'pending');
  return json_build_object('ok', true);
end $$;

create or replace function public.like_question(p_player uuid, p_secret uuid, p_qid bigint) returns json
language plpgsql security definer set search_path = public as $$
declare p players; q room_questions; r rooms;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then raise exception 'gone'; end if;
  select * into r from rooms where id = p.room_id;
  if coalesce((r.settings->>'qbox_hide')::boolean, false) then raise exception 'qbox_paused'; end if;
  select * into q from room_questions where id = p_qid and room_id = p.room_id and status in ('shown','answered','later');
  if q.id is null then raise exception 'not_found'; end if;
  if exists(select 1 from room_question_likes where question_id = q.id and player_id = p.id) then
    delete from room_question_likes where question_id = q.id and player_id = p.id;
  else
    insert into room_question_likes(question_id, player_id) values (q.id, p.id);
  end if;
  update room_questions set likes = (select count(*) from room_question_likes where question_id = q.id) where id = q.id;
  return json_build_object('ok', true);
end $$;

-- 숨기기를 켜면 학생은 자기 질문만 봐요
create or replace function public.player_questions(p_player uuid, p_secret uuid) returns json
language plpgsql security definer set search_path = public as $$
declare p players; r rooms; hide boolean;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then raise exception 'gone'; end if;
  select * into r from rooms where id = p.room_id;
  hide := coalesce((r.settings->>'qbox_hide')::boolean, false);
  return coalesce((select json_agg(json_build_object('id', q.id, 'text', q.text, 'status', q.status, 'likes', q.likes,
      'mine', q.player_id = p.id, 'liked', exists(select 1 from room_question_likes l where l.question_id = q.id and l.player_id = p.id))
      order by (q.status = 'answered'), (q.status = 'later'), q.likes desc, q.id desc)
    from room_questions q where q.room_id = p.room_id and (
      (not hide and q.status in ('shown','answered','later')) or (q.player_id = p.id and q.status <> 'rejected'))), '[]'::json);
end $$;

create or replace function public.host_question_set(p_token uuid, p_qid bigint, p_status text) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where host_token = p_token;
  if r.id is null then raise exception 'not_found'; end if;
  if p_status not in ('pending','shown','answered','rejected','later') then raise exception 'bad_payload'; end if;
  update room_questions set status = p_status where id = p_qid and room_id = r.id;
  return host_questions(p_token);
end $$;

create or replace function public._build_report(r rooms) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare qs jsonb := '[]'::jsonb; i int; rr rooms; q jsonb; st jsonb; na int; nc int; am int; md text;
begin
  md := coalesce(r.settings->>'mode','classic');
  for i in 0 .. jsonb_array_length(r.questions) - 1 loop
    rr := r; rr.current_idx := i; q := r.questions -> i;
    if q->>'type' = 'shout' then
      st := jsonb_build_object('bonus_n', (select count(distinct player_id) from bonus where room_id = r.id and q_idx = i));
    else
      st := _room_stats(rr);
      if st ? 'fastest' then st := st - 'fastest'; end if;
    end if;
    select count(*), count(*) filter (where correct), round(avg(elapsed_ms) filter (where correct))
      into na, nc, am from answers where room_id = r.id and q_idx = i;
    qs := qs || jsonb_build_object('idx', i, 'type', q->>'type', 'text', coalesce(q->>'text',''), 'word', q->>'word',
      'choices', coalesce(q->'choices','[]'::jsonb), 'correct', q->'correct', 'explanation', q->>'explanation',
      'scored', _scored(r, i), 'score', _q_score(q), 'answered', na, 'correct_n', nc, 'avg_ms', am, 'stats', st);
  end loop;
  return jsonb_build_object(
    'title', r.set_title, 'org', coalesce(r.settings->'theme'->>'org', r.set_title), 'mode', md,
    'team_mode', coalesce((r.settings->>'team_mode')::boolean, false), 'team_count', r.settings->'team_count',
    'played_at', r.created_at, 'ended_at', now(),
    'questions', qs,
    'players', coalesce((select jsonb_agg(jsonb_build_object('nickname', nickname, 'team', team, 'score', score, 'stars', stars, 'correct', correct_count)
        order by score desc, created_at) from players where room_id = r.id), '[]'::jsonb),
    'race', case when md = 'race' then _race(r)::jsonb else null end,
    'territory', case when md = 'territory' then (_territory(r)::jsonb - 'feed') else null end,
    'roster', case when jsonb_typeof(r.settings->'roster') = 'array' then r.settings->'roster' else null end,
    'present', coalesce((select jsonb_agg(roster_no order by roster_no) from players where room_id = r.id and roster_no is not null), '[]'::jsonb),
    'qbox', coalesce((select jsonb_agg(jsonb_build_object('text', rq.text, 'status', rq.status, 'likes', rq.likes, 'who', pl.nickname)
        order by (rq.status = 'later') desc, rq.likes desc, rq.id) from room_questions rq left join players pl on pl.id = rq.player_id
        where rq.room_id = r.id and rq.status <> 'rejected'), '[]'::jsonb));
end $$;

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
       'mode', md, 'qbox', coalesce((r.settings->>'qbox')::boolean, false), 'squiz', coalesce((r.settings->>'student_quiz')::boolean, false),
       'qpause', coalesce((r.settings->>'qbox_paused')::boolean, false)),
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
