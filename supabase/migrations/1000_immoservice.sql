-- =============================================================================
-- 1000 — Immoservice : catalogue immobilier/services, ressources, créneaux,
-- prospects, notifications push. ADDITIVE : le comportement générique ne change pas.
-- Numérotée après 0999 pour que `supabase db push` l'accepte sur une base existante.
-- Codes en anglais en base, libellés français dans l'interface.
-- =============================================================================
begin;
create extension if not exists btree_gist;

-- ---------------------------------------------------------------- catalogue
alter table public.catalog_items
  add column if not exists reference      text,          -- IMMO-012 / SERV-003
  add column if not exists slug           text,
  add column if not exists public_url     text,
  add column if not exists attributes     jsonb not null default '{}'::jsonb,
  add column if not exists listing_type   text,
  add column if not exists main_image_url text;
alter table public.catalog_items
  add constraint catalog_items_listing_type_check check (listing_type in ('location', 'vente', 'service')),
  add constraint catalog_items_attributes_check check (jsonb_typeof(attributes) = 'object'),
  add constraint catalog_items_slug_check check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

-- Uniques PAR ENTREPRISE (la base peut être partagée entre plusieurs clients).
create unique index catalog_items_slug_uidx on public.catalog_items (business_id, slug) where slug is not null;
create unique index catalog_items_reference_uidx on public.catalog_items (business_id, reference) where reference is not null;
create index catalog_items_listing_idx on public.catalog_items
  (business_id, is_published, listing_type, price_xaf) where deleted_at is null;
create index catalog_items_quartier_idx on public.catalog_items
  (business_id, (attributes->>'quartier'), (attributes->>'type')) where deleted_at is null;

-- Références séquentielles par entreprise, jamais réutilisées.
create table public.catalog_reference_counters (
  business_id uuid not null references public.businesses(id) on delete cascade,
  prefix      text not null check (prefix in ('IMMO', 'SERV')),
  last_value  integer not null default 0,
  primary key (business_id, prefix)
);
alter table public.catalog_reference_counters enable row level security;  -- serveur uniquement

create or replace function public.set_catalog_reference()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_prefix text; v_n integer;
begin
  if tg_op = 'UPDATE' and old.reference is not null then
    new.reference := old.reference;   -- une référence déjà diffusée ne change jamais
    return new;
  end if;
  if new.reference is not null or new.listing_type is null then return new; end if;
  v_prefix := case when new.listing_type = 'service' then 'SERV' else 'IMMO' end;
  insert into public.catalog_reference_counters as c (business_id, prefix, last_value)
  values (new.business_id, v_prefix, 1)
  on conflict (business_id, prefix) do update set last_value = c.last_value + 1
  returning c.last_value into v_n;
  new.reference := v_prefix || '-' || lpad(v_n::text, greatest(3, length(v_n::text)), '0');
  return new;
end $$;
revoke all on function public.set_catalog_reference() from public, anon, authenticated;
create trigger trg_catalog_items_reference
  before insert or update on public.catalog_items
  for each row execute function public.set_catalog_reference();

-- ---------------------------------------------------------------- ressources
create table public.resources (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  user_id       uuid references auth.users(id) on delete set null,  -- compte dashboard de l'agent
  full_name     text not null check (length(btrim(full_name)) > 0),
  role          text not null check (role in ('agent', 'technician')),
  phone         text,
  zones         text[] not null default '{}',   -- quartiers couverts
  skills        text[] not null default '{}',   -- electricite, photovoltaique, maintenance
  -- {"1":[["08:00","12:00"],["13:00","17:00"]]} : 0 = dimanche ; la pause = l'écart entre deux plages
  weekly_hours  jsonb not null default '{}'::jsonb check (jsonb_typeof(weekly_hours) = 'object'),
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (business_id, id)
);
create unique index resources_user_uidx on public.resources (business_id, user_id) where user_id is not null;

create table public.resource_absences (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null,
  resource_id  uuid not null,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null check (ends_at > starts_at),
  reason       text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  foreign key (business_id, resource_id) references public.resources (business_id, id) on delete cascade
);
create index resource_absences_idx on public.resource_absences (resource_id, starts_at);

