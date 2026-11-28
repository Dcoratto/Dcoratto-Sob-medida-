-- Filter only the customer response. Stored versions and accepted snapshots keep their original data.
create or replace function app_private.public_quote_snapshot_without_square_meters(p_value jsonb, p_display_text boolean default false)
returns jsonb
language plpgsql
immutable
strict
security invoker
set search_path = ''
as $$
begin
  case jsonb_typeof(p_value)
    when 'object' then
      return coalesce((
        select jsonb_object_agg(key, case
          when key in ('imageUrl', 'logoUrl', 'pieceIds', 'pieceDeltas', 'selections') then value
          else app_private.public_quote_snapshot_without_square_meters(value, key in (
            'name', 'heroTitle', 'heroSubtitle', 'environment', 'description', 'label', 'dimensionsLabel',
            'material', 'materialName', 'notes', 'commercialNotes', 'defaultNotes', 'highlights', 'reviewReason'
          ))
        end)
        from jsonb_each(p_value)
        where key not in ('area', 'unitArea', 'totalArea', 'pricePerM2', 'standardPrice', 'minimumPrice', 'customPriceInput')
      ), '{}'::jsonb);
    when 'array' then
      return coalesce((
        select jsonb_agg(app_private.public_quote_snapshot_without_square_meters(value, p_display_text) order by ordinality)
        from jsonb_array_elements(p_value) with ordinality
      ), '[]'::jsonb);
    when 'string' then
      if not p_display_text then return p_value; end if;
      -- Cover explicit measurements and rates written in commercial notes and descriptions.
      return to_jsonb(regexp_replace(
        p_value #>> '{}',
        '(R\$[[:space:]]*)?\m[0-9]+([.,][0-9]+)*[[:space:]]*((/|por)[[:space:]]*)?(m[[:space:]]*(²|\^?2)|metros?[[:space:]]+quadrados?)(\M|(?=[[:space:][:punct:]]|$))',
        '—', 'gi'
      ));
    else
      return p_value;
  end case;
end;
$$;

revoke all on function app_private.public_quote_snapshot_without_square_meters(jsonb, boolean) from public, anon, authenticated;

create or replace function public.get_public_quote_presentation(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_payload jsonb;
  v_selection jsonb;
begin
  v_payload := app_private.get_public_quote_presentation_alternatives_base(p_token);
  if v_payload ->> 'state' = 'available' and v_payload #>> '{meta,acceptedAt}' is not null then
    select accepted_snapshot -> 'materialSelection' into v_selection from public.quote_presentation_acceptances
    where version_id = (v_payload #>> '{meta,versionId}')::uuid;
    if v_selection is not null then v_payload := jsonb_set(v_payload, '{snapshot,materialSelection}', v_selection); end if;
  end if;
  if v_payload ->> 'state' = 'available' then
    v_payload := jsonb_set(
      v_payload, '{snapshot}',
      app_private.public_quote_snapshot_without_square_meters((v_payload -> 'snapshot') - 'materialSourceFingerprint')
    );
  end if;
  return v_payload;
end;
$$;
