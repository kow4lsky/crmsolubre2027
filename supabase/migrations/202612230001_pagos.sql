-- Pagos de cada pedido (Yape, Plin, transferencias y depósitos), con su
-- número de operación. Un pedido puede tener varios (adelanto y saldo), pero
-- un número de operación se registra UNA sola vez en todo el CRM: así un mismo
-- comprobante no sirve para dos pedidos.
--
-- La asesora registra el pago con la captura; el administrador o el encargado
-- lo marca VERIFICADO (lo vio en el banco) o RECHAZADO.

create table if not exists public.pedido_pagos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  pedido_id uuid references public.pedidos(id) on delete set null,
  -- El código y el cliente en ese momento: el pago se sigue encontrando aunque el pedido se borre.
  pedido_codigo text,
  cliente text,
  metodo text not null check (metodo in ('YAPE', 'PLIN', 'BCP', 'INTERBANK', 'BANCO DE LA NACIÓN', 'BBVA', 'INTERBANCARIA', 'OTRO')),
  numero_operacion text not null check (length(trim(numero_operacion)) between 3 and 40),
  -- Sólo letras y números, en mayúsculas: "00 123-456" y "00123456" son el mismo.
  numero_norm text generated always as (upper(regexp_replace(numero_operacion, '[^0-9A-Za-z]', '', 'g'))) stored,
  monto numeric(12, 2) not null check (monto > 0),
  fecha_pago timestamptz,
  titular text,
  destinatario text,
  captura text,
  estado text not null default 'PENDIENTE' check (estado in ('PENDIENTE', 'VERIFICADO', 'RECHAZADO')),
  nota text,
  usuario_id uuid,
  usuario text,
  revisado_por text,
  revisado_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists pedido_pagos_operacion_key on public.pedido_pagos (workspace_id, numero_norm);
create index if not exists pedido_pagos_pedido_idx on public.pedido_pagos (pedido_id, created_at);
create index if not exists pedido_pagos_estado_idx on public.pedido_pagos (workspace_id, estado, created_at desc);

alter table public.pedido_pagos enable row level security;

-- Se ven si se ve el pedido (la asesora, los suyos). El admin y el encargado, todos.
drop policy if exists "pedido_pagos: ver" on public.pedido_pagos;
create policy "pedido_pagos: ver" on public.pedido_pagos for select to authenticated
  using (
    public.rol_de_venta(workspace_id) in ('admin', 'encargado')
    or exists (select 1 from public.pedidos p where p.id = pedido_id)
  );
-- Sin políticas de escritura: registra el servidor, que antes revisa quién es
-- y si el número ya se usó.
