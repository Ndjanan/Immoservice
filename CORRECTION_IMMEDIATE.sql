-- À exécuter dans Supabase > SQL Editor (corrige tout de suite, sans redéploiement).
-- Relie le commerce au compte Zernio du nouveau numéro +237672682294.
update public.whatsapp_accounts
set zernio_account_id = '6b1ec47ba0384264bb1b9978',
    phone_number      = '+237672682294',
    connection_status = 'connected'
where zernio_account_id = '6b0fa3414f95e96da666121c';
-- Doit afficher "1 row" modifiée. Puis : Paramètres > Diagnostic, et écrivez "Bonjour" au numéro depuis un autre téléphone.
