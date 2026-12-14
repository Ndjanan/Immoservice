/** Dépendances injectables (tests = faux services ; production = wiring.ts). */
import type { BotAccess, Messenger } from "../../../../packages/shared/src/contracts";
import type { BookingStore } from "./immo/booking";
import type { EngineStore } from "./types";
import type { Transcribe } from "./voice";

export interface RateLimiter { allow(key: string, limit: number, windowSec: number): Promise<boolean> }

export interface EngineDeps {
  store: EngineStore;
  booking: BookingStore;
  messenger: Messenger;
  transcribe?: Transcribe;
  getBotAccess(botId: string): Promise<BotAccess>;
  rateLimiter: RateLimiter;
  normalizePhone(raw: string): string;
  now(): Date;
  log(level: "info" | "warn" | "error", msg: string, extra?: Record<string, unknown>): void;
}
