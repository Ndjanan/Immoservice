import { getSupabaseAdmin } from "../auth";
import { getBotAccess } from "../bot/access";
import type { Bindings } from "../env";
import { normalizePhone } from "../lib";
import { createMessenger } from "../whatsapp";
import { makeNormalizer } from "../whatsapp/phone";
import type { EngineDeps } from "./deps";
import { createSupabaseBookingStore } from "./immo/store.supabase";
import { createKvRateLimiter } from "./ratelimit";
import { createSupabaseEngineStore } from "./store.supabase";
import { workersTranscribe } from "./voice";

export function defaultDeps(env: Bindings): EngineDeps {
  const db = getSupabaseAdmin(env);
  return {
    store: createSupabaseEngineStore(db, { siteUrl: env.PUBLIC_SITE_URL }),
    booking: createSupabaseBookingStore(db),
    messenger: createMessenger(env),
    transcribe: env.AI ? workersTranscribe(env) : undefined,
    getBotAccess: (botId) => getBotAccess(env, botId),
    rateLimiter: createKvRateLimiter(env.CACHE),
    normalizePhone: makeNormalizer(normalizePhone as (raw: string) => string),
    now: () => new Date(),
    log: (level, msg, extra) => console[level](JSON.stringify({ scope: "engine", msg, ...extra }))
  };
}
