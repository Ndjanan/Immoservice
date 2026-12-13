-- Données FICTIVES de démonstration : 3 biens à Logpom, 2 à Logbessou, 3 services.
-- À exécuter dans le SQL Editor APRÈS provision_business (slug 'immoservice'). Rejouable sans doublon.
do $$
declare b uuid; r record; v_item uuid;
begin
  select id into b from public.businesses where slug = 'immoservice';
  if b is null then raise exception 'Entreprise « immoservice » introuvable : lancez d''abord provision_business.'; end if;

  for r in select * from (values
    ('location', 'Studio à Logpom', 'studio-logpom-immoservice', 80000, 'Studio propre avec eau, électricité et parking.',
     '{"type":"studio","quartier":"Logpom","pieces":1,"surface_m2":35,"disponible_le":null,"options":["eau","electricite","parking"]}'),
    ('location', 'Studio meublé à Logpom', 'studio-meuble-logpom-immoservice', 95000, 'Studio meublé, résidence gardée.',
     '{"type":"studio","quartier":"Logpom","pieces":1,"surface_m2":32,"disponible_le":null,"options":["eau","electricite","securite"]}'),
    ('location', 'Appartement 3 pièces à Logpom', 'appartement-3-pieces-logpom-immoservice', 150000, 'Appartement lumineux avec parking.',
     '{"type":"appartement","quartier":"Logpom","pieces":3,"surface_m2":85,"disponible_le":null,"options":["eau","electricite","parking","securite"]}'),
    ('location', 'Studio à Logbessou', 'studio-logbessou-immoservice', 70000, 'Studio calme, proche des commerces.',
     '{"type":"studio","quartier":"Logbessou","pieces":1,"surface_m2":28,"disponible_le":"2027-01-05","options":["eau","electricite"]}'),
    ('location', 'Appartement 2 pièces à Logbessou', 'appartement-2-pieces-logbessou-immoservice', 110000, 'Deux pièces avec cuisine séparée.',
     '{"type":"appartement","quartier":"Logbessou","pieces":2,"surface_m2":55,"disponible_le":null,"options":["eau","electricite","securite"]}'),
    ('service', 'Électricité bâtiment', 'electricite-batiment', 0, 'Installation et dépannage électrique.',
     '{"categorie":"electricite","zone":"Douala","delai":"À confirmer par un agent","sur_devis":true}'),
    ('service', 'Installation photovoltaïque', 'installation-photovoltaique', 0, 'Étude et pose de panneaux solaires.',
     '{"categorie":"photovoltaique","zone":"Douala","delai":"À confirmer par un agent","sur_devis":true}'),
    ('service', 'Maintenance technique', 'maintenance-technique', 0, 'Entretien et réparation des installations.',
     '{"categorie":"maintenance","zone":"Douala","delai":"À confirmer par un agent","sur_devis":true}')
  ) as t(listing_type, name, slug, price, description, attributes)
  loop
    if exists (select 1 from public.catalog_items where business_id = b and slug = r.slug) then continue; end if;
    insert into public.catalog_items (business_id, kind, name, slug, price_xaf, description, listing_type, attributes, category)
    values (b, case when r.listing_type = 'service' then 'service' else 'product' end, r.name, r.slug, r.price, r.description,
            r.listing_type, r.attributes::jsonb, case when r.listing_type = 'service' then 'Services techniques' else 'Biens à louer' end)
    returning id into v_item;
    if r.listing_type = 'service' then
      insert into public.services (business_id, catalog_item_id, duration_minutes, buffer_minutes) values (b, v_item, 90, 15);
    end if;
  end loop;

  -- Ressources FICTIVES (à remplacer par les vrais agents) : lundi à samedi, 8h-12h et 13h-17h.
  for r in select * from (values
    ('Agent démo Logpom', 'agent', '{Logpom}', '{}'),
    ('Agent démo Logbessou', 'agent', '{Logbessou}', '{}'),
    ('Technicien démo', 'technician', '{Douala}', '{electricite,photovoltaique,maintenance}')
  ) as t(full_name, role, zones, skills)
  loop
    if not exists (select 1 from public.resources x where x.business_id = b and x.full_name = r.full_name) then
      insert into public.resources (business_id, full_name, role, zones, skills, weekly_hours)
      select b, r.full_name, r.role, r.zones::text[], r.skills::text[],
             jsonb_object_agg(d::text, '[["08:00","12:00"],["13:00","17:00"]]'::jsonb) from generate_series(1, 6) d;
    end if;
  end loop;
end $$;
