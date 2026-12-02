-- Comparar el "Cerrado por" del CRM con la "Venta cerrada" de Flujos (IA o
-- una persona), y ver qué pedidos cambiaron a ASESOR en el CRM. El servidor
-- trae los pedidos de Flujos día por día y los guarda acá.

create table if not exists public.flujos_cierres (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  externo_id text not null,
  lead_uuid text,
  celular text,
  creado timestamptz,
  por_ia boolean not null default false,
  asignado text,
  monto numeric(12, 2),
  etapa text,
  primary key (workspace_id, externo_id)
);
create index if not exists flujos_cierres_celular_idx on public.flujos_cierres (workspace_id, celular, creado);

create table if not exists public.flujos_cierres_dias (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  dia date not null,
  pedidos integer not null default 0,
  sin_celular integer not null default 0,
  traido_at timestamptz not null default now(),
  primary key (workspace_id, dia)
);

alter table public.flujos_cierres enable row level security;
alter table public.flujos_cierres_dias enable row level security;
drop policy if exists "flujos_cierres: ver" on public.flujos_cierres;
create policy "flujos_cierres: ver" on public.flujos_cierres for select to authenticated
  using (public.rol_de_venta(workspace_id) in ('admin', 'encargado'));
drop policy if exists "flujos_cierres_dias: ver" on public.flujos_cierres_dias;
create policy "flujos_cierres_dias: ver" on public.flujos_cierres_dias for select to authenticated
  using (public.rol_de_venta(workspace_id) in ('admin', 'encargado'));
-- Sin políticas de escritura: sólo el servidor las llena.

-- El pedido de Flujos de un pedido del CRM: el que se programó desde
-- Pedidos pendientes, o el del mismo celular más cercano en fecha (7 días
-- antes a 3 después de la F. registro).
create or replace function public.cierre_en_flujos(p public.pedidos)
returns table (externo_id text, por_ia boolean, creado timestamptz, como text)
language sql stable security definer set search_path = public as $$
  select x.externo_id, x.por_ia, x.creado, x.como
  from (
    select 1 as prioridad, 0::double precision as distancia, f.externo_id, f.por_ia, f.creado, 'programado desde Pedidos pendientes'::text as como
    from public.pedidos_pendientes pp
    join public.flujos_cierres f on f.workspace_id = pp.workspace_id and f.externo_id = pp.externo_id
    where pp.pedido_id = p.id and pp.origen = 'FLUJOS'
    union all
    select 2, abs(extract(epoch from f.creado - public.fecha_real_de_pedido(p))), f.externo_id, f.por_ia, f.creado, 'mismo celular'
    from public.flujos_cierres f
    where f.workspace_id = p.workspace_id
      and coalesce(p.celular, '') <> ''
      and f.celular = right(regexp_replace(p.celular, '\D', '', 'g'), 9)
      and f.creado between public.fecha_real_de_pedido(p) - interval '7 days'
                       and public.fecha_real_de_pedido(p) + interval '3 days 23 hours'
  ) x
  order by x.prioridad, x.distancia
  limit 1;
$$;

-- El último cambio de "Cerrado por" hecho en el CRM (del historial).
create or replace function public.cambio_de_cerrado_por(pedido uuid)
returns table (antes text, despues text, usuario text, cuando timestamptz)
language sql stable security definer set search_path = public as $$
  select trim(substring(h.detalle from 'CERRADO POR: ([^;→]*)→')),
         trim(substring(h.detalle from 'CERRADO POR: [^;→]*→ ([^;]*)')),
         h.usuario, h.created_at
  from public.pedido_historial h
  where h.pedido_id = cambio_de_cerrado_por.pedido and h.detalle like '%CERRADO POR:%'
  order by h.created_at desc
  limit 1;
$$;

