-- Detalle de las comisiones del esquema anterior, pedido por pedido: cómo se
-- clasificó cada entrega (asesora, Shopify, IA o sin dato) y por qué, para
-- poder revisar el cálculo cliente por cliente.

-- Corrige el cruce por celular: comparaba la fecha en que el pedido se cargó
-- al CRM (created_at), y todo lo importado de la planilla tiene la misma. Ahora
-- usa la fecha real del pedido: la F. registro (F. creación también puede ser
-- la de la carga si la planilla no la traía).
create or replace function public.fecha_real_de_pedido(p public.pedidos)
returns timestamptz language sql stable as $$
  select coalesce((p.fecha_registro::timestamp at time zone 'America/Lima'), p.fecha_creacion, p.created_at);
$$;

create or replace function public.es_de_shopify(p public.pedidos)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p.canal, '') ilike '%shopify%'
      or p.shopify_id is not null
      or coalesce(p.nota, '') ~* 'shopify'
      or coalesce(p.extra, '{}'::jsonb) ? 'SHOPIFY PEDIDO'
      or (coalesce(p.celular, '') <> '' and exists (
            select 1 from public.pedidos s
            where s.workspace_id = p.workspace_id and s.id <> p.id
              and s.celular = p.celular
              and (coalesce(s.canal, '') ilike '%shopify%' or s.shopify_id is not null)
              and public.fecha_real_de_pedido(s) between public.fecha_real_de_pedido(p) - interval '15 days'
                                                    and public.fecha_real_de_pedido(p) + interval '15 days'));
$$;

create or replace function public.comisiones_detalle(ws uuid, desde date, hasta date, persona text)
returns table (
  id uuid, codigo text, fecha_registro date, cliente text, celular text, pedido text, monto numeric,
  destino text, tipo_venta text, cerrado_por text, canal text, clasificacion text, motivo text
)
language plpgsql stable security definer set search_path = public as $$
declare
  rol text := public.rol_de_venta(ws);
  quien text := upper(trim(persona));
begin
  if rol is null then
    raise exception 'No eres parte de este equipo.';
  end if;
  if rol not in ('admin', 'encargado') and quien <> public.mi_alias(ws) then
    raise exception 'Sólo puedes ver tu propio detalle.';
  end if;

  return query
  select p.id, p.codigo, p.fecha_registro::date, p.cliente, p.celular, p.pedido, p.monto,
         case when p.destino ilike 'provincia' then 'PROVINCIA' else 'LIMA' end,
         coalesce(p.tipo_venta, ''), coalesce(p.cerrado_por, ''), coalesce(p.canal, ''),
         -- Igual que comisiones_del_mes: Shopify primero, después lo que dice "cerrado por".
         case when public.es_de_shopify(p) then 'SHOPIFY'
              when coalesce(p.cerrado_por, '') ~* '\mIA\M' then 'IA'
              when coalesce(p.cerrado_por, '') ~* 'ASESOR' then 'ASESOR'
              else '' end,
         -- En qué dato se basó (en el mismo orden en que se revisa).
         case when coalesce(p.canal, '') ilike '%shopify%' then 'Shopify: canal ' || p.canal
              when p.shopify_id is not null then 'Shopify: lo creó la tienda (pedido ' || coalesce(p.extra->>'SHOPIFY PEDIDO', p.shopify_id) || ')'
              when coalesce(p.nota, '') ~* 'shopify' then 'Shopify: la nota dice "' || left(substring(p.nota from '(?i)[^\n·]*shopify[^\n·]*'), 80) || '"'
              when coalesce(p.extra, '{}'::jsonb) ? 'SHOPIFY PEDIDO' then 'Shopify: pedido ' || (p.extra->>'SHOPIFY PEDIDO')
              when s.codigo is not null then 'Shopify: mismo celular que ' || s.codigo || ' (pedido de Shopify del '
                                              || to_char(s.fecha at time zone 'America/Lima', 'DD/MM') || ')'
              when coalesce(trim(p.cerrado_por), '') <> '' then 'Cerrado por: ' || p.cerrado_por
              else 'No tiene "cerrado por"' end
  from public.pedidos p
  left join lateral (
    select x.codigo, public.fecha_real_de_pedido(x) as fecha
    from public.pedidos x
    where x.workspace_id = p.workspace_id and x.id <> p.id
      and coalesce(p.celular, '') <> '' and x.celular = p.celular
      and (coalesce(x.canal, '') ilike '%shopify%' or x.shopify_id is not null)
      and public.fecha_real_de_pedido(x) between public.fecha_real_de_pedido(p) - interval '15 days'
                                            and public.fecha_real_de_pedido(p) + interval '15 days'
    order by abs(extract(epoch from public.fecha_real_de_pedido(x) - public.fecha_real_de_pedido(p)))
    limit 1
  ) s on true
  where p.workspace_id = ws
    and not coalesce(p.es_prueba, false)
    and coalesce(p.tipo_pedido, 'VENTA') = 'VENTA'
    and p.fecha_registro between desde and hasta
    and upper(trim(p.asesor)) = quien
    and p.estado = 'ENTREGADO'
  order by p.codigo;
end;
$$;

grant execute on function public.comisiones_detalle(uuid, date, date, text) to authenticated;
