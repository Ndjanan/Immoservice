-- catalog_items.main_image_url suit toujours la première photo de l'article.
begin;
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
revoke all on function public.sync_main_image() from public, anon, authenticated;
create trigger trg_catalog_item_images_main
  after insert or update or delete on public.catalog_item_images
  for each row execute function public.sync_main_image();
update public.catalog_items c set main_image_url =
  (select '/public/images/' || i.id from public.catalog_item_images i where i.item_id = c.id order by i.position, i.created_at limit 1);
commit;
