/** Ressources, créneaux et assignation (spécification Immoservice §6). Calculs purs + contrat de stockage. */
export interface Resource {
  id: string; businessId: string; userId?: string | null; fullName: string; role: "agent" | "technician";
  zones: string[]; skills: string[]; weeklyHours: Record<string, [string, string][]>; isActive: boolean;
}
export interface Span { resourceId: string; startsAt: string; endsAt: string }
export type BookingStatus = "requested" | "confirmed" | "rescheduled" | "cancelled" | "done" | "no_show";
export interface Booking {
  id: string; businessId: string; contactId: string; kind: "visit" | "intervention"; status: BookingStatus;
  resourceId: string | null; propertyId: string | null; serviceId: string | null;
  startsAt: string | null; endsAt: string | null; address?: string | null; notes?: string | null; details: Record<string, string>;
}
export type NewBooking = Omit<Booking, "id"> & { bufferMinutes: number };

export interface BookingStore {
  listResources(businessId: string): Promise<Resource[]>;
  listAbsences(businessId: string, fromIso: string): Promise<Span[]>;
  /** Plages occupées (tampon compris) : tout rendez-vous non annulé d'une ressource. */
  listBusy(businessId: string, fromIso: string, exceptId?: string): Promise<Span[]>;
  releaseExpired(): Promise<void>;
  listExpiring(nowIso: string): Promise<Booking[]>;
  /** Fin du délai de confirmation : 30 minutes OUVRÉES de la ressource. */
  holdDeadline(resourceId: string, fromIso: string): Promise<string>;
  create(b: NewBooking): Promise<Booking>;
  get(id: string): Promise<Booking | null>;
  update(id: string, patch: Partial<Pick<Booking, "status" | "resourceId" | "startsAt" | "endsAt">> & { confirmedAt?: string; sent?: "24h" | "2h" | "followup" }): Promise<void>;
  listUpcoming(contactId: string, nowIso: string): Promise<Booking[]>;
  /** Rendez-vous confirmés ou déplacés dont le début (ou la fin, pour le suivi) tombe dans l'intervalle. */
  listDue(kind: "24h" | "2h" | "followup", fromIso: string, toIso: string): Promise<Booking[]>;
  upsertLead(l: { businessId: string; contactId: string; phone: string; name?: string | null; need: string; itemId?: string | null }): Promise<void>;
  notify(n: { businessId: string; kind: "appointment_requested" | "appointment_moved" | "appointment_cancelled" | "appointment_booked" | "handover"; title: string; body: string; resourceId?: string | null; appointmentId?: string | null; conversationId?: string | null }): Promise<void>;
  assign(a: { businessId: string; conversationId: string; resourceId: string }): Promise<void>;
  savePhoto(businessId: string, data: ArrayBuffer, mime: string): Promise<string>;
}

export const BUFFER_MIN = 15;
export const MIN_LEAD_MIN = 60;
const STEP = 30 * 60_000;
const DOUALA = 3_600_000; // UTC+1 toute l'année

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export function eligibleForVisit(resources: Resource[], quartier: string): Resource[] {
  return resources.filter((r) => r.isActive && r.role === "agent" && r.zones.some((z) => norm(z) === norm(quartier)));
}
/** Sans zone renseignée = toute la ville ; « Douala » aussi. Sinon la zone doit figurer dans l'adresse. */
export function eligibleForIntervention(resources: Resource[], skill: string, address: string): Resource[] {
  return resources.filter((r) => r.isActive && r.role === "technician" && r.skills.some((s) => norm(s) === norm(skill)) &&
    (!r.zones.length || r.zones.some((z) => norm(z) === "douala" || norm(address).includes(norm(z)))));
}

export interface Slot { startsAt: string; endsAt: string; resourceId: string }

export function computeSlots(p: {
  resources: Resource[]; busy: Span[]; absences: Span[]; now: Date; durationMinutes: number;
  /** Début au plus tôt par ressource (le temps qu'elle puisse confirmer). */
  notBefore?: Record<string, string>; count?: number;
}): Slot[] {
  const { resources, busy, absences, now, durationMinutes } = p;
  const count = p.count ?? 3;
  const dur = durationMinutes * 60_000;
  const lead = now.getTime() + MIN_LEAD_MIN * 60_000;
  const weekStart = (() => { const d = new Date(now.getTime() + DOUALA); d.setUTCHours(0, 0, 0, 0); return d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000 - DOUALA; })();
  const load = (id: string) => busy.filter((b) => b.resourceId === id && Date.parse(b.startsAt) >= weekStart && Date.parse(b.startsAt) < weekStart + 7 * 86_400_000).length;
  const hits = (list: Span[], id: string, from: number, to: number) => list.some((b) => b.resourceId === id && from < Date.parse(b.endsAt) && to > Date.parse(b.startsAt));
  const out: Slot[] = [];
  for (let day = 0; day < 21 && out.length < count; day++) {
    const local = new Date(now.getTime() + DOUALA + day * 86_400_000);
    const date = local.toISOString().slice(0, 10);
    const free = new Map<number, string[]>();
    for (const r of resources) {
      const min = Math.max(lead, Date.parse(p.notBefore?.[r.id] ?? "") || 0);
      for (const [open, close] of r.weeklyHours[String(local.getUTCDay())] ?? []) {
        const end = Date.parse(`${date}T${close}:00+01:00`);
        for (let s = Date.parse(`${date}T${open}:00+01:00`); s + dur <= end; s += STEP) {
          if (s < min || hits(absences, r.id, s, s + dur) || hits(busy, r.id, s, s + dur + BUFFER_MIN * 60_000)) continue;
          free.set(s, [...(free.get(s) ?? []), r.id]);
        }
      }
    }
    let onThisDay = 0, last = 0;
    for (const s of [...free.keys()].sort((a, b) => a - b)) {
      if (out.length >= count || onThisDay >= 2) break;
      if (onThisDay && s < last + 2 * 3_600_000) continue; // propositions espacées
      const id = free.get(s)!.sort((a, b) => load(a) - load(b))[0];
      out.push({ startsAt: new Date(s).toISOString(), endsAt: new Date(s + dur).toISOString(), resourceId: id });
      last = s; onThisDay++;
    }
  }
  return out;
}
