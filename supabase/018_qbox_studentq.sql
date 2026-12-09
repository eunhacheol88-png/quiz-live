-- 익명 질문함 + 학생이 내는 퀴즈
-- 학생 화면에는 익명, 강사 화면에는 누가 올렸는지 보여요. 강사가 허용해야 다른 학생에게 보여요.

create table if not exists public.room_questions (
  id bigserial primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  player_id uuid references public.players(id) on delete set null,
  text text not null,
  status text not null default 'pending',          -- pending(확인 중), shown(보임), answered(답변 완료), rejected(거절)
  likes int not null default 0,
  created_at timestamptz not null default now());
create table if not exists public.room_question_likes (
  question_id bigint not null references public.room_questions(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  primary key (question_id, player_id));
alter table public.room_questions enable row level security;
alter table public.room_question_likes enable row level security;
create index if not exists room_questions_room on public.room_questions(room_id);

create or replace function public.ask_question(p_player uuid, p_secret uuid, p_text text) returns json
language plpgsql security definer set search_path = public as $$
declare p players; r rooms; t text; n int;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then raise exception 'gone'; end if;
  select * into r from rooms where id = p.room_id;
  if r.status = 'ended' or coalesce((r.settings->>'qbox')::boolean, true) = false then raise exception 'closed'; end if;
  t := left(trim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')), 200);
  if t = '' then raise exception 'bad_payload'; end if;
  select count(*) into n from room_questions where player_id = p.id and created_at > now() - interval '1 minute';
  if n >= 3 then raise exception 'too_fast'; end if;
  insert into room_questions(room_id, player_id, text, status)
    values (r.id, p.id, t, case when coalesce((r.settings->>'qbox_auto')::boolean, false) then 'shown' else 'pending' end);
  return json_build_object('ok', true, 'auto', coalesce((r.settings->>'qbox_auto')::boolean, false));
end $$;

create or replace function public.like_question(p_player uuid, p_secret uuid, p_qid bigint) returns json
language plpgsql security definer set search_path = public as $$
declare p players; q room_questions;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then raise exception 'gone'; end if;
  select * into q from room_questions where id = p_qid and room_id = p.room_id and status in ('shown','answered');
  if q.id is null then raise exception 'not_found'; end if;
  if exists(select 1 from room_question_likes where question_id = q.id and player_id = p.id) then
    delete from room_question_likes where question_id = q.id and player_id = p.id;
  else
    insert into room_question_likes(question_id, player_id) values (q.id, p.id);
  end if;
  update room_questions set likes = (select count(*) from room_question_likes where question_id = q.id) where id = q.id;
  return json_build_object('ok', true);
end $$;

-- 학생용: 허용된 질문(익명) + 내가 올린 확인 중 질문
create or replace function public.player_questions(p_player uuid, p_secret uuid) returns json
language plpgsql security definer set search_path = public as $$
declare p players;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then raise exception 'gone'; end if;
  return coalesce((select json_agg(json_build_object('id', q.id, 'text', q.text, 'status', q.status, 'likes', q.likes,
      'mine', q.player_id = p.id, 'liked', exists(select 1 from room_question_likes l where l.question_id = q.id and l.player_id = p.id))
      order by (q.status = 'answered'), q.likes desc, q.id desc)
    from room_questions q where q.room_id = p.room_id and (q.status in ('shown','answered') or (q.player_id = p.id and q.status = 'pending'))), '[]'::json);
end $$;

-- 강사용: 누가 올렸는지까지
create or replace function public.host_questions(p_token uuid) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where host_token = p_token;
  if r.id is null then raise exception 'not_found'; end if;
  return coalesce((select json_agg(json_build_object('id', q.id, 'text', q.text, 'status', q.status, 'likes', q.likes, 'who', pl.nickname, 'at', q.created_at)
      order by q.likes desc, q.id desc)
    from room_questions q left join players pl on pl.id = q.player_id where q.room_id = r.id and q.status <> 'rejected'), '[]'::json);
end $$;

create or replace function public.host_question_set(p_token uuid, p_qid bigint, p_status text) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where host_token = p_token;
  if r.id is null then raise exception 'not_found'; end if;
  if p_status not in ('pending','shown','answered','rejected') then raise exception 'bad_payload'; end if;
  update room_questions set status = p_status where id = p_qid and room_id = r.id;
  return host_questions(p_token);
end $$;

-- ---------- 학생이 내는 퀴즈 ----------
create table if not exists public.student_quiz (
  id bigserial primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  player_id uuid references public.players(id) on delete set null,
  q jsonb not null,
  status text not null default 'pending',          -- pending, added, rejected
  created_at timestamptz not null default now());
alter table public.student_quiz enable row level security;
create index if not exists student_quiz_room on public.student_quiz(room_id);

create or replace function public.submit_student_quiz(p_player uuid, p_secret uuid, p_q jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare p players; r rooms; t text; typ text; ch jsonb; c int; n int; q jsonb;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then raise exception 'gone'; end if;
  select * into r from rooms where id = p.room_id;
  if r.status = 'ended' or not coalesce((r.settings->>'student_quiz')::boolean, false) then raise exception 'closed'; end if;
  select count(*) into n from student_quiz where player_id = p.id and created_at > now() - interval '1 minute';
  if n >= 2 then raise exception 'too_fast'; end if;
  typ := p_q->>'type'; t := left(trim(coalesce(p_q->>'text', '')), 150);
  c := (p_q->>'correct')::int;
  if t = '' or typ not in ('mc','ox') then raise exception 'bad_payload'; end if;
  if typ = 'ox' then ch := '["O","X"]'::jsonb; if c not in (0, 1) then raise exception 'bad_payload'; end if;
  else
    select coalesce(jsonb_agg(left(trim(v), 60)), '[]'::jsonb) into ch from jsonb_array_elements_text(coalesce(p_q->'choices', '[]'::jsonb)) v where trim(v) <> '';
    if jsonb_array_length(ch) < 2 or jsonb_array_length(ch) > 4 or c is null or c < 0 or c >= jsonb_array_length(ch) then raise exception 'bad_payload'; end if;
  end if;
  q := jsonb_build_object('type', typ, 'text', t, 'image', '', 'choices', ch, 'correct', jsonb_build_array(c),
    'time', case when typ = 'ox' then 15 else 20 end, 'score', 'normal');
  if coalesce(trim(p_q->>'explanation'), '') <> '' then q := q || jsonb_build_object('explanation', left(trim(p_q->>'explanation'), 150)); end if;
  insert into student_quiz(room_id, player_id, q) values (r.id, p.id, q);
  return json_build_object('ok', true);
end $$;

create or replace function public.host_student_quiz(p_token uuid) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where host_token = p_token;
  if r.id is null then raise exception 'not_found'; end if;
  return coalesce((select json_agg(json_build_object('id', s.id, 'q', s.q, 'status', s.status, 'who', pl.nickname) order by s.id desc)
    from student_quiz s left join players pl on pl.id = s.player_id where s.room_id = r.id and s.status <> 'rejected'), '[]'::json);
end $$;

-- 허용: 다음 문제로(next) 또는 맨 끝에(end) 넣어요. 출제자 이름을 문제에 붙여요.
create or replace function public.host_add_student_quiz(p_token uuid, p_id bigint, p_where text) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms; s student_quiz; who text; q jsonb; pos int; n int; ov jsonb := '{}'::jsonb; k text; v jsonb; rq jsonb;
begin
  select * into r from rooms where host_token = p_token for update;
  if r.id is null then raise exception 'not_found'; end if;
  select * into s from student_quiz where id = p_id and room_id = r.id;
  if s.id is null then raise exception 'not_found'; end if;
  if p_where = 'reject' then update student_quiz set status = 'rejected' where id = s.id; return host_student_quiz(p_token); end if;
  if s.status = 'added' then return host_student_quiz(p_token); end if;
  select nickname into who from players where id = s.player_id;
  q := s.q || jsonb_build_object('by', coalesce(who, '학생'));
  n := jsonb_array_length(r.questions);
  pos := case when p_where = 'next' then greatest(r.current_idx + 1, 0) else n end;
  if pos >= n then
    update rooms set questions = questions || jsonb_build_array(q), updated_at = now() where id = r.id;
  else
    -- 뒤로 밀리는 문제의 점수 반영 설정과 패자부활전 번호도 함께 밀어요
    for k, v in select * from jsonb_each(coalesce(r.settings->'score_override', '{}'::jsonb)) loop
      ov := ov || jsonb_build_object(case when k::int >= pos then (k::int + 1)::text else k end, v);
    end loop;
    select coalesce(jsonb_agg(case when e::int >= pos then e::int + 1 else e::int end), '[]'::jsonb) into rq
      from jsonb_array_elements_text(coalesce(r.settings->'revival_qs', '[]'::jsonb)) e;
    update rooms set
      questions = (select jsonb_agg(x.v order by x.o) from (
          select e.v, (case when e.i - 1 < pos then (e.i - 1)::numeric else (e.i - 1) + 1 end) as o from jsonb_array_elements(r.questions) with ordinality as e(v, i)
          union all select q, pos::numeric) x),
      settings = settings || jsonb_build_object('score_override', ov, 'revival_qs', rq),
      updated_at = now()
    where id = r.id;
  end if;
  update student_quiz set status = 'added' where id = s.id;
  return host_student_quiz(p_token);
end $$;

grant execute on function public.ask_question(uuid, uuid, text), public.like_question(uuid, uuid, bigint), public.player_questions(uuid, uuid),
  public.host_questions(uuid), public.host_question_set(uuid, bigint, text),
  public.submit_student_quiz(uuid, uuid, jsonb), public.host_student_quiz(uuid), public.host_add_student_quiz(uuid, bigint, text) to anon, authenticated;
