-- 보물 쟁탈전: 변수 kind가 treasure_log.kind 열과 겹쳐 오류(42702) 나던 것 고침
create or replace function public.treasure_open(p_player uuid, p_secret uuid) returns json
language plpgsql security definer set search_path = public as $$
declare p players; r rooms; a answers; roll int; v_kind text; d int := 0; attack boolean; others int; tl treasure_log;
begin
  select * into p from players where id = p_player and secret = p_secret for update;
  if p.id is null then raise exception 'gone'; end if;
  select * into r from rooms where id = p.room_id;
  if coalesce(r.settings->>'mode','classic') <> 'treasure' then raise exception 'closed'; end if;
  if r.status not in ('reveal','leaderboard') then raise exception 'closed'; end if;
  select * into a from answers where player_id = p.id and q_idx = r.current_idx;
  if a.id is null or not coalesce(a.correct,false) or not _scored(r, r.current_idx) then raise exception 'closed'; end if;
  select * into tl from treasure_log where player_id = p.id and q_idx = r.current_idx and treasure_log.kind <> 'bonus';
  if tl.id is not null then
    if tl.kind like '%\_pending' then
      return json_build_object('kind', replace(tl.kind, '_pending', ''), 'pending', true, 'stars', p.stars,
        'targets', coalesce((select json_agg(json_build_object('id', id, 'nickname', nickname, 'avatar', avatar, 'stars', stars) order by stars desc)
                             from players where room_id = r.id and id <> p.id), '[]'::json));
    end if;
    return json_build_object('kind', tl.kind, 'delta', tl.delta, 'stars', p.stars, 'again', true);
  end if;
  attack := coalesce((r.settings->>'attack')::boolean, true);
  select count(*) into others from players where room_id = r.id and id <> p.id;
  roll := floor(random()*100)::int;
  if roll < 32 then v_kind := 'gain'; d := 10 + floor(random()*31)::int;          -- 10~40
  elsif roll < 57 then v_kind := 'gain'; d := 50 + floor(random()*51)::int;      -- 50~100
  elsif roll < 69 then v_kind := 'double';
  elsif roll < 82 then v_kind := 'steal';
  elsif roll < 90 then v_kind := 'swap';
  else v_kind := 'none'; end if;
  if v_kind in ('steal','swap') and (not attack or others = 0) then v_kind := 'gain'; d := 40 + floor(random()*41)::int; end if;
  if v_kind = 'double' then d := greatest(p.stars, 30); end if;
  if v_kind in ('steal','swap') then
    insert into treasure_log(room_id, player_id, q_idx, kind) values (r.id, p.id, r.current_idx, v_kind || '_pending');
    return json_build_object('kind', v_kind, 'pending', true, 'stars', p.stars,
      'targets', coalesce((select json_agg(json_build_object('id', id, 'nickname', nickname, 'avatar', avatar, 'stars', stars) order by stars desc)
                           from players where room_id = r.id and id <> p.id), '[]'::json));
  end if;
  insert into treasure_log(room_id, player_id, q_idx, kind, delta) values (r.id, p.id, r.current_idx, v_kind, d);
  update players set stars = stars + d where id = p.id;
  return json_build_object('kind', v_kind, 'delta', d, 'stars', p.stars + d);
end $$;

