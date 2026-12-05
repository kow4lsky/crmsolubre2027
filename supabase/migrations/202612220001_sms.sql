-- SMS masivo desde Pedidos, con la app "SMS Gateway for Android" en modo
-- Cloud Server (api.sms-gate.app). El celular de la empresa recibe la orden por
-- internet y manda los SMS de a uno, con la pausa que se configura en la app.
--
-- Usuario y contraseña de la app se cargan en Configuración → Conexiones
-- (se guardan cifrados, como las demás claves).

alter table public.integraciones drop constraint if exists integraciones_provider_check;
alter table public.integraciones
  add constraint integraciones_provider_check
  check (provider in ('openai', 'ycloud', 'zernio', 'shopify', 'swayp', 'flujos', 'shalom', 'sms'));

/* -------------------------------------------------------------- plantillas */

create table if not exists public.sms_plantillas (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  nombre text not null check (length(trim(nombre)) between 1 and 60),
  texto text not null check (length(texto) between 1 and 1000),
  updated_at timestamptz not null default now(),
  unique (workspace_id, nombre)
);

alter table public.sms_plantillas enable row level security;
drop policy if exists "sms_plantillas: ver" on public.sms_plantillas;
create policy "sms_plantillas: ver" on public.sms_plantillas for select to authenticated
  using (public.rol_de_venta(workspace_id) in ('admin', 'encargado'));
drop policy if exists "sms_plantillas: crear" on public.sms_plantillas;
create policy "sms_plantillas: crear" on public.sms_plantillas for insert to authenticated
  with check (public.rol_de_venta(workspace_id) in ('admin', 'encargado'));
drop policy if exists "sms_plantillas: cambiar" on public.sms_plantillas;
create policy "sms_plantillas: cambiar" on public.sms_plantillas for update to authenticated
  using (public.rol_de_venta(workspace_id) in ('admin', 'encargado'))
  with check (public.rol_de_venta(workspace_id) in ('admin', 'encargado'));
drop policy if exists "sms_plantillas: borrar" on public.sms_plantillas;
create policy "sms_plantillas: borrar" on public.sms_plantillas for delete to authenticated
  using (public.rol_de_venta(workspace_id) in ('admin', 'encargado'));

-- Las dos plantillas que ya se usaban en el programa del escritorio.
insert into public.sms_plantillas (workspace_id, nombre, texto)
select w.id, p.nombre, p.texto
from public.workspaces w
cross join (values
  ('EN OFICINA', 'Hola, tu pedido esta EN OFICINA recogelo HOY. Tracking: {TRACKING}  comunicate al 963280688 para brindarte tu clave de recojo.'),
  ('EN TRANSITO', 'Hola! {CLIENTE}, tu pedido ya esta EN TRANSITO. Tracking: {TRACKING}  comunicate al 963280688 para tu clave de recojo')
) as p (nombre, texto)
on conflict (workspace_id, nombre) do nothing;

/* ------------------------------------------------------------------ envíos */

-- Un SMS por pedido. `lote` agrupa los de un mismo envío masivo, para la
-- barra de avance. El estado lo trae el CRM de la app (Pending → Sent →
-- Delivered, o Failed).
create table if not exists public.sms_envios (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lote uuid not null,
  pedido_id uuid references public.pedidos(id) on delete set null,
  pedido_codigo text,
  celular text not null,
  mensaje text not null,
  gateway_id text,
  estado text not null default 'Pending',
  detalle text,
  usuario_id uuid,
  usuario text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sms_envios_lote_idx on public.sms_envios (workspace_id, lote);
create index if not exists sms_envios_pedido_idx on public.sms_envios (pedido_id, created_at desc);

alter table public.sms_envios enable row level security;
drop policy if exists "sms_envios: ver" on public.sms_envios;
create policy "sms_envios: ver" on public.sms_envios for select to authenticated
  using (public.rol_de_venta(workspace_id) in ('admin', 'encargado'));
-- Sin políticas de escritura: sólo el servidor (service role) anota envíos.
