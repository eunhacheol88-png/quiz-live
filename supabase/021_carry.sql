-- 학생 문제 보관함(다른 반에서 골라 넣기) + 질문 답변 모음(비슷한 질문이 오면 예전 답 불러오기)

-- 방이 어느 세트에서 나왔는지 기억해요
create or replace function public.host_create_room(p_pin text, p_set_id uuid, p_settings jsonb) returns json
language plpgsql security definer set search_path to 'public' as $function$
declare v_pin text; v_room rooms; s quiz_sets; tries int := 0; qs jsonb;
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  select * into s from quiz_sets where id = p_set_id;
  if s.id is null then raise exception 'not_found'; end if;
  if jsonb_array_length(s.questions) = 0 then raise exception 'empty_set'; end if;
  qs := s.questions;
  if coalesce((p_settings->>'warmup')::boolean, false) then
    qs := jsonb_build_array(jsonb_build_object('type','ox','text','(연습) 휴대폰에서 O를 눌러 보세요','image','',
      'choices', jsonb_build_array('O','X'), 'correct', jsonb_build_array(0), 'time', 20, 'score','practice', 'rank', false,
      'explanation','이렇게 누르면 답이 제출돼요. 연습 문제라 점수에는 들어가지 않아요.')) || qs;
  end if;
  delete from rooms where created_at < now() - interval '3 days';
  update rooms set status = 'ended' where status <> 'ended' and updated_at < now() - interval '12 hours';
  loop
    v_pin := lpad((floor(random()*900000)+100000)::int::text, 6, '0');
    exit when not exists(select 1 from rooms where pin = v_pin and status <> 'ended');
    tries := tries + 1; if tries > 50 then raise exception 'pin_fail'; end if;
  end loop;
  insert into rooms(pin, set_title, questions, settings)
    values (v_pin, s.title, qs, coalesce(p_settings,'{}'::jsonb) || jsonb_build_object('set_id', s.id)) returning * into v_room;
  return json_build_object('room_id', v_room.id, 'room_pin', v_room.pin, 'host_token', v_room.host_token);
end $function$;

-- ---------- 비슷한 정도 (두 글자 조각이 얼마나 겹치는지, 0~1) ----------
create or replace function public._bigrams(t text) returns text[]
language sql immutable as $$
  select coalesce(array_agg(distinct substr(s, i, 2)), '{}') from (select regexp_replace(lower(coalesce(t, '')), '[^[:alnum:]가-힣]', '', 'g') as s) x,
    generate_series(1, greatest(length(x.s) - 1, 0)) i
$$;
create or replace function public._sim(a text[], b text[]) returns numeric
language sql immutable as $$
  select case when cardinality(a) = 0 or cardinality(b) = 0 then 0
    else 2 * (select count(*) from unnest(a) x where x = any(b))::numeric / (cardinality(a) + cardinality(b)) end
$$;

-- ---------- 질문 답변 모음 ----------
alter table public.room_questions add column if not exists answer text;
create table if not exists public.qa_bank (
  id bigserial primary key,
  set_id uuid references public.quiz_sets(id) on delete set null,
  set_title text,
  question text not null,
  answer text not null,
  grams text[] not null default '{}',
  uses int not null default 0,
  src_id bigint unique,
  created_at timestamptz not null default now());
alter table public.qa_bank enable row level security;

-- 강사가 답을 적으면 질문에 붙고(학생에게 보임) 답변 모음에도 남아요
create or replace function public.host_answer_question(p_token uuid, p_qid bigint, p_answer text, p_bank bigint default null) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms; q room_questions; a text;
begin
  select * into r from rooms where host_token = p_token;
  if r.id is null then raise exception 'not_found'; end if;
  select * into q from room_questions where id = p_qid and room_id = r.id;
  if q.id is null then raise exception 'not_found'; end if;
  a := left(trim(coalesce(p_answer, '')), 600);
  if a = '' then raise exception 'bad_payload'; end if;
  update room_questions set answer = a, status = 'answered' where id = q.id;
  if p_bank is not null then update qa_bank set uses = uses + 1 where id = p_bank; end if;
  insert into qa_bank(set_id, set_title, question, answer, grams, src_id)
    values (nullif(r.settings->>'set_id', '')::uuid, r.set_title, q.text, a, _bigrams(q.text), q.id)
    on conflict (src_id) do update set answer = excluded.answer;
  return host_questions(p_token);
