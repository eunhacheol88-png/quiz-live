-- 문제 은행: 퀴즈 세트를 폴더로 나누고, 모든 세트에서 문제를 찾아 가져와요
alter table public.quiz_sets add column if not exists folder text;

create or replace function public.admin_list_sets(p_pin text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  return coalesce((select json_agg(json_build_object('id', id, 'title', title,
      'count', jsonb_array_length(questions), 'updated_at', updated_at, 'logo', logo, 'folder', folder) order by updated_at desc)
    from quiz_sets), '[]'::json);
end $$;

create or replace function public.admin_set_folder(p_pin text, p_id uuid, p_folder text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  update quiz_sets set folder = nullif(left(trim(coalesce(p_folder, '')), 40), '') where id = p_id;   -- 고친 날은 그대로 둬요
  return found;
end $$;

-- 모든 세트에서 문제 찾기 (문제 글, 보기, 외치기 단어, 세트 이름으로)
create or replace function public.admin_search_questions(p_pin text, p_q text) returns json
language plpgsql security definer set search_path = public as $$
declare k text := '%' || replace(replace(trim(coalesce(p_q, '')), '%', ''), '_', '') || '%';
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  return coalesce((select json_agg(x) from (
    select s.id as set_id, s.title as set_title, s.folder, (q.i - 1)::int as idx, q.v as q
    from quiz_sets s, jsonb_array_elements(s.questions) with ordinality as q(v, i)
    where trim(coalesce(p_q, '')) = '' or q.v->>'text' ilike k or q.v->>'word' ilike k or (q.v->'choices')::text ilike k or s.title ilike k
    order by s.updated_at desc, q.i
    limit 80) x), '[]'::json);
end $$;

grant execute on function public.admin_set_folder(text, uuid, text), public.admin_search_questions(text, text) to anon, authenticated;
