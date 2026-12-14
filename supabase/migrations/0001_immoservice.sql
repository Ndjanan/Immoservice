-- =============================================================================
-- Immoservice — schéma complet. Une seule agence.
-- Tout passe par le Worker (clé service role) : la RLS est activée SANS policy,
-- donc la clé publique et un compte connecté ne lisent ni n'écrivent rien directement.
-- `business_id` est conservé comme cloison de sécurité (une ligne dans `businesses`).
-- Codes en anglais en base, libellés français dans l'interface.
-- =============================================================================
begin;
create extension if not exists btree_gist;

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin new.updated_at := now(); return new; end $$;

-- ---------------------------------------------------------------- agence et accès
create table public.businesses (
  id            uuid primary key default gen_random_uuid(),
  business_name text not null check (length(btrim(business_name)) > 0),
  phone         text,
  city          text,
  address       text,
  owner_email   text,                -- rattaché au compte à sa première connexion (e-mail vérifié)
  owner_user_id uuid references auth.users(id) on delete set null,
  deleted_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create table public.business_users (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        text not null check (role in ('owner', 'admin', 'manager', 'support')),  -- support = agent
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (business_id, user_id)
);

create or replace function public.claim_business_ownership(p_business_id uuid, p_user_id uuid, p_verified_email text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.businesses where id = p_business_id and lower(owner_email) = lower(p_verified_email)
                 and (owner_user_id is null or owner_user_id = p_user_id)) then
    return false;
  end if;
  update public.businesses set owner_user_id = p_user_id where id = p_business_id;
  insert into public.business_users (business_id, user_id, role) values (p_business_id, p_user_id, 'owner')
  on conflict (business_id, user_id) do update set role = 'owner';
  return true;
end $$;

-- ---------------------------------------------------------------- WhatsApp
create table public.bots (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null unique references public.businesses(id) on delete cascade,
  name            text not null default 'Assistant',
  welcome_message text,
  is_enabled      boolean not null default false,
  status          text not null default 'draft' check (status in ('draft', 'pending_connection', 'active', 'paused')),
  paused_reason   text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (business_id, id)
);
create table public.whatsapp_accounts (
  id                uuid primary key default gen_random_uuid(),
  bot_id            uuid not null unique,
  business_id       uuid not null,
  phone_number      text,
  zernio_profile_id text,
  zernio_account_id text,
  connection_status text not null default 'pending',
  coexistence       boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (business_id, bot_id) references public.bots (business_id, id) on delete cascade
);
create table public.whatsapp_conversation_links (
  business_id            uuid not null,
  bot_id                 uuid not null,
  phone                  text not null,
  zernio_conversation_id text not null,
  updated_at             timestamptz not null default now(),
  primary key (bot_id, phone),
  foreign key (business_id, bot_id) references public.bots (business_id, id) on delete cascade
);
-- Le Worker ne connaît que le bot : l'entreprise est déduite ici.
create or replace function public.set_link_business()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  select business_id into new.business_id from public.bots where id = new.bot_id;
  return new;
end $$;
create trigger trg_links_business before insert or update on public.whatsapp_conversation_links
  for each row execute function public.set_link_business();

create table public.webhook_events (
  id           uuid primary key default gen_random_uuid(),
  provider     text not null,
  event_id     text not null unique,
  payload      jsonb,
  processed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table public.contacts (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  whatsapp_id   text not null,
  display_name  text,
  opted_out_at  timestamptz,
  anonymized_at timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (business_id, id),
  unique (business_id, whatsapp_id),
  check (whatsapp_id ~ '^\+[1-9][0-9]{7,14}$' or anonymized_at is not null)
);
create table public.conversations (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null,
  bot_id            uuid not null,
  contact_id        uuid not null,
  status            text not null default 'open' check (status in ('open', 'human_handover', 'closed')),
  human_handover_at timestamptz,
  last_inbound_at   timestamptz,
  last_message_at   timestamptz,
  state             jsonb not null default '{}'::jsonb,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, bot_id) references public.bots (business_id, id) on delete cascade,
  foreign key (business_id, contact_id) references public.contacts (business_id, id) on delete cascade
);
create index conversations_list_idx on public.conversations (business_id, last_message_at desc);
create table public.messages (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null,
  conversation_id     uuid not null,
  provider_message_id text unique,
  direction           text not null check (direction in ('inbound', 'outbound')),
  sender              text not null,
  content_type        text not null default 'text',
  body                text,
  media_path          text,
  transcription       text,
  template_name       text,
  delivery_status     text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check ((direction = 'inbound' and sender = 'customer') or (direction = 'outbound' and sender in ('bot', 'business'))),
  foreign key (business_id, conversation_id) references public.conversations (business_id, id) on delete cascade
);
create index messages_conversation_idx on public.messages (conversation_id, created_at desc);

create table public.faqs (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  question    text not null,
  answer      text not null,
  keywords    text[] not null default '{}',
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create table public.opening_hours (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  weekday     smallint not null check (weekday between 0 and 6),   -- 0 = dimanche
  opens_at    time,
  closes_at   time,
  is_closed   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (is_closed or (opens_at is not null and closes_at is not null and opens_at < closes_at))
);

-- ---------------------------------------------------------------- catalogue
create table public.catalog_items (
  id             uuid primary key default gen_random_uuid(),
  business_id    uuid not null references public.businesses(id) on delete cascade,
  kind           text not null check (kind in ('product', 'service')),   -- product = bien
  listing_type   text not null check (listing_type in ('location', 'vente', 'service')),
  reference      text,                                                  -- IMMO-012 / SERV-003
  slug           text check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  public_url     text,
  name           text not null check (length(btrim(name)) > 0),
  description    text,
  price_xaf      integer not null default 0 check (price_xaf >= 0),
  attributes     jsonb not null default '{}'::jsonb check (jsonb_typeof(attributes) = 'object'),
  main_image_url text,
  is_available   boolean not null default true,
  is_published   boolean not null default true,
  deleted_at     timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (business_id, id),
  check ((kind = 'service') = (listing_type = 'service'))
);
create unique index catalog_items_slug_uidx on public.catalog_items (business_id, slug) where slug is not null;
create unique index catalog_items_reference_uidx on public.catalog_items (business_id, reference) where reference is not null;
create index catalog_items_listing_idx on public.catalog_items (business_id, is_published, listing_type, price_xaf) where deleted_at is null;
create index catalog_items_quartier_idx on public.catalog_items (business_id, (attributes->>'quartier'), (attributes->>'type')) where deleted_at is null;

create table public.catalog_reference_counters (
  business_id uuid not null references public.businesses(id) on delete cascade,
  prefix      text not null check (prefix in ('IMMO', 'SERV')),
  last_value  integer not null default 0,
  primary key (business_id, prefix)
);
create or replace function public.set_catalog_reference()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_prefix text; v_n integer;
begin
  if tg_op = 'UPDATE' and old.reference is not null then
    new.reference := old.reference;   -- une référence déjà diffusée ne change jamais
    return new;
  end if;
  if new.reference is not null then return new; end if;
  v_prefix := case when new.listing_type = 'service' then 'SERV' else 'IMMO' end;
  insert into public.catalog_reference_counters as c (business_id, prefix, last_value)
  values (new.business_id, v_prefix, 1)
  on conflict (business_id, prefix) do update set last_value = c.last_value + 1
  returning c.last_value into v_n;
  new.reference := v_prefix || '-' || lpad(v_n::text, greatest(3, length(v_n::text)), '0');
  return new;
end $$;
create trigger trg_catalog_items_reference before insert or update on public.catalog_items
  for each row execute function public.set_catalog_reference();

create table public.catalog_item_images (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null,
  item_id      uuid not null,
  storage_path text not null,
  position     integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint catalog_item_images_item_cfk foreign key (business_id, item_id) references public.catalog_items (business_id, id) on delete cascade
);
create or replace function public.sync_main_image()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_item uuid;
begin
  if tg_op = 'DELETE' then v_item := old.item_id; else v_item := new.item_id; end if;
  update public.catalog_items set main_image_url =
    (select '/public/images/' || i.id from public.catalog_item_images i where i.item_id = v_item order by i.position, i.created_at limit 1)
  where id = v_item;
  return null;
end $$;
create trigger trg_catalog_item_images_main after insert or update or delete on public.catalog_item_images
  for each row execute function public.sync_main_image();

create table public.services (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null,
  catalog_item_id  uuid not null unique,
  duration_minutes integer not null default 90 check (duration_minutes > 0),
  buffer_minutes   integer not null default 15 check (buffer_minutes >= 0),
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, catalog_item_id) references public.catalog_items (business_id, id) on delete cascade
);

-- ---------------------------------------------------------------- équipe et rendez-vous
create table public.resources (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses(id) on delete cascade,
  user_id      uuid references auth.users(id) on delete set null,
  full_name    text not null check (length(btrim(full_name)) > 0),
  role         text not null check (role in ('agent', 'technician')),
  phone        text,
  zones        text[] not null default '{}',
  skills       text[] not null default '{}',
  -- {"1":[["08:00","12:00"],["13:00","17:00"]]} : 0 = dimanche ; la pause = l'écart entre deux plages
  weekly_hours jsonb not null default '{}'::jsonb check (jsonb_typeof(weekly_hours) = 'object'),
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (business_id, id)
);
create table public.resource_absences (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  resource_id uuid not null,
  starts_at   timestamptz not null,
  ends_at     timestamptz not null check (ends_at > starts_at),
  reason      text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (business_id, resource_id) references public.resources (business_id, id) on delete cascade
);

create table public.appointments (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null,
  contact_id          uuid not null,
  kind                text not null check (kind in ('visit', 'intervention')),
  status              text not null default 'requested' check (status in ('requested', 'confirmed', 'rescheduled', 'cancelled', 'done', 'no_show')),
  resource_id         uuid,
  property_id         uuid,
  service_id          uuid,
  starts_at           timestamptz,
  ends_at             timestamptz,
  buffer_minutes      integer not null default 15 check (buffer_minutes >= 0),
  blocked_until       timestamptz,
  hold_expires_at     timestamptz,
  confirmed_at        timestamptz,
  address             text,
  notes               text,
  details             jsonb not null default '{}'::jsonb,
  reminder_sent_at    timestamptz,   -- rappel 24 h
  reminder_2h_sent_at timestamptz,
  followup_sent_at    timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  foreign key (business_id, contact_id) references public.contacts (business_id, id) on delete cascade,
  foreign key (business_id, resource_id) references public.resources (business_id, id),
  foreign key (business_id, property_id) references public.catalog_items (business_id, id),
  foreign key (business_id, service_id) references public.services (business_id, id),
  check ((kind = 'visit' and property_id is not null) or (kind = 'intervention' and service_id is not null)),
  -- Sans créneau : uniquement une demande à assigner à la main.
  check ((starts_at is not null and ends_at is not null and ends_at > starts_at)
      or (starts_at is null and ends_at is null and resource_id is null and status in ('requested', 'cancelled'))),
  constraint appointments_resource_no_overlap
    exclude using gist (resource_id with =, tstzrange(starts_at, blocked_until, '[)') with &&)
    where (resource_id is not null and status <> 'cancelled')
);
create index appointments_agenda_idx on public.appointments (business_id, starts_at);
create index appointments_hold_idx on public.appointments (hold_expires_at) where status = 'requested';

create table public.leads (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  contact_id  uuid,
  full_name   text,
  phone       text not null,
  need        text,
  item_id     uuid,
  source      text not null default 'whatsapp' check (source in ('whatsapp', 'site', 'telephone', 'autre')),
  status      text not null default 'new' check (status in ('new', 'demo_sent', 'appointment_set', 'quote_sent', 'client', 'lost')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (business_id, id),
  unique (business_id, phone),
  foreign key (business_id, contact_id) references public.contacts (business_id, id) on delete set null (contact_id),
  foreign key (business_id, item_id) references public.catalog_items (business_id, id) on delete set null (item_id)
);
create table public.conversation_assignments (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null,
  conversation_id uuid not null,
  resource_id     uuid not null,
  status          text not null default 'assigned' check (status in ('assigned', 'taken', 'closed')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (business_id, conversation_id) references public.conversations (business_id, id) on delete cascade,
  foreign key (business_id, resource_id) references public.resources (business_id, id) on delete cascade
);
create unique index conversation_assignments_open_uidx on public.conversation_assignments (conversation_id) where status <> 'closed';

-- ---------------------------------------------------------------- délai de confirmation
-- Minutes de TRAVAIL de la ressource (horaires moins absences, heure de Douala).
create or replace function public.add_working_minutes(p_resource uuid, p_from timestamptz, p_minutes integer)
returns timestamptz language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_hours jsonb; v_open tstzmultirange; v_away tstzmultirange; v_slot tstzrange; v_start timestamptz;
  v_left interval := make_interval(mins => p_minutes);
  v_day  date := (p_from at time zone 'Africa/Douala')::date;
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
  return p_from + make_interval(mins => p_minutes);   -- sans horaires : jamais de blocage indéfini
end $$;

create table public.business_notifications (
  id                    uuid primary key default gen_random_uuid(),
  business_id           uuid not null references public.businesses(id) on delete cascade,
  kind                  text not null check (kind in ('handover', 'customer_message', 'new_lead', 'appointment_requested',
                                                     'appointment_booked', 'appointment_moved', 'appointment_cancelled')),
  title                 text not null,
  body                  text not null default '',
  conversation_id       uuid references public.conversations(id) on delete cascade,
  appointment_id        uuid references public.appointments(id) on delete cascade,
  lead_id               uuid references public.leads(id) on delete set null,
  recipient_resource_id uuid references public.resources(id) on delete set null,
  read_at               timestamptz,
  pushed_at             timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index business_notifications_list_idx on public.business_notifications (business_id, created_at desc);

create or replace function public.release_expired_holds(p_resource uuid default null, p_except uuid default null)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare v_count integer;
begin
  with expired as (
    update public.appointments set status = 'cancelled'
    where status = 'requested' and resource_id is not null and hold_expires_at <= now()
      and (p_resource is null or resource_id = p_resource) and (p_except is null or id <> p_except)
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

create or replace function public.apply_appointment_rules()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.blocked_until := new.ends_at + make_interval(mins => new.buffer_minutes);
  if new.status = 'requested' and new.resource_id is not null then
    if tg_op = 'UPDATE' then
      if new.resource_id is distinct from old.resource_id or new.starts_at is distinct from old.starts_at then
        new.hold_expires_at := null;
      end if;
    end if;
    -- 30 minutes ouvrées, sans jamais dépasser l'heure du rendez-vous.
    new.hold_expires_at := coalesce(new.hold_expires_at, least(public.add_working_minutes(new.resource_id, now(), 30), new.starts_at));
  else
    new.hold_expires_at := null;
  end if;
  if new.resource_id is not null and new.status <> 'cancelled' then
    perform public.release_expired_holds(new.resource_id, new.id);
  end if;
  return new;
end $$;
create trigger trg_appointments_rules before insert or update on public.appointments
  for each row execute function public.apply_appointment_rules();

-- ---------------------------------------------------------------- exploitation
create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  endpoint    text not null unique check (endpoint like 'https://%'),
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create table public.audit_logs (
  id            uuid primary key default gen_random_uuid(),
  actor_user_id uuid,
  business_id   uuid,
  action        text not null,
  entity_type   text,
  entity_id     text,
  metadata      jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create table public.cron_runs (
  id          uuid primary key default gen_random_uuid(),
  job         text not null,
  ok          boolean not null,
  error       text,
  details     jsonb,
  started_at  timestamptz not null default now(),
  finished_at timestamptz not null default now()
);

-- Minimisation : journaux techniques 30 jours, messages 12 mois.
create or replace function public.purge_old_data()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_events integer; v_messages integer;
begin
  delete from public.webhook_events where created_at < now() - interval '30 days' and processed_at is not null;
  get diagnostics v_events = row_count;
  delete from public.messages where created_at < now() - interval '12 months';
  get diagnostics v_messages = row_count;
  delete from public.business_notifications where created_at < now() - interval '90 days';
  return jsonb_build_object('webhook_events', v_events, 'messages', v_messages);
end $$;

-- ---------------------------------------------------------------- updated_at, verrouillage
do $$
declare t record;
begin
  for t in select c.table_name from information_schema.columns c where c.table_schema = 'public' and c.column_name = 'updated_at' loop
    execute format('create trigger trg_updated_at before update on public.%I for each row execute function public.set_updated_at()', t.table_name);
  end loop;
  for t in select tablename as table_name from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.table_name);
    execute format('revoke all on public.%I from anon, authenticated', t.table_name);
    execute format('grant all on public.%I to service_role', t.table_name);
  end loop;
end $$;
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('catalog-images', 'catalog-images', false, 5242880, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;
commit;
