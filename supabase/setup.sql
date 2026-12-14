-- À exécuter UNE fois dans le SQL Editor après `supabase db push`. Remplacer l'e-mail du propriétaire.
do $$
declare b uuid;
begin
  if exists (select 1 from public.businesses) then raise notice 'Agence déjà créée.'; return; end if;
  insert into public.businesses (business_name, city, owner_email) values ('Immoservice', 'Douala', 'REMPLACER@example.com') returning id into b;
  insert into public.bots (business_id, welcome_message) values (b, 'Bonjour et bienvenue chez Immoservice.');
end $$;
select id as "BUSINESS_ID" from public.businesses;
