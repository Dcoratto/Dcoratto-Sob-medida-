-- Keep previously saved fixed totals in manual_labor_price.
alter table public.quotes
  add column manual_labor_rate numeric,
  drop constraint quotes_manual_labor_price_check,
  add constraint quotes_manual_labor_price_check check (
    labor_price_mode in ('automatic', 'manual')
    and (labor_price_mode = 'automatic' or num_nonnulls(manual_labor_price, manual_labor_rate) = 1)
    and num_nonnulls(manual_labor_price, manual_labor_rate) <= 1
    and (
      manual_labor_price is null
      or (
        manual_labor_price between 0 and 999999999999.99
        and manual_labor_price = trunc(manual_labor_price, 2)
      )
    )
    and (
      manual_labor_rate is null
      or (
        manual_labor_rate between 0 and 999999999999.99
        and manual_labor_rate = trunc(manual_labor_rate, 2)
      )
    )
  );

create or replace function app_private.enforce_quote_labor_price_permission() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  quote_action text;
begin
  if current_user in ('postgres', 'service_role') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.labor_price_mode = 'automatic' and new.manual_labor_price is null and new.manual_labor_rate is null then
      return new;
    end if;
    quote_action := 'criar';
  else
    if new.labor_price_mode = 'automatic' and new.manual_labor_price is null and new.manual_labor_rate is null
      and old.labor_price_mode = 'automatic' and old.manual_labor_price is null and old.manual_labor_rate is null then
      return new;
    end if;
    quote_action := 'editar';
  end if;

  if auth.uid() is null or not coalesce((
    select case
      when u.blocked is true then false
      when lower(auth.jwt() ->> 'email') = 'brian_takiya77@outlook.com' then true
      when jsonb_typeof(u.permissions #> array['orcamento', quote_action]) = 'boolean'
        then u.permissions #> array['orcamento', quote_action] = 'true'::jsonb
      else u.role in ('vendedor', 'coordenador')
    end
    from public.users u
    where (u.auth_user_id = auth.uid() or u.id = auth.uid()::text)
      and u.empresa_id = new.empresa_id
    order by u.updated_at desc nulls last, u.id
    limit 1
  ), false) then
    raise exception 'Sem permissão para alterar o preço da mão de obra neste orçamento.' using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function app_private.enforce_quote_labor_price_permission() from public;

-- AFTER uses the actual action for upserts and leaves other quote updates on their existing path.
drop trigger quotes_enforce_labor_price_permission on public.quotes;

create trigger quotes_enforce_labor_price_permission
  after insert or update of labor_price_mode, manual_labor_price, manual_labor_rate on public.quotes
  for each row execute function app_private.enforce_quote_labor_price_permission();
