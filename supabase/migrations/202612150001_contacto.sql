-- Último contacto con el cliente: para los pedidos que ya salieron (en
-- tránsito o en oficina) y hay que llamar para que paguen el saldo. La asesora
-- lo marca con un clic (llamada, WhatsApp, no contesta) y la base se pinta:
-- verde hoy, amarillo en los últimos 3 días, rojo 4 días o más sin contacto.

alter table public.pedidos add column if not exists ultimo_contacto timestamptz;
alter table public.pedidos add column if not exists ultimo_contacto_tipo text;
alter table public.pedidos add column if not exists ultimo_contacto_por text;

-- Marca el contacto. La puede usar quien ve el pedido como suyo (o admin y
-- encargado), aunque el pedido ya haya salido: no cambia nada más del pedido.
create or replace function public.marcar_contacto(id_pedido uuid, tipo text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  fila public.pedidos;
  rol text;
  quien text;
  ahora timestamptz := now();
begin
  select * into fila from public.pedidos where id = id_pedido;
  if not found then
    raise exception 'No se encontró el pedido.';
  end if;
  rol := public.rol_de_venta(fila.workspace_id);
  if rol is null then
    raise exception 'No eres parte de este equipo.';
  end if;
  if rol not in ('admin', 'encargado') and not public.es_pedido_mio(fila) then
    raise exception 'Este pedido no es tuyo.';
  end if;
  if tipo not in ('LLAMADA', 'WHATSAPP', 'NO CONTESTA') then
    raise exception 'Contacto no válido.';
  end if;

  quien := nullif(public.mi_alias(fila.workspace_id), '');
  if quien is null then
    select email into quien from auth.users where id = auth.uid();
  end if;

  -- Sólo estas columnas: se salta el candado de pedidos despachados y el
  -- historial genérico (el contacto se anota abajo, con su propio nombre).
  perform set_config('crm.importando', 'on', true);
  update public.pedidos
  set ultimo_contacto = ahora, ultimo_contacto_tipo = tipo, ultimo_contacto_por = quien
  where id = id_pedido;
  perform set_config('crm.importando', 'off', true);

  insert into public.pedido_historial (pedido_id, workspace_id, usuario_id, usuario, accion, detalle)
  values (id_pedido, fila.workspace_id, auth.uid(), quien, 'CONTACTO',
          case tipo when 'LLAMADA' then 'Llamada' when 'WHATSAPP' then 'WhatsApp' else 'No contesta' end);

  return jsonb_build_object('ultimo_contacto', ahora, 'ultimo_contacto_tipo', tipo, 'ultimo_contacto_por', quien);
end;
$$;

grant execute on function public.marcar_contacto(uuid, text) to authenticated;

-- Indicadores: provincia avisa cuántos llevan 4+ días sin contacto, y el
-- administrador y el encargado ven cuánto falta cobrar (monto − adelanto).
create or replace function public.indicadores_de_pedidos(ws uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  rol text := public.rol_de_venta(ws);
  general boolean;
  hoy date := (now() at time zone 'America/Lima')::date;
  resultado jsonb;
begin
  if rol is null then
    raise exception 'No eres parte de este equipo.';
  end if;
  general := rol in ('admin', 'encargado');

  with mios as (
    select p.*
    from public.pedidos p
    where p.workspace_id = ws
      and not coalesce(p.es_prueba, false)
      and (general or public.es_pedido_mio(p))
  ),
  -- Lo que gestionó hoy (una persona, no Swayp ni Shalom): crear, programar, cambiar.
  movidas as (
    select h.pedido_id, h.accion, h.detalle
    from public.pedido_historial h
    join mios m on m.id = h.pedido_id
    where h.workspace_id = ws
      and public.dia_de_lima(h.created_at) = hoy
      and h.usuario_id is not null
      and (general or h.usuario_id = auth.uid())
  ),
  creados as (select distinct pedido_id from movidas where accion = 'CREADO'),
  programados as (
    select distinct pedido_id from movidas
    where (accion = 'CREADO' and detalle like '%Estado inicial: CONFIRMADO%')
       or (accion = 'ESTADO' and detalle ~ '→ CONFIRMADO(;|$)')
  ),
  modificados as (
    select distinct pedido_id from movidas
    where accion in ('ESTADO', 'EDICIÓN', 'CONTACTO') and pedido_id not in (select pedido_id from creados)
  ),
  gestionados as (select distinct pedido_id from movidas),
  entregados as (
    select id from mios
    where estado = 'ENTREGADO' and coalesce(tipo_pedido, 'VENTA') = 'VENTA'
      and public.dia_de_lima(fecha_entregado) = hoy
  ),
  confirmados as (
    select id, public.dia_de_lima(coalesce(fecha_estado, fecha_creacion, created_at)) < hoy as atrasado
    from mios where estado = 'CONFIRMADO'
  ),
  transito as (select id from mios where destino ilike 'provincia' and estado = 'EN TRÁNSITO'),
  destino as (select id from mios where destino ilike 'provincia' and estado = 'EN OFICINA'),
  sin_contacto as (
    select id from mios
    where destino ilike 'provincia' and estado in ('EN TRÁNSITO', 'EN OFICINA')
      and (ultimo_contacto is null or public.dia_de_lima(ultimo_contacto) <= hoy - 4)
  ),
  -- Lo que falta cobrar de lo que ya salió y no se entregó.
  por_cobrar as (
    select id, greatest(coalesce(monto, 0) - coalesce(adelanto, 0), 0) as saldo,
           case when destino ilike 'provincia' then
                  case when estado = 'EN OFICINA' then 'oficina' else 'transito' end
                else 'lima' end as grupo
    from mios
    where general
      and estado in ('EN TRÁNSITO', 'EN OFICINA')
      and coalesce(tipo_pedido, 'VENTA') = 'VENTA'
  )
  select jsonb_build_object(
    'general', general,
    'gestionados', jsonb_build_object(
      'ids', coalesce((select jsonb_agg(pedido_id) from gestionados), '[]'),
      'creados', coalesce((select jsonb_agg(pedido_id) from creados), '[]'),
      'programados', coalesce((select jsonb_agg(pedido_id) from programados), '[]'),
      'modificados', coalesce((select jsonb_agg(pedido_id) from modificados), '[]')
    ),
    'entregados', coalesce((select jsonb_agg(id) from entregados), '[]'),
    'confirmados', jsonb_build_object(
      'ids', coalesce((select jsonb_agg(id) from confirmados), '[]'),
      'atrasados', coalesce((select jsonb_agg(id) from confirmados where atrasado), '[]')
    ),
    'provincia', jsonb_build_object(
      'transito', coalesce((select jsonb_agg(id) from transito), '[]'),
      'destino', coalesce((select jsonb_agg(id) from destino), '[]'),
      'sin_contacto', coalesce((select jsonb_agg(id) from sin_contacto), '[]')
    ),
    'cobrar', case when general then (
      select jsonb_object_agg(g.grupo, jsonb_build_object(
        'ids', coalesce((select jsonb_agg(c.id) from por_cobrar c where c.grupo = g.grupo and c.saldo > 0), '[]'),
        'monto', coalesce((select sum(c.saldo) from por_cobrar c where c.grupo = g.grupo), 0)
      ))
      from (values ('transito'), ('oficina'), ('lima')) g(grupo)
    ) end
  ) into resultado;

  return resultado;
end;
$$;
