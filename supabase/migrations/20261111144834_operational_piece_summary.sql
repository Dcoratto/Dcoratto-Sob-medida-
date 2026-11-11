-- Add only aggregated piece counts to the existing board response.
create or replace function app_private.operational_board(p_filter jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; settings jsonb; today date:=(now() at time zone 'America/Sao_Paulo')::date; week_start date; off int:=coalesce((p_filter->>'offset')::int,0);
begin
  if not app_private.operational_permission('visualizar') then raise exception 'Sem permissao'; end if;
  if octet_length(p_filter::text)>2000 or off<0 or off>100000 then raise exception 'Filtro invalido'; end if;
  week_start:=today-(extract(isodow from today)::int-1);
  insert into public.operational_settings(empresa_id) values(app_private.current_empresa_id()) on conflict do nothing;
  select to_jsonb(s)-'empresa_id'-'updated_at' into settings from public.operational_settings s where empresa_id=app_private.current_empresa_id();
  with cards as materialized(select * from app_private.operational_cards()), piece_counts as (
    select coalesce(op.stage,'sold') as stage,op.installed_at is not null as installed,count(*) as quantity
    from public.client_contract_pieces p
    join cards c on c.contract_id=p.contract_id and c.stage<>'completed'
    left join public.operational_pieces op on op.piece_id=p.id and op.contract_id=p.contract_id and op.empresa_id=p.empresa_id
    where p.empresa_id=app_private.current_empresa_id() and p.deleted_at is null
    group by coalesce(op.stage,'sold'),op.installed_at is not null
  ), filtered as (
    select * from cards where (coalesce(p_filter->>'search','')='' or client_name ilike '%'||(p_filter->>'search')||'%' or contract_number ilike '%'||(p_filter->>'search')||'%')
      and (coalesce(p_filter->>'stage','')='' or stage=p_filter->>'stage')
      and (coalesce(p_filter->>'priority','')='' or priority=p_filter->>'priority')
      and (coalesce((p_filter->>'completed')::boolean,false) or stage<>'completed' or p_filter->>'stage'='completed')
      and case coalesce(p_filter->>'situation','') when 'late' then remaining_days<0 when 'blocked' then blocked or dependent_count>0
        when 'measurement' then measurement_date::date between week_start and week_start+6
        when 'installation' then installation_date::date between week_start and week_start+6
        when 'ongoing' then stage<>'completed' else true end
  ), page as (select * from filtered order by case priority when 'urgent' then 0 when 'high' then 1 else 2 end,contract_number,contract_id limit 100 offset off)
  select jsonb_build_object('cards',coalesce((select jsonb_agg(to_jsonb(page)) from page),'[]'::jsonb),'total',(select count(*) from filtered),'settings',settings,
    'piece_summary',jsonb_build_object(
      'pending',coalesce((select sum(quantity) from piece_counts where not installed),0),
      'installed',coalesce((select sum(quantity) from piece_counts where installed),0),
      'stages',coalesce((select jsonb_object_agg(stage,quantity) from piece_counts where not installed),'{}'::jsonb)),
    'indicators',jsonb_build_object('ongoing',count(*) filter(where stage<>'completed'),'late',count(*) filter(where remaining_days<0 and stage<>'completed'),'blocked',count(*) filter(where (blocked or dependent_count>0) and stage<>'completed'),'measurement',count(*) filter(where measurement_date::date between week_start and week_start+6),'installation',count(*) filter(where installation_date::date between week_start and week_start+6))) into result from cards;
  return result;
end $$;