end $$;

-- 강사용 목록: 답과 비슷한 예전 질문(답 포함)까지
create or replace function public.host_questions(p_token uuid) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where host_token = p_token;
  if r.id is null then raise exception 'not_found'; end if;
  return coalesce((select json_agg(json_build_object('id', q.id, 'text', q.text, 'status', q.status, 'likes', q.likes, 'who', pl.nickname, 'at', q.created_at,
        'answer', q.answer,
        'similar', case when q.answer is null then (select json_agg(s) from (
            select b.id, b.question, b.answer, b.set_title, round(_sim(_bigrams(q.text), b.grams), 2) as score
            from qa_bank b where b.src_id is distinct from q.id and _sim(_bigrams(q.text), b.grams) >= 0.4
            order by _sim(_bigrams(q.text), b.grams) desc, b.uses desc limit 2) s) else null end)
      order by q.likes desc, q.id desc)
    from room_questions q left join players pl on pl.id = q.player_id where q.room_id = r.id and q.status <> 'rejected'), '[]'::json);
end $$;

-- 학생용: 답도 함께 (이름 없이)
create or replace function public.player_questions(p_player uuid, p_secret uuid) returns json
language plpgsql security definer set search_path = public as $$
declare p players; r rooms; hide boolean;
begin
  select * into p from players where id = p_player and secret = p_secret;
  if p.id is null then raise exception 'gone'; end if;
  select * into r from rooms where id = p.room_id;
  hide := coalesce((r.settings->>'qbox_hide')::boolean, false);
  return coalesce((select json_agg(json_build_object('id', q.id, 'text', q.text, 'status', q.status, 'likes', q.likes, 'answer', q.answer,
      'mine', q.player_id = p.id, 'liked', exists(select 1 from room_question_likes l where l.question_id = q.id and l.player_id = p.id))
      order by (q.status = 'answered'), (q.status = 'later'), q.likes desc, q.id desc)
    from room_questions q where q.room_id = p.room_id and (
      (not hide and q.status in ('shown','answered','later')) or (q.player_id = p.id and q.status <> 'rejected'))), '[]'::json);
end $$;

-- ---------- 학생 문제 보관함 ----------
create table if not exists public.quiz_bank (
  id bigserial primary key,
  set_id uuid references public.quiz_sets(id) on delete set null,
  set_title text,
  q jsonb not null,
  who text,
  src_id bigint unique,
  created_at timestamptz not null default now());
alter table public.quiz_bank enable row level security;

create or replace function public.host_student_quiz(p_token uuid) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where host_token = p_token;
  if r.id is null then raise exception 'not_found'; end if;
  return coalesce((select json_agg(json_build_object('id', s.id, 'q', s.q, 'status', s.status, 'who', pl.nickname,
        'saved', exists(select 1 from quiz_bank b where b.src_id = s.id)) order by s.id desc)
    from student_quiz s left join players pl on pl.id = s.player_id where s.room_id = r.id and s.status <> 'rejected'), '[]'::json);
end $$;

create or replace function public.host_save_student_quiz(p_token uuid, p_id bigint) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms; s student_quiz; who text;
begin
  select * into r from rooms where host_token = p_token;
  if r.id is null then raise exception 'not_found'; end if;
  select * into s from student_quiz where id = p_id and room_id = r.id;
  if s.id is null then raise exception 'not_found'; end if;
  select nickname into who from players where id = s.player_id;
  insert into quiz_bank(set_id, set_title, q, who, src_id) values (nullif(r.settings->>'set_id', '')::uuid, r.set_title, s.q, who, s.id)
    on conflict (src_id) do nothing;
  return host_student_quiz(p_token);
end $$;

