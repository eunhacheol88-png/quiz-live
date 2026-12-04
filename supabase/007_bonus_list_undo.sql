-- 외치기 점수: 이번 문제에서 누가 얼마 받았는지 보기, 마지막 한 번 되돌리기
create or replace function public.host_bonus_list(p_token uuid) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where host_token = p_token;
  if r.id is null then raise exception 'not_found'; end if;
  return coalesce((select json_agg(json_build_object('player_id', player_id, 'total', total, 'n', n))
    from (select player_id, sum(points)::int as total, count(*)::int as n from bonus
          where room_id = r.id and q_idx = r.current_idx group by player_id) x), '[]'::json);
end $$;

create or replace function public.host_bonus_undo(p_token uuid, p_player uuid) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms; b bonus; t treasure_log;
begin
  select * into r from rooms where host_token = p_token for update;
  if r.id is null then raise exception 'not_found'; end if;
  select * into b from bonus where room_id = r.id and q_idx = r.current_idx and player_id = p_player order by id desc limit 1;
  if b.id is null then return host_bonus_list(p_token); end if;
  delete from bonus where id = b.id;
  if coalesce(r.settings->>'mode','classic') = 'treasure' then
    select * into t from treasure_log where room_id = r.id and q_idx = r.current_idx and player_id = p_player and kind = 'bonus' order by id desc limit 1;
    if t.id is not null then
      delete from treasure_log where id = t.id;
      update players set stars = greatest(0, stars - t.delta) where id = p_player;
    end if;
  end if;
  perform _recalc(r.id);
  return host_bonus_list(p_token);
end $$;
grant execute on function public.host_bonus_list(uuid), public.host_bonus_undo(uuid, uuid) to anon, authenticated;
