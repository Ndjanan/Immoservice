-- Une notification n'est poussée qu'une fois (réservée par pushed_at avant l'envoi).
begin;
alter table public.business_notifications add column pushed_at timestamptz;
update public.business_notifications set pushed_at = now();
create index business_notifications_to_push_idx on public.business_notifications (business_id, created_at) where pushed_at is null;
commit;