-- 보관함 목록 (지금 세트에서 나온 문제 먼저)
create or replace function public.host_quiz_bank(p_token uuid) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where host_token = p_token;
  if r.id is null then raise exception 'not_found'; end if;
  return coalesce((select json_agg(json_build_object('id', b.id, 'q', b.q, 'who', b.who, 'set_title', b.set_title,
        'same', b.set_id::text = r.settings->>'set_id',
        'used', exists(select 1 from jsonb_array_elements(r.questions) e where e->>'bank_id' = b.id::text)) order by (b.set_id::text = r.settings->>'set_id') desc, b.id desc)
    from quiz_bank b), '[]'::json);
end $$;

-- 문제를 방에 넣는 공통 부분 (다음 문제로 또는 맨 끝에)
create or replace function public._room_insert_q(r rooms, q jsonb, p_where text) returns void
language plpgsql security definer set search_path = public as $$
declare pos int; n int; ov jsonb := '{}'::jsonb; k text; v jsonb; rq jsonb;
begin
  n := jsonb_array_length(r.questions);
  pos := case when p_where = 'next' then greatest(r.current_idx + 1, 0) else n end;
  if pos >= n then
    update rooms set questions = questions || jsonb_build_array(q), updated_at = now() where id = r.id;
  else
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
end $$;

create or replace function public.host_add_student_quiz(p_token uuid, p_id bigint, p_where text) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms; s student_quiz; who text;
begin
  select * into r from rooms where host_token = p_token for update;
  if r.id is null then raise exception 'not_found'; end if;
  select * into s from student_quiz where id = p_id and room_id = r.id;
  if s.id is null then raise exception 'not_found'; end if;
  if p_where = 'reject' then update student_quiz set status = 'rejected' where id = s.id; return host_student_quiz(p_token); end if;
  if s.status = 'added' then return host_student_quiz(p_token); end if;
  select nickname into who from players where id = s.player_id;
  perform _room_insert_q(r, s.q || jsonb_build_object('by', coalesce(who, '학생')), p_where);
  update student_quiz set status = 'added' where id = s.id;
  return host_student_quiz(p_token);
end $$;

-- 보관함 문제를 지금 수업에 넣기
create or replace function public.host_add_bank_quiz(p_token uuid, p_bank bigint, p_where text) returns json
language plpgsql security definer set search_path = public as $$
declare r rooms; b quiz_bank;
begin
  select * into r from rooms where host_token = p_token for update;
  if r.id is null then raise exception 'not_found'; end if;
  select * into b from quiz_bank where id = p_bank;
  if b.id is null then raise exception 'not_found'; end if;
  perform _room_insert_q(r, b.q || jsonb_build_object('by', coalesce(b.who, '학생'), 'bank_id', b.id), p_where);
  return host_quiz_bank(p_token);
end $$;

-- ---------- 문제 편집기에서 보관함 관리 ----------
create or replace function public.admin_quiz_bank(p_pin text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  return coalesce((select json_agg(json_build_object('id', id, 'q', q, 'who', who, 'set_title', set_title, 'at', created_at) order by id desc) from quiz_bank), '[]'::json);
end $$;
create or replace function public.admin_quiz_bank_delete(p_pin text, p_id bigint) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  delete from quiz_bank where id = p_id; return found;
end $$;
create or replace function public.admin_qa_bank(p_pin text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  return coalesce((select json_agg(json_build_object('id', id, 'question', question, 'answer', answer, 'set_title', set_title, 'uses', uses, 'at', created_at) order by id desc) from qa_bank), '[]'::json);
end $$;
create or replace function public.admin_qa_save(p_pin text, p_id bigint, p_answer text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  if coalesce(trim(p_answer), '') = '' then delete from qa_bank where id = p_id;
  else update qa_bank set answer = left(trim(p_answer), 600) where id = p_id; end if;
  return found;
end $$;

grant execute on function public.host_answer_question(uuid, bigint, text, bigint), public.host_save_student_quiz(uuid, bigint), public.host_quiz_bank(uuid),
  public.host_add_bank_quiz(uuid, bigint, text), public.admin_quiz_bank(text), public.admin_quiz_bank_delete(text, bigint),
  public.admin_qa_bank(text), public.admin_qa_save(text, bigint, text) to anon, authenticated;
