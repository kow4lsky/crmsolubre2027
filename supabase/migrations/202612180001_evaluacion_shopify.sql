-- Evaluación desde noviembre: los pedidos de Shopify (el cliente ya los
-- confirmó en la web) no son de la IA para Yahaira ni ventas recuperadas para
-- Nathaly; se muestran aparte. Necesita es_de_shopify (202612170001).

create or replace function public.evaluacion_del_mes(ws uuid, desde date, hasta date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  rol text := public.rol_de_venta(ws);
  yo text := public.mi_alias(ws);
  hoy date := (now() at time zone 'America/Lima')::date;
  resultado jsonb := '[]'::jsonb;
  e record;
  m jsonb;
  fila jsonb;
begin
  if rol is null then
    raise exception 'No eres parte de este equipo.';
  end if;

  for e in
    select x.alias, x.esquema, x.metas from public.evaluacion_esquemas x where x.workspace_id = ws
    union all
    select d.alias, d.esquema, '{}'::jsonb from (values ('YAHAIRA', 'CONFIRMACION'), ('NATHALY', 'RECUPERACION')) d(alias, esquema)
    where not exists (select 1 from public.evaluacion_esquemas x where x.workspace_id = ws and x.alias = d.alias)
    order by 1
  loop
    if rol not in ('admin', 'encargado') and e.alias <> yo then
      continue;
    end if;
    m := e.metas;

    if e.esquema = 'CONFIRMACION' then
      with base as (
        select p.*, public.es_de_shopify(p) as de_shopify
        from public.pedidos p
        where p.workspace_id = ws
          and not coalesce(p.es_prueba, false)
          and coalesce(p.tipo_pedido, 'VENTA') = 'VENTA'
          and p.fecha_registro between desde and hasta
          and e.alias in (upper(coalesce(p.asesor, '')), upper(coalesce(p.asignado_a, '')))
      ),
      -- Los de Shopify los confirmó el cliente en la web: no son de la IA.
      ia as (select * from base where coalesce(cerrado_por, '') ~* '\mIA\M' and not de_shopify),
      confirmados as (
        select * from ia
        where fecha_confirmado is not null
           or fecha_salida is not null
           or coalesce(trim(tracking), '') <> '' or coalesce(trim(guia_swayp), '') <> ''
           or estado in ('CONFIRMADO', 'EN TRÁNSITO', 'EN OFICINA', 'ENTREGADO', 'EN DEVOLUCIÓN')
      ),
      -- Maduro: ya terminó, o pasó el plazo razonable de entrega desde que salió.
      maduros as (
        select * from confirmados
        where estado in ('ENTREGADO', 'RECHAZADO', 'EN DEVOLUCIÓN', 'DEPURADO')
           or public.dia_de_lima(coalesce(fecha_salida, fecha_confirmado, created_at))
              <= hoy - case when destino ilike 'provincia'
                            then coalesce((m->>'dias_maduro_provincia')::int, 12)
                            else coalesce((m->>'dias_maduro_lima')::int, 5) end
      ),
      -- La primera vez que una persona tocó el pedido después de crearse.
      primera as (
        select i.id, min(h.created_at) as primera_at
        from ia i
        join public.pedido_historial h on h.pedido_id = i.id and h.usuario_id is not null and h.accion <> 'CREADO'
        group by i.id
      ),
      calidad as (
        select i.id,
               coalesce(trim(i.celular), '') <> ''
               and length(regexp_replace(coalesce(i.dni, ''), '\D', '', 'g')) >= 8
               and coalesce(trim(i.direccion), '') <> ''
               and (coalesce(trim(i.distrito), '') <> '' or coalesce(trim(i.provincia), '') <> '')
               and (i.estado not in ('RECHAZADO', 'DEPURADO', 'EN DEVOLUCIÓN') or coalesce(trim(i.nota), '') <> '')
               as completo
        from ia i
      )
      select jsonb_build_object(
        'alias', e.alias, 'esquema', e.esquema, 'metas', m,
        'ia', coalesce((select jsonb_agg(id) from ia), '[]'),
        'sin_cerrado_por', coalesce((select jsonb_agg(id) from base where coalesce(trim(cerrado_por), '') = '' and not de_shopify), '[]'),
        'confirmados', coalesce((select jsonb_agg(id) from confirmados), '[]'),
        'maduros', coalesce((select jsonb_agg(id) from maduros), '[]'),
        'entregados', coalesce((select jsonb_agg(id) from maduros where estado = 'ENTREGADO'), '[]'),
        'fallidos', coalesce((select jsonb_agg(id) from maduros where estado <> 'ENTREGADO'), '[]'),
        'en_camino', coalesce((select jsonb_agg(id) from confirmados where id not in (select id from maduros)), '[]'),
        'con_gestion', coalesce((select jsonb_agg(i.id) from ia i join primera pr on pr.id = i.id), '[]'),
        'oportunos', coalesce((
          select jsonb_agg(i.id) from ia i join primera pr on pr.id = i.id
          where pr.primera_at <= i.created_at + make_interval(hours => coalesce((m->>'plazo_horas')::int, 12))
        ), '[]'),
        'completos', coalesce((select jsonb_agg(id) from calidad where completo), '[]'),
        'incompletos', coalesce((select jsonb_agg(id) from calidad where not completo), '[]')
      ) into fila;
    else
      with mias as (
        select p.*, public.es_de_shopify(p) as de_shopify
        from public.pedidos p
        where p.workspace_id = ws
          and not coalesce(p.es_prueba, false)
          and coalesce(p.tipo_pedido, 'VENTA') = 'VENTA'
          and e.alias in (upper(coalesce(p.asesor, '')), upper(coalesce(p.creado_por, '')))
      ),
      -- Entregadas en el mes y cerradas por ella (no por la IA). Las de Shopify
      -- son confirmaciones de un pedido que el cliente ya hizo: no son recuperadas.
      entregadas as (
        select * from mias
        where estado = 'ENTREGADO'
          and public.dia_de_lima(fecha_entregado) between desde and hasta
          and coalesce(cerrado_por, '') !~* '\mIA\M'
          and not de_shopify
      ),
      -- Evidencia: la ficha salió de Llamadas, o ella marcó una llamada a ese
      -- celular antes de crear el pedido.
      con_llamada as (
        select en.id from entregadas en
        where exists (
          select 1 from public.llamadas l
          where l.workspace_id = ws
            and (l.pedido_id = en.id
                 or (l.celular is not null and l.celular = en.celular
                     and upper(coalesce(l.llamada_por_alias, '')) = e.alias
                     and l.llamada_at <= en.created_at + interval '1 hour'))
        )
      ),
      -- Duplicado: otro pedido entregado del mismo celular en los 30 días previos.
      duplicados as (
        select en.id from entregadas en
        where coalesce(en.celular, '') <> ''
          and exists (
            select 1 from public.pedidos o
            where o.workspace_id = ws and o.id <> en.id and o.celular = en.celular
              and o.estado = 'ENTREGADO'
              and o.created_at < en.created_at and o.created_at >= en.created_at - interval '30 days'
          )
      ),
      llamadas_mes as (
        select l.lead_id from public.llamadas l
        where l.workspace_id = ws and upper(coalesce(l.llamada_por_alias, '')) = e.alias
          and public.dia_de_lima(l.llamada_at) between desde and hasta
      )
      select jsonb_build_object(
        'alias', e.alias, 'esquema', e.esquema, 'metas', m,
        'entregadas', coalesce((select jsonb_agg(id) from entregadas), '[]'),
        'con_llamada', coalesce((select jsonb_agg(id) from con_llamada), '[]'),
        'sin_llamada', coalesce((select jsonb_agg(id) from entregadas where id not in (select id from con_llamada)), '[]'),
        'duplicados', coalesce((select jsonb_agg(id) from duplicados), '[]'),
        'shopify', coalesce((
          select jsonb_agg(id) from mias
          where estado = 'ENTREGADO' and public.dia_de_lima(fecha_entregado) between desde and hasta and de_shopify
        ), '[]'),
        'ia_excluidas', coalesce((
          select jsonb_agg(id) from mias
          where estado = 'ENTREGADO' and public.dia_de_lima(fecha_entregado) between desde and hasta
            and coalesce(cerrado_por, '') ~* '\mIA\M' and not de_shopify
        ), '[]'),
        'sin_cerrado_por', coalesce((select jsonb_agg(id) from entregadas where coalesce(trim(cerrado_por), '') = ''), '[]'),
        'por_conciliar', coalesce((
          select jsonb_agg(id) from mias
          where coalesce(cerrado_por, '') !~* '\mIA\M' and not de_shopify
            and public.dia_de_lima(created_at) between desde and hasta
            and estado in ('CONFIRMADO', 'EN TRÁNSITO', 'EN OFICINA')
        ), '[]'),
        'llamadas', (select count(*) from llamadas_mes),
        'monto', coalesce((select sum(monto) from entregadas), 0)
      ) into fila;
    end if;

    resultado := resultado || jsonb_build_array(fila);
  end loop;

  return resultado;
end;
$$;

grant execute on function public.evaluacion_del_mes(uuid, date, date) to authenticated;
