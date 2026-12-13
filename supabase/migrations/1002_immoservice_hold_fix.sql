-- Correctif : confirmer ou déplacer une demande DÉJÀ expirée faisait modifier la même ligne deux fois
-- (erreur Postgres). La libération déclenchée par une écriture ignore désormais la ligne en cours.
begin;
drop function public.release_expired_holds(uuid);
create function public.release_expired_holds(p_resource uuid default null, p_except uuid default null)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare v_count integer;
begin
  with expired as (
    update public.appointments set status = 'cancelled'
    where status = 'requested' and resource_id is not null and hold_expires_at <= now()
      and (p_resource is null or resource_id = p_resource)
      and (p_except is null or id <> p_except)
    returning id, business_id, resource_id, starts_at
  )
  insert into public.business_notifications (business_id, kind, title, body, recipient_resource_id, appointment_id)
  select business_id, 'appointment_cancelled', 'Demande de rendez-vous expirée',
         'Non confirmée dans le délai : créneau du ' || to_char(starts_at at time zone 'Africa/Douala', 'DD/MM à HH24:MI') || ' libéré.',
         resource_id, id
  from expired;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.release_expired_holds(uuid, uuid) from public, anon, authenticated;
grant execute on function public.release_expired_holds(uuid, uuid) to service_role;

create or replace function public.apply_appointment_hold()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status = 'requested' and new.resource_id is not null then
    if tg_op = 'UPDATE' then
      if new.resource_id is distinct from old.resource_id or new.starts_at is distinct from old.starts_at then
        new.hold_expires_at := null;
      end if;
    end if;
    new.hold_expires_at := coalesce(new.hold_expires_at,
      least(public.add_working_minutes(new.resource_id, now(), 30), new.starts_at));
  else
    new.hold_expires_at := null;
  end if;
  if new.resource_id is not null and new.status <> 'cancelled' then
    perform public.release_expired_holds(new.resource_id, new.id);
  end if;
  return new;
end $$;
commit;
