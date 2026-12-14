/**
 * Bindings Cloudflare + variables Hono. Les secrets se définissent avec `wrangler secret put <NOM>` (prod) ou `.dev.vars` (local).
 * Seules les valeurs non secrètes sont dans `wrangler.toml` ([vars]).
 */
import type { IncomingJob } from '@immoservice/shared';

export interface Bindings {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  /** SECRET. Contourne la RLS : côté serveur uniquement, toujours filtrer par business_id. */
  SUPABASE_SERVICE_ROLE_KEY: string;
  /** SECRETS WhatsApp (Zernio). */
  ZERNIO_API_KEY: string;
  ZERNIO_WEBHOOK_SECRET: string;
  /** VAPID_PRIVATE_KEY est un secret. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;

  /** UUID de l'agence : toute requête est confinée à cette entreprise. */
  BUSINESS_ID?: string;
  APP_ENV: string;
  CORS_ORIGIN: string;
  PUBLIC_DASHBOARD_URL: string;
  PUBLIC_SITE_URL?: string;
  CACHE_VERSION?: string;

  INCOMING_MESSAGES: Queue<IncomingJob>;
  /** Transcription des vocaux. */
  AI: Ai;
  /** Limites de débit et version du catalogue. */
  CACHE: KVNamespace;
  ASSETS?: Fetcher;
  /** Cloudflare Images : photos du site en WebP. Absent = photo d'origine. */
  IMAGE_TOOLS?: any;
}

/** Alias : certains fichiers du socle importent `Env`. */
export type Env = Bindings;

/** Variables posées sur le contexte Hono par les middlewares d'auth (`c.var.*`). */
export interface Variables {
  /** Posé par requireAuth / requireBusiness. */
  userId: string;
  /** Posé par requireBusiness UNIQUEMENT. Toujours issu de la base via le JWT, jamais du client. */
  businessId: string;
  /** Rôle de l'utilisateur DANS cette entreprise (business_users). Posé par requireBusiness. */
  businessRole: import('./db/businesses').BusinessRole;
  /** JWT brut de l'utilisateur (pour un client Supabase soumis à la RLS). */
  accessToken: string;
  /** Claims vérifiés du JWT. */
  jwtClaims: import('./auth/jwt').VerifiedClaims;
}

/** Type d'environnement Hono : `new Hono<AppEnv>()`. */
export type AppEnv = {
  Bindings: Bindings;
  Variables: Variables;
};
