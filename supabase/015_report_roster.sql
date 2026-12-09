-- 보고서에 반 명단 출석 넣기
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
    'present', coalesce((select jsonb_agg(roster_no order by roster_no) from players where room_id = r.id and roster_no is not null), '[]'::jsonb));
end $$;

