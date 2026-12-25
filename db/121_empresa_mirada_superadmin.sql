-- 121_empresa_mirada_superadmin.sql — plan 57 (24/12/2026). Pedido del usuario: el superadmin salta entre
-- empresas con un selector, así que tiene que recibir solo los avisos de la empresa que está mirando.
--
-- La empresa mirada vivía solo en el `localStorage` del teléfono (`TenantContext`) y el servidor no la
-- conocía: `alertas-equipo` y `monitoreo-dispositivos` le mandaban todo, de todas las empresas.
--
-- 1. `superadmin_empresa_mirada`: una fila por superadmin. La escribe SU TELÉFONO (la app nativa) al elegir
--    empresa, porque ahí llegan los avisos; elegir en la web de la PC no la cambia.
--      · sin fila            → su propia empresa (igual que el selector recién instalado)
--      · id_empresa con dato → esa empresa
--      · id_empresa null     → "Todas las empresas"
--    El borrado de una empresa va en CASCADE y no en SET NULL: con null pasaría a recibir todas.
-- 2. `alcance_avisos_superadmin()`: la regla de arriba en un solo lugar, para las dos funciones.
--
-- NO cambia identidad ni permisos (reglas 11 y 32): `perfiles.id_empresa` no se toca, el GPS tampoco.
-- Va ANTES que las dos funciones y que la app. Volver atrás: reponer las funciones y dropear lo de acá.
--
-- Sin begin/commit: probar con `begin; \i …; rollback;`, aplicar con `psql -1 -f`.

create table if not exists public.superadmin_empresa_mirada (
  id_usuario uuid primary key references public.perfiles(id) on delete cascade,
  id_empresa uuid references public.empresas(id) on delete cascade,
  updated_at timestamptz not null default now()
);

comment on table public.superadmin_empresa_mirada is
  'Empresa que el superadmin mira en su teléfono: decide qué avisos push recibe. null = todas; sin fila = la propia.';

alter table public.superadmin_empresa_mirada enable row level security;

revoke all on public.superadmin_empresa_mirada from public, anon, authenticated;
grant select, insert, update on public.superadmin_empresa_mirada to authenticated;
grant select on public.superadmin_empresa_mirada to service_role;

drop policy if exists superadmin_empresa_mirada_propia on public.superadmin_empresa_mirada;
create policy superadmin_empresa_mirada_propia on public.superadmin_empresa_mirada
  for all to authenticated
  using (id_usuario = (select auth.uid()) and (select public.es_superadmin()))
  with check (id_usuario = (select auth.uid()) and (select public.es_superadmin()));

create or replace function public.alcance_avisos_superadmin()
returns table (id_usuario uuid, todas boolean, id_empresa uuid)
language sql stable security definer set search_path = '' as $$
  select p.id,
         m.id_usuario is not null and m.id_empresa is null,
         coalesce(m.id_empresa, p.id_empresa)
    from public.perfiles p
    left join public.superadmin_empresa_mirada m on m.id_usuario = p.id
   where p.rol = 'superadmin' and p.activo;
$$;

revoke all on function public.alcance_avisos_superadmin() from public, anon, authenticated;
grant execute on function public.alcance_avisos_superadmin() to service_role;
