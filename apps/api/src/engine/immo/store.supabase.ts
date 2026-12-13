import type { SupabaseClient } from "@supabase/supabase-js";
import { SlotTakenError } from "../types";
import type { Booking, BookingStore } from "./booking";

const ok = <T>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(`Supabase: ${r.error.message}`); return r.data; };
const map = (r: any): Booking => ({
  id: r.id, businessId: r.business_id, contactId: r.contact_id, kind: r.kind, status: r.status, resourceId: r.resource_id, propertyId: r.property_id,
  serviceId: r.service_id, startsAt: r.starts_at, endsAt: r.ends_at, address: r.address, notes: r.notes, details: r.details ?? {}
});
const SENT = { "24h": "reminder_sent_at", "2h": "reminder_2h_sent_at", followup: "followup_sent_at" } as const;

export function createSupabaseBookingStore(db: SupabaseClient): BookingStore {
  const slotError = (error: { code?: string; message: string }) => (error.code === "23P01" ? new SlotTakenError("slot_taken") : new Error(`Supabase: ${error.message}`));
  return {
    async listResources(businessId) {
      return (ok(await db.from("resources").select("*").eq("business_id", businessId).eq("is_active", true)) ?? []).map((r: any) => ({
        id: r.id, businessId: r.business_id, userId: r.user_id, fullName: r.full_name, role: r.role, zones: r.zones ?? [], skills: r.skills ?? [], weeklyHours: r.weekly_hours ?? {}, isActive: r.is_active
      }));
    },
    async listAbsences(businessId, from) {
      return (ok(await db.from("resource_absences").select("*").eq("business_id", businessId).gt("ends_at", from)) ?? []).map((r: any) => ({ resourceId: r.resource_id, startsAt: r.starts_at, endsAt: r.ends_at }));
    },
    async listBusy(businessId, from, exceptId) {
      let q = db.from("appointments").select("id, resource_id, starts_at, blocked_until").eq("business_id", businessId).not("resource_id", "is", null).neq("status", "cancelled").gt("blocked_until", from);
      if (exceptId) q = q.neq("id", exceptId);
      return (ok(await q.limit(2000)) ?? []).map((r: any) => ({ resourceId: r.resource_id, startsAt: r.starts_at, endsAt: r.blocked_until }));
    },
    async releaseExpired() { ok(await db.rpc("release_expired_holds")); },
    async listExpiring(now) { return (ok(await db.from("appointments").select("*").eq("status", "requested").not("resource_id", "is", null).lte("hold_expires_at", now).limit(100)) ?? []).map(map); },
    async holdDeadline(resourceId, from) { return ok(await db.rpc("add_working_minutes", { p_resource: resourceId, p_from: from, p_minutes: 30 })) as unknown as string; },
    async create(b) {
      const { data, error } = await db.from("appointments").insert({
        business_id: b.businessId, contact_id: b.contactId, kind: b.kind, status: b.status, resource_id: b.resourceId, property_id: b.propertyId, service_id: b.serviceId,
        starts_at: b.startsAt, ends_at: b.endsAt, address: b.address ?? null, notes: b.notes ?? null, details: b.details, buffer_minutes: b.bufferMinutes
      }).select("*").single();
      if (error) throw slotError(error);
      return map(data);
    },
    async get(id) { const r = ok(await db.from("appointments").select("*").eq("id", id).maybeSingle()); return r ? map(r) : null; },
    async update(id, p) {
      const patch: Record<string, unknown> = {};
      if (p.status) patch.status = p.status;
      if (p.resourceId !== undefined) patch.resource_id = p.resourceId;
      if (p.startsAt !== undefined) Object.assign(patch, { starts_at: p.startsAt, ends_at: p.endsAt, reminder_sent_at: null, reminder_2h_sent_at: null });
      if (p.confirmedAt) patch.confirmed_at = p.confirmedAt;
      if (p.sent) patch[SENT[p.sent]] = new Date().toISOString();
      const { error } = await db.from("appointments").update(patch).eq("id", id);
      if (error) throw slotError(error);
    },
    async listUpcoming(contactId, now) {
      // Les demandes sans créneau (à assigner) restent visibles.
      return (ok(await db.from("appointments").select("*").eq("contact_id", contactId).in("kind", ["visit", "intervention"]).in("status", ["requested", "confirmed", "rescheduled"])
        .or(`starts_at.gt.${now},starts_at.is.null`).order("starts_at", { ascending: true })) ?? []).map(map);
    },
    async listDue(kind, from, to) {
      const col = kind === "followup" ? "ends_at" : "starts_at";
      return (ok(await db.from("appointments").select("*").in("kind", ["visit", "intervention"]).in("status", kind === "followup" ? ["confirmed", "rescheduled", "done"] : ["confirmed", "rescheduled"])
        .is(SENT[kind], null).gte(col, from).lte(col, to).limit(200)) ?? []).map(map);
    },
    async upsertLead(l) {
      const found = ok(await db.from("leads").select("id").eq("business_id", l.businessId).eq("phone", l.phone).maybeSingle()) as { id: string } | null;
      const patch = { contact_id: l.contactId, need: l.need, item_id: l.itemId ?? null, status: "appointment_set", ...(l.name ? { full_name: l.name } : {}) };
      if (found) ok(await db.from("leads").update(patch).eq("id", found.id));
      else ok(await db.from("leads").insert({ ...patch, business_id: l.businessId, phone: l.phone, source: "whatsapp" }));
    },
    async notify(n) {
      ok(await db.from("business_notifications").insert({ business_id: n.businessId, kind: n.kind, title: n.title, body: n.body.slice(0, 500), recipient_resource_id: n.resourceId ?? null, appointment_id: n.appointmentId ?? null, conversation_id: n.conversationId ?? null }));
    },
    async assign(a) {
      ok(await db.from("conversation_assignments").update({ status: "closed" }).eq("conversation_id", a.conversationId).neq("status", "closed"));
      ok(await db.from("conversation_assignments").insert({ business_id: a.businessId, conversation_id: a.conversationId, resource_id: a.resourceId }));
    },
    async savePhoto(businessId, data, mime) {
      const path = `${businessId}/interventions/${crypto.randomUUID()}.${mime === "image/png" ? "png" : "jpg"}`;
      const up = await db.storage.from("catalog-images").upload(path, data, { contentType: mime, upsert: false });
      if (up.error) throw new Error(`Supabase: ${up.error.message}`);
      return path;
    }
  };
}
