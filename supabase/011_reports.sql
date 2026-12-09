-- 결과 보고서: 수업이 끝나면(상태가 ended가 되면) 결과를 따로 보관해요. 방은 3일 뒤 지워져도 보고서는 1년 남아요.
create table if not exists public.room_reports (
  id uuid primary key default gen_random_uuid(),
  room_id uuid unique,
  title text, org text, mode text,
  played_at timestamptz, n_players int,
  data jsonb not null,
  created_at timestamptz not null default now());
alter table public.room_reports enable row level security;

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
    'territory', case when md = 'territory' then (_territory(r)::jsonb - 'feed') else null end);
end $$;

create or replace function public._save_report(r rooms) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid; n int;
begin
  if not exists(select 1 from answers where room_id = r.id) then return null; end if;
  select count(*) into n from players where room_id = r.id;
  insert into room_reports(room_id, title, org, mode, played_at, n_players, data)
    values (r.id, r.set_title, coalesce(r.settings->'theme'->>'org', r.set_title), coalesce(r.settings->>'mode','classic'), r.created_at, n, _build_report(r))
    on conflict (room_id) do update set n_players = excluded.n_players, data = excluded.data, org = excluded.org, created_at = now()
    returning id into v;
  delete from room_reports where created_at < now() - interval '365 days';
  return v;
end $$;

create or replace function public._report_on_end() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'ended' and old.status is distinct from 'ended' then
    begin perform _save_report(new); exception when others then null; end;   -- 보고서 저장이 실패해도 수업은 그대로 끝나요
  end if;
  return new;
end $$;
drop trigger if exists rooms_report_on_end on public.rooms;
create trigger rooms_report_on_end after update of status on public.rooms for each row execute function public._report_on_end();

-- 지금 바로 저장 (진행 중에도)
create or replace function public.host_save_report(p_token uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where host_token = p_token;
  if r.id is null then raise exception 'not_found'; end if;
  return _save_report(r);
end $$;

create or replace function public.admin_list_reports(p_pin text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  return coalesce((select json_agg(json_build_object('id', id, 'title', title, 'org', org, 'mode', mode, 'played_at', played_at, 'n_players', n_players,
      'n_q', jsonb_array_length(data->'questions')) order by played_at desc) from room_reports), '[]'::json);
end $$;

create or replace function public.admin_get_report(p_pin text, p_id uuid) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  return (select json_build_object('id', id, 'title', title, 'org', org, 'played_at', played_at, 'n_players', n_players, 'data', data) from room_reports where id = p_id);
end $$;

create or replace function public.admin_delete_report(p_pin text, p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  delete from room_reports where id = p_id;
  return found;
end $$;

grant execute on function public.host_save_report(uuid), public.admin_list_reports(text), public.admin_get_report(text, uuid), public.admin_delete_report(text, uuid) to anon, authenticated;