-- Comisiones del mes: además de lo de antes, en cada grupo los pedidos que
-- suman comisión pero en Flujos los cerró la IA, y los que alguien cambió a
-- ASESOR en el CRM.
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
    select p.*, upper(trim(p.asesor)) as quien, public.es_de_shopify(p) as de_shopify,
           fl.por_ia as flujos_ia, (fl.externo_id is not null) as en_flujos,
           coalesce(cb.despues ~* 'ASESOR', false) as cambiado_a_asesor
    from public.pedidos p
    left join lateral public.cierre_en_flujos(p) fl on true
    left join lateral public.cambio_de_cerrado_por(p.id) cb on true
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
  entregados as (
    select *,
           case when de_shopify then 'SHOPIFY'
                when coalesce(cerrado_por, '') ~* '\mIA\M' then 'IA'
                when coalesce(cerrado_por, '') ~* 'ASESOR' then 'ASESOR'
                else '' end as cerrado
    from base where estado = 'ENTREGADO'
  ),
  grupos as (
    select quien,
           coalesce(nullif(trim(tipo_venta), ''), '') as tipo_venta,
           case when destino ilike 'provincia' then 'PROVINCIA' else 'LIMA' end as destino,
           cerrado,
           jsonb_agg(id order by codigo) as ids,
           coalesce(jsonb_agg(id order by codigo) filter (where cerrado in ('ASESOR', 'SHOPIFY') and flujos_ia), '[]') as flujos_ia,
           coalesce(jsonb_agg(id order by codigo) filter (where cambiado_a_asesor), '[]') as cambiados,
           sum(coalesce(monto, 0)) as ventas,
           sum(coalesce(comision, 0)) as comision_planilla
    from entregados
    group by 1, 2, 3, 4
  ),
  personas as (select distinct quien from base)
  select coalesce(jsonb_agg(jsonb_build_object(
    'alias', pe.quien,
    'confirmados', coalesce((select n from confirmados c where c.quien = pe.quien), 0),
    'grupos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'tipo_venta', g.tipo_venta, 'destino', g.destino, 'cerrado', g.cerrado,
        'ids', g.ids, 'flujos_ia', g.flujos_ia, 'cambiados', g.cambiados,
        'ventas', g.ventas, 'comision_planilla', g.comision_planilla))
      from grupos g where g.quien = pe.quien
    ), '[]')
  ) order by pe.quien), '[]')
  into resultado
  from personas pe;

  return jsonb_build_object(
    'personas', resultado,
    'tarifas', coalesce((select tarifas from public.comision_tarifas where workspace_id = ws), '{}'::jsonb),
    'flujos', jsonb_build_object(
      'dias', (select count(*) from public.flujos_cierres_dias d where d.workspace_id = ws and d.dia between desde - 7 and hasta + 3),
      'dias_mes', (select count(*) from public.flujos_cierres_dias d where d.workspace_id = ws and d.dia between desde and hasta),
      'total_dias', hasta - desde + 1,
      'sin_celular', coalesce((select sum(sin_celular) from public.flujos_cierres_dias d where d.workspace_id = ws and d.dia between desde and hasta), 0),
      'traido_at', (select max(traido_at) from public.flujos_cierres_dias d where d.workspace_id = ws and d.dia between desde and hasta)
    )
  );
end;
$$;

-- El detalle pedido por pedido, ahora con lo que dice Flujos y el último
-- cambio de "Cerrado por" en el CRM.
drop function if exists public.comisiones_detalle(uuid, date, date, text);
create or replace function public.comisiones_detalle(ws uuid, desde date, hasta date, persona text)
returns table (
  id uuid, codigo text, fecha_registro date, cliente text, celular text, pedido text, monto numeric,
  destino text, tipo_venta text, cerrado_por text, canal text, clasificacion text, motivo text,
  flujos text, flujos_como text, cambio text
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
         case when public.es_de_shopify(p) then 'SHOPIFY'
              when coalesce(p.cerrado_por, '') ~* '\mIA\M' then 'IA'
              when coalesce(p.cerrado_por, '') ~* 'ASESOR' then 'ASESOR'
              else '' end,
         case when coalesce(p.canal, '') ilike '%shopify%' then 'Shopify: canal ' || p.canal
              when p.shopify_id is not null then 'Shopify: lo creó la tienda (pedido ' || coalesce(p.extra->>'SHOPIFY PEDIDO', p.shopify_id) || ')'
              when coalesce(p.nota, '') ~* 'shopify' then 'Shopify: la nota dice "' || left(substring(p.nota from '(?i)[^\n·]*shopify[^\n·]*'), 80) || '"'
              when coalesce(p.extra, '{}'::jsonb) ? 'SHOPIFY PEDIDO' then 'Shopify: pedido ' || (p.extra->>'SHOPIFY PEDIDO')
              when s.codigo is not null then 'Shopify: mismo celular que ' || s.codigo || ' (pedido de Shopify del '
                                              || to_char(s.fecha at time zone 'America/Lima', 'DD/MM') || ')'
              when coalesce(trim(p.cerrado_por), '') <> '' then 'Cerrado por: ' || p.cerrado_por
              else 'No tiene "cerrado por"' end,
         case when fl.externo_id is null then '' when fl.por_ia then 'IA' else 'ASESORA' end,
         case when fl.externo_id is null then ''
              else fl.como || ', ' || to_char(fl.creado at time zone 'America/Lima', 'DD/MM') end,
         case when cb.cuando is null then ''
              else coalesce(nullif(cb.antes, ''), '—') || ' → ' || coalesce(nullif(cb.despues, ''), '—')
                   || ' (' || coalesce(cb.usuario, '¿?') || ', ' || to_char(cb.cuando at time zone 'America/Lima', 'DD/MM HH24:MI') || ')' end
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
  left join lateral public.cierre_en_flujos(p) fl on true
  left join lateral public.cambio_de_cerrado_por(p.id) cb on true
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
