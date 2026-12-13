# Immoservice — mise en service (rien n'est déployé sans validation)

1. Projet Supabase DÉDIÉ : appliquer les migrations (`supabase db push`), puis `provision_business`.
   Puis, pour la démo : exécuter `clients/immoservice/demo.sql` (données fictives).
2. Cloudflare : KV `immoservice-cache`, files `immoservice-incoming` et `immoservice-incoming-dlq`, un domaine.
3. Remplir tous les `REPLACE_*` de `wrangler.toml`.
4. Secrets : SUPABASE_SERVICE_ROLE_KEY, ZERNIO_API_KEY, ZERNIO_WEBHOOK_SECRET, VAPID_PRIVATE_KEY.
   Guide complet : `docs/IMMOSERVICE_DEPLOIEMENT.md`.
5. Message d'accueil (tableau de bord → Paramètres) : « Bonjour et bienvenue chez Immoservice. »
6. `npm run deploy:immoservice -- --dry-run`, puis sans `--dry-run`.
7. Webhook Zernio : `https://<domaine>/webhooks/zernio`.
8. Faire approuver par Meta trois modèles (variables {{1}} = date, {{2}} = entreprise) : `rdv_mise_a_jour`, `rappel_rdv_immo`, `suivi_rdv`.
9. Dans `demo.sql`, les agents et le technicien sont fictifs : les remplacer par les vrais.