-- ---------------------------------------------------------------- prospects
create table public.leads (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses(id) on delete cascade,
  contact_id   uuid,
  full_name    text,
  phone        text not null,
  need         text,
  item_id      uuid,
  source       text not null default 'whatsapp' check (source in ('whatsapp', 'site', 'telephone', 'autre')),
  status       text not null default 'new'
               check (status in ('new', 'demo_sent', 'appointment_set', 'quote_sent', 'client', 'lost')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (business_id, id),
  unique (business_id, phone),
  foreign key (business_id, contact_id) references public.contacts (business_id, id) on delete set null (contact_id),
  foreign key (business_id, item_id) references public.catalog_items (business_id, id) on delete set null (item_id)
);
create index leads_status_idx on public.leads (business_id, status, created_at desc);

-- ---------------------------------------------------------------- rendez-vous
alter table public.appointments
  add column kind                 text not null default 'generic' check (kind in ('generic', 'visit', 'intervention')),
  add column resource_id          uuid,
  add column property_id          uuid,
  add column address              text,
  add column notes                text,
  add column details              jsonb not null default '{}'::jsonb,  -- bâtiment, neuf/existant, urgence, photo
  add column buffer_minutes       integer not null default 0 check (buffer_minutes >= 0),
  add column blocked_until        timestamptz,
  add column confirmed_at         timestamptz,
  add column hold_expires_at      timestamptz,  -- demande non confirmée : 30 min OUVRÉES de la ressource
  add column reminder_2h_sent_at  timestamptz,  -- reminder_sent_at = rappel 24 h
  add column followup_sent_at     timestamptz;

alter table public.appointments alter column service_id drop not null;  -- une visite n'a pas de service
alter table public.appointments alter column starts_at drop not null;   -- demande à assigner manuellement
alter table public.appointments alter column ends_at drop not null;

alter table public.appointments drop constraint appointments_status_check;
alter table public.appointments add constraint appointments_status_check
  check (status in ('requested', 'confirmed', 'rescheduled', 'cancelled', 'done', 'no_show'));

alter table public.appointments
  add constraint appointments_resource_cfk foreign key (business_id, resource_id) references public.resources (business_id, id),
  add constraint appointments_property_cfk foreign key (business_id, property_id) references public.catalog_items (business_id, id),
  add constraint appointments_target_check check (
    (kind = 'generic' and service_id is not null)
    or (kind = 'visit' and property_id is not null)
    or (kind = 'intervention' and service_id is not null)),
  add constraint appointments_schedule_check check (
    (starts_at is not null and ends_at is not null)
    or (starts_at is null and ends_at is null and resource_id is null and kind <> 'generic'
        and status in ('requested', 'cancelled')));

create or replace function public.set_appointment_blocked_until()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  new.blocked_until := new.ends_at + make_interval(mins => new.buffer_minutes);
  return new;
end $$;
create trigger trg_appointments_blocked_until
  before insert or update on public.appointments
  for each row execute function public.set_appointment_blocked_until();
update public.appointments set blocked_until = ends_at;

-- L'ancienne contrainte bloquait TOUTE l'entreprise (un seul rendez-vous à la fois).
alter table public.appointments drop constraint if exists appointments_no_overlap;
-- Flux générique : comportement inchangé.
alter table public.appointments add constraint appointments_no_overlap
  exclude using gist (business_id with =, tstzrange(starts_at, ends_at, '[)') with &&)
  where (kind = 'generic' and status = 'confirmed');
-- Immoservice : aucun chevauchement (tampon compris) pour une même ressource.
alter table public.appointments add constraint appointments_resource_no_overlap
  exclude using gist (resource_id with =, tstzrange(starts_at, blocked_until, '[)') with &&)
  where (resource_id is not null and status <> 'cancelled');

create index appointments_resource_idx on public.appointments (resource_id, starts_at);

-- ---------------------------------------------------------------- expiration des demandes
create index appointments_hold_idx on public.appointments (hold_expires_at) where status = 'requested';

-- Ajoute des minutes de TRAVAIL de la ressource (horaires moins absences, heure de Douala).
-- Sans horaires renseignés (rien sur 21 jours) : minutes d'horloge, pour ne jamais bloquer indéfiniment.
create or replace function public.add_working_minutes(p_resource uuid, p_from timestamptz, p_minutes integer)
returns timestamptz language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_hours jsonb;
  v_open  tstzmultirange;
  v_away  tstzmultirange;
  v_slot  tstzrange;
  v_left  interval := make_interval(mins => p_minutes);
  v_start timestamptz;
  v_day   date := (p_from at time zone 'Africa/Douala')::date;
begin
  select weekly_hours into v_hours from public.resources where id = p_resource;
  select coalesce(range_agg(tstzrange(starts_at, ends_at)), '{}') into v_away
    from public.resource_absences where resource_id = p_resource and ends_at > p_from;
  for i in 0..20 loop
    select coalesce(range_agg(tstzrange(
             ((v_day + i) + (h->>0)::time) at time zone 'Africa/Douala',
             ((v_day + i) + (h->>1)::time) at time zone 'Africa/Douala')), '{}') - v_away
      into v_open
      from jsonb_array_elements(coalesce(v_hours -> extract(dow from v_day + i)::int::text, '[]')) h;
    for v_slot in select r from unnest(v_open) r order by 1 loop
      v_start := greatest(lower(v_slot), p_from);
      continue when v_start >= upper(v_slot);
      if upper(v_slot) - v_start >= v_left then return v_start + v_left; end if;
      v_left := v_left - (upper(v_slot) - v_start);
    end loop;
  end loop;
  return p_from + make_interval(mins => p_minutes);
end $$;
revoke all on function public.add_working_minutes(uuid, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.add_working_minutes(uuid, timestamptz, integer) to service_role;

-- Annule les demandes expirées et prévient l'agent. Appelée par le cron (toutes les 5 min)
-- ET avant toute écriture sur la même ressource : une demande expirée ne bloque donc jamais.
create or replace function public.release_expired_holds(p_resource uuid default null)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare v_count integer;
begin
  with expired as (
    update public.appointments set status = 'cancelled'
    where status = 'requested' and resource_id is not null and hold_expires_at <= now()
      and (p_resource is null or resource_id = p_resource)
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
revoke all on function public.release_expired_holds(uuid) from public, anon, authenticated;
grant execute on function public.release_expired_holds(uuid) to service_role;

create or replace function public.apply_appointment_hold()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status = 'requested' and new.resource_id is not null then
    -- Demande déplacée (autre ressource ou autre heure) : le délai repart.
    if tg_op = 'UPDATE' then
      if new.resource_id is distinct from old.resource_id or new.starts_at is distinct from old.starts_at then
        new.hold_expires_at := null;
      end if;
    end if;
    -- 30 minutes ouvrées, sans jamais dépasser l'heure du rendez-vous.
    new.hold_expires_at := coalesce(new.hold_expires_at,
      least(public.add_working_minutes(new.resource_id, now(), 30), new.starts_at));
  else
    new.hold_expires_at := null;
  end if;
  if new.resource_id is not null and new.status <> 'cancelled' then
    perform public.release_expired_holds(new.resource_id);
  end if;
  return new;
end $$;
revoke all on function public.apply_appointment_hold() from public, anon, authenticated;
create trigger trg_appointments_hold
  before insert or update on public.appointments
  for each row execute function public.apply_appointment_hold();

-- ---------------------------------------------------------------- notifications
alter table public.business_notifications
  add column recipient_resource_id uuid,   -- null = toute l'équipe
  add column appointment_id        uuid references public.appointments(id) on delete cascade,
  add column lead_id               uuid,
  add constraint business_notifications_recipient_cfk foreign key (business_id, recipient_resource_id)
    references public.resources (business_id, id) on delete set null (recipient_resource_id),
  add constraint business_notifications_lead_cfk foreign key (business_id, lead_id)
    references public.leads (business_id, id) on delete set null (lead_id);
alter table public.business_notifications drop constraint business_notifications_kind_check;
alter table public.business_notifications add constraint business_notifications_kind_check
  check (kind in ('handover', 'new_order', 'order_paid', 'appointment_booked', 'appointment_cancelled',
                  'photo_no_match', 'customer_message', 'new_lead', 'appointment_requested', 'appointment_moved'));

create table public.push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  endpoint     text not null unique check (endpoint like 'https://%'),
  p256dh       text not null,
  auth         text not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table public.conversation_assignments (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references public.businesses(id) on delete cascade,
  conversation_id  uuid not null,
  resource_id      uuid not null,
  status           text not null default 'assigned' check (status in ('assigned', 'taken', 'closed')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (business_id, conversation_id) references public.conversations (business_id, id) on delete cascade,
  foreign key (business_id, resource_id) references public.resources (business_id, id) on delete cascade
);
create unique index conversation_assignments_open_uidx
  on public.conversation_assignments (conversation_id) where status <> 'closed';

-- ---------------------------------------------------------------- updated_at, RLS, droits
do $$
declare t text;
begin
  foreach t in array array['resources', 'resource_absences', 'leads', 'push_subscriptions', 'conversation_assignments'] loop
    perform public.attach_updated_at(('public.' || t)::regclass);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;

  -- Lecture : membres de l'entreprise.
  foreach t in array array['resources', 'resource_absences', 'leads', 'conversation_assignments'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated
      using (business_id in (select unnest(public.my_business_ids())))', t || '_select_member', t);
  end loop;

  -- Écriture : owner, admin, manager.
  foreach t in array array['resources', 'resource_absences', 'leads'] loop
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for all to authenticated
      using (business_id in (select unnest(public.business_ids_with_role(array[''owner'',''admin'',''manager'']))))
      with check (business_id in (select unnest(public.business_ids_with_role(array[''owner'',''admin'',''manager'']))))',
      t || '_write_mgmt', t);
  end loop;
end $$;
grant all on public.catalog_reference_counters to service_role;
-- push_subscriptions : aucune policy, écrite et lue uniquement par le Worker.
commit;
