-- 수업 후 학생 복습: 퀴즈가 끝나면 내가 푼 문제와 정답.해설을 다시 볼 수 있어요
create or replace function public.player_review(p_player uuid, p_secret uuid) returns json
language plpgsql security definer set search_path = public as $$
declare p players; r rooms;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then raise exception 'gone'; end if;
  select * into r from rooms where id = p.room_id;
  if r.status <> 'ended' then raise exception 'closed'; end if;
  return coalesce((select json_agg(json_build_object(
      'idx', (x.i - 1)::int, 'type', x.q->>'type', 'text', x.q->>'text', 'image', x.q->>'image',
      'choices', x.q->'choices', 'correct', x.q->'correct', 'explanation', x.q->>'explanation',
      'mine', a.payload->'choice', 'ok', a.correct) order by x.i)
    from jsonb_array_elements(r.questions) with ordinality as x(q, i)
    left join answers a on a.player_id = p.id and a.q_idx = (x.i - 1)::int
    where x.q->>'type' in ('mc','ox') and exists(select 1 from answers b where b.room_id = r.id and b.q_idx = (x.i - 1)::int)), '[]'::json);
end $$;
grant execute on function public.player_review(uuid, uuid) to anon, authenticated;
