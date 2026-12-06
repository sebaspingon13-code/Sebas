-- NXS VIRUZ ZOMBIE - MIGRACIÓN DE IDs Y LIMPIEZA DE SALAS
-- Ejecutar UNA SOLA VEZ en Supabase > SQL Editor.
-- Si el ID más alto existente es 7, la próxima cuenta nueva recibirá el ID 8.

begin;

-- 1) Secuencia segura ante registros simultáneos de varias cuentas Google.
create sequence if not exists public.nxs_perfiles_numero_seq as bigint minvalue 1 start 8 increment 1;

-- No retroceder la secuencia si esta migración se vuelve a ejecutar.
select setval(
  'public.nxs_perfiles_numero_seq',
  greatest(
    7,
    coalesce((select max(numero) from public.perfiles), 7),
    coalesce((select case when is_called then last_value else 7 end from public.nxs_perfiles_numero_seq), 7)
  ),
  true
);

create or replace function public.nxs_assign_perfiles_numero()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.numero is null then
    new.numero := nextval('public.nxs_perfiles_numero_seq');
  end if;
  return new;
end;
$$;

drop trigger if exists trg_nxs_assign_perfiles_numero on public.perfiles;
create trigger trg_nxs_assign_perfiles_numero
before insert or update on public.perfiles
for each row
execute function public.nxs_assign_perfiles_numero();

-- 2) Índices para heartbeat y consultas rápidas al cerrar jugadores/salas.
create index if not exists idx_nxs_sala_jugadores_codigo_latido
  on public.sala_jugadores (sala_codigo, ultimo_latido);

create index if not exists idx_nxs_salas_multiplayer_latido
  on public.salas_multiplayer (ultimo_latido);

-- 3) Limpieza de jugadores desconectados de golpe y salas que ya quedaron vacías.
-- El juego actualiza ultimo_latido cada 12 segundos; 90 segundos evita falsos positivos.
create or replace function public.nxs_cleanup_abandoned_rooms()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.sala_jugadores
  where ultimo_latido is null
     or ultimo_latido < now() - interval '90 seconds';

  delete from public.salas_multiplayer sm
  where not exists (
    select 1
    from public.sala_jugadores sj
    where sj.sala_codigo = sm.codigo
  )
  and coalesce(sm.ultimo_latido, sm.creada_en, 'epoch'::timestamptz)
      < now() - interval '120 seconds';
end;
$$;

commit;

-- 4) Programar limpieza automática cada minuto cuando pg_cron esté disponible.
-- Si Supabase no permite activar pg_cron desde esta sesión, las funciones de arriba
-- quedan instaladas y puedes habilitar la extensión manualmente desde Database > Extensions.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      execute 'create extension if not exists pg_cron with schema pg_catalog';
      begin
        execute 'select cron.unschedule(jobid) from cron.job where jobname = ''nxs_cleanup_abandoned_rooms''';
      exception when others then
        raise notice 'No había un trabajo anterior de limpieza o no se pudo quitar: %', sqlerrm;
      end;
      execute 'select cron.schedule(''nxs_cleanup_abandoned_rooms'', ''* * * * *'', ''select public.nxs_cleanup_abandoned_rooms();'')';
      raise notice 'Limpieza automática NXS programada cada minuto.';
    exception when others then
      raise notice 'No se pudo programar pg_cron automáticamente: %. Activa pg_cron en Supabase y programa SELECT public.nxs_cleanup_abandoned_rooms(); cada minuto.', sqlerrm;
    end;
  else
    raise notice 'pg_cron no está disponible. La función public.nxs_cleanup_abandoned_rooms() quedó creada; habilita pg_cron para automatizarla.';
  end if;
end;
$$;

-- Comprobación manual opcional:
-- select max(numero) as ultimo_id_asignado from public.perfiles;
-- select public.nxs_cleanup_abandoned_rooms();
