-- "Anular registro Shalom": cuando un envío registrado en Shalom se elimina
-- (por ejemplo, se venció el tiempo de "Envíos pendientes"), el pedido vuelve
-- a CONFIRMADO sin tracking, clave ni costo, para registrarlo de nuevo.
-- Sólo el administrador y el encargado, y sólo pedidos que no llegaron a la
-- agencia de destino ni se entregaron.

create or replace function public.anular_registro_shalom(ws uuid, ids uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  rol text := public.rol_de_venta(ws);
  quien text;
  fila record;
  anulados text[] := '{}';
  omitidos text[] := '{}';
begin
  if rol is null or rol not in ('admin', 'encargado') then
    raise exception 'Sólo el administrador o el encargado pueden anular un registro de Shalom.';
  end if;
  quien := nullif(public.mi_alias(ws), '');

  for fila in
    select id, codigo, tracking, estado, courier
    from public.pedidos
    where workspace_id = ws and id = any(ids)
    order by codigo
  loop
    if coalesce(fila.courier, '') !~* 'shalom' or coalesce(trim(fila.tracking), '') = ''
       or fila.estado not in ('CONFIRMADO', 'EN TRÁNSITO') then
      omitidos := omitidos || fila.codigo;
      continue;
    end if;

    update public.pedidos
    set tracking = null, clave = null, costo_envio = null, estado_shalom = null, estado = 'CONFIRMADO'
    where id = fila.id;

    insert into public.pedido_historial (pedido_id, workspace_id, usuario_id, usuario, accion, detalle)
    values (fila.id, ws, auth.uid(), quien, 'SHALOM',
            'Registro en Shalom anulado (tracking ' || fila.tracking || '). Vuelve a CONFIRMADO para registrarlo de nuevo.');

    anulados := anulados || fila.codigo;
  end loop;

  return jsonb_build_object('anulados', to_jsonb(anulados), 'omitidos', to_jsonb(omitidos));
end;
$$;

grant execute on function public.anular_registro_shalom(uuid, uuid[]) to authenticated;
