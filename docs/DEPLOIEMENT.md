# Immoservice — guide de déploiement

Rien n'est déployé sans validation. Un seul Worker sert le site, `/admin`, l'API, le webhook, le cron et la file.

## À réunir avant
Numéro WhatsApp Business, adresse, horaires, e-mail, logo, liste des agents et techniciens (horaires, zones, compétences), un nom de domaine dans Cloudflare.

## 1. Supabase (projet DÉDIÉ à Immoservice)
1. `supabase link --project-ref <ref>` puis `supabase db push`.
2. SQL Editor : mettre l'e-mail du propriétaire dans `supabase/setup.sql`, l'exécuter et noter le BUSINESS_ID affiché.
3. Démonstration seulement : exécuter `supabase/demo.sql` (données FICTIVES, à supprimer avant la mise en service).

## 2. Cloudflare
```
npx wrangler kv namespace create immoservice-cache
npx wrangler queues create immoservice-incoming
npx wrangler queues create immoservice-incoming-dlq
npm run vapid
```
Dans `wrangler.toml` : remplacer tous les `REPLACE_*`, puis ajouter le domaine **au-dessus de la première section `[...]`** :
```
routes = [{ pattern = "immoservice.example", custom_domain = true }]
```
Sans domaine personnalisé, le cache du site ne fonctionne pas. La conversion des photos (binding `IMAGE_TOOLS`) utilise Cloudflare Images : vérifier son activation et son tarif.

Secrets, un par un, avec `npx wrangler secret put <NOM>` :
`SUPABASE_SERVICE_ROLE_KEY`, `ZERNIO_API_KEY`, `ZERNIO_WEBHOOK_SECRET`, `VAPID_PRIVATE_KEY`.

## 3. Valeurs du site
Remplacer le numéro, l'adresse et les horaires provisoires dans `apps/site/src/config/client.ts`, et passer `demoNotice` à `false`.

## 4. Déployer
```
npm run typecheck && npm test
npm run deploy:immoservice -- --dry-run
npm run deploy:immoservice
```

## 5. WhatsApp
1. `/admin` → Paramètres → « Connecter mon WhatsApp », puis « Faire le diagnostic ». Webhook : `https://<domaine>/webhooks/zernio`.
2. Faire approuver par Meta (variables {{1}} date, {{2}} entreprise) : `rdv_mise_a_jour`, `rappel_rdv_immo`, `suivi_rdv`.

## 6. Équipe
1. Le propriétaire se connecte sur `/admin` avec l'e-mail mis dans `setup.sql`, règle le message d'accueil, les horaires et la FAQ, puis crée agents et techniciens (« Équipe, horaires et zones »).
2. Compte d'un agent : il s'inscrit sur `/admin`, puis dans le SQL Editor :
```
insert into public.business_users (business_id, user_id, role)
select '<BUSINESS_ID>', id, 'support' from auth.users where email = '<email-agent>';
```
3. Sur chaque téléphone : « Installer l'application », puis Notifications → « Activer ». iPhone : installer d'abord via Safari (iOS 16.4 minimum).

## Vérifications après déploiement
- Le site, une fiche et `/services-techniques` s'affichent sur un téléphone ; chronométrer le chargement (objectif < 3 s).
- Un bouton WhatsApp du site donne la bonne fiche dans la conversation, avec sa photo.
- Une visite de bout en bout : demande, notification push, confirmation par l'agent, message au client.
- Modifier un prix : le site suit en une à deux minutes.

## Retour arrière
`npx wrangler rollback` (le code seulement : les migrations restent).

## Supabase Auth
Dans Authentication → URL Configuration, mettre `https://<domaine>/admin` comme Site URL et dans les Redirect URLs. Les modèles d'e-mail sont dans `supabase/email-templates/`.
