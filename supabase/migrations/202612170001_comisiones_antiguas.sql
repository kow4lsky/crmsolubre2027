-- Comisiones del esquema anterior (septiembre y octubre de 2026): por tipo de
-- venta (Recuperaventas, Promoción 1, 2 y 3) y destino, sólo de lo cerrado por
-- la asesora. Postgres agrupa; la pantalla aplica las tarifas.

-- Un pedido de Shopify (tienda o landing): el cliente ya lo confirmó en la web,
-- así que no lo cerró la IA de Flujos. Se reconoce por el canal, la nota
-- "Origen Shopify", el número de Shopify, o el mismo celular que un pedido de
-- Shopify de ±15 días (cuando la asesora le creó otra ficha).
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
              and s.created_at between p.created_at - interval '15 days' and p.created_at + interval '15 days'));
$$;

grant execute on function public.es_de_shopify(public.pedidos) to authenticated;

create table if not exists public.comision_tarifas (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  tarifas jsonb not null default '{}'::jsonb,
  actualizado_at timestamptz not null default now()
);

alter table public.comision_tarifas enable row level security;
drop policy if exists "comision_tarifas: ver" on public.comision_tarifas;
create policy "comision_tarifas: ver" on public.comision_tarifas for select to authenticated
  using (public.rol_de_venta(workspace_id) is not null);

create or replace function public.guardar_comision_tarifas(ws uuid, valores jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.rol_de_venta(ws) is distinct from 'admin' then
    raise exception 'Sólo el administrador define las tarifas.';
  end if;
  insert into public.comision_tarifas (workspace_id, tarifas, actualizado_at)
  values (ws, coalesce(valores, '{}'::jsonb), now())
  on conflict (workspace_id) do update set tarifas = excluded.tarifas, actualizado_at = now();
end;
$$;

grant execute on function public.guardar_comision_tarifas(uuid, jsonb) to authenticated;

-- Por asesora: confirmados y entregados del rango (por F. registro, como el
-- CRM anterior), y las entregas agrupadas por tipo de venta, destino y quién
-- cerró. Una asesora sólo ve lo suyo.
create or replace function public.comisiones_del_mes(ws uuid, desde date, hasta date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  rol text := public.rol_de_venta(ws);
  yo text := public.mi_alias(ws);
  resultado jsonb;
begin
  if rol is null then
    raise exception 'No eres parte de este equipo.';
  end if;

  with base as (
    select p.*, upper(trim(p.asesor)) as quien, public.es_de_shopify(p) as de_shopify
    from public.pedidos p
    where p.workspace_id = ws
      and not coalesce(p.es_prueba, false)
      and coalesce(p.tipo_pedido, 'VENTA') = 'VENTA'
      and p.fecha_registro between desde and hasta
      and coalesce(trim(p.asesor), '') <> ''
      and (rol in ('admin', 'encargado') or upper(trim(p.asesor)) = yo)
  ),
  confirmados as (
    select quien, count(*) as n from base
    where fecha_confirmado is not null or fecha_salida is not null
       or estado in ('CONFIRMADO', 'EN TRÁNSITO', 'EN OFICINA', 'ENTREGADO', 'EN DEVOLUCIÓN')
    group by quien
  ),
  grupos as (
    select quien,
           coalesce(nullif(trim(tipo_venta), ''), '') as tipo_venta,
           case when destino ilike 'provincia' then 'PROVINCIA' else 'LIMA' end as destino,
           case when de_shopify then 'SHOPIFY'
                when coalesce(cerrado_por, '') ~* '\mIA\M' then 'IA'
                when coalesce(cerrado_por, '') ~* 'ASESOR' then 'ASESOR'
                else '' end as cerrado,
           jsonb_agg(id order by codigo) as ids,
           sum(coalesce(monto, 0)) as ventas,
           sum(coalesce(comision, 0)) as comision_planilla
    from base
    where estado = 'ENTREGADO'
    group by 1, 2, 3, 4
  ),
  personas as (select distinct quien from base)
  select coalesce(jsonb_agg(jsonb_build_object(
    'alias', pe.quien,
    'confirmados', coalesce((select n from confirmados c where c.quien = pe.quien), 0),
    'grupos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'tipo_venta', g.tipo_venta, 'destino', g.destino, 'cerrado', g.cerrado,
        'ids', g.ids, 'ventas', g.ventas, 'comision_planilla', g.comision_planilla))
      from grupos g where g.quien = pe.quien
    ), '[]')
  ) order by pe.quien), '[]')
  into resultado
  from personas pe;

  return jsonb_build_object(
    'personas', resultado,
    'tarifas', coalesce((select tarifas from public.comision_tarifas where workspace_id = ws), '{}'::jsonb)
  );
end;
$$;

grant execute on function public.comisiones_del_mes(uuid, date, date) to authenticated;
