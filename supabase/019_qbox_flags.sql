-- 학생 화면에 질문함.문제 내기 켜짐 여부, 문제에 '친구가 낸 문제' 표시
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


