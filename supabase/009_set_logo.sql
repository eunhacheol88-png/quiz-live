-- 퀴즈 세트마다 로고를 따로 저장 (다른 세트에 로고가 따라가지 않게)
alter table quiz_sets add column if not exists logo text;

create or replace function public.admin_list_sets(p_pin text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  return coalesce((select json_agg(json_build_object('id', id, 'title', title,
      'count', jsonb_array_length(questions), 'updated_at', updated_at, 'logo', logo) order by updated_at desc)
    from quiz_sets), '[]'::json);
end $$;

create or replace function public.admin_set_logo(p_pin text, p_id uuid, p_logo text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_pin) then raise exception 'bad_pin'; end if;
  if p_logo is not null and p_logo <> '' and p_logo !~ '^https://' then raise exception 'bad_input'; end if;
  update quiz_sets set logo = nullif(left(coalesce(p_logo, ''), 500), '') where id = p_id;
  return found;
end $$;
grant execute on function public.admin_set_logo(text, uuid, text) to anon, authenticated;
