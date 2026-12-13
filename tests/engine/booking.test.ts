import { beforeEach, describe, expect, it } from "vitest";
import { computeSlots, eligibleForIntervention, eligibleForVisit, type Booking, type BookingStore, type Resource } from "../../apps/api/src/engine/immo/booking";
import { agentAction, runImmoJobs } from "../../apps/api/src/engine/immo/jobs";
import { SlotTakenError, type CatalogItem } from "../../apps/api/src/engine/types";
import { BUSINESS_ID, makeWorld, type World } from "./helpers";

const day: [string, string][] = [["08:00", "12:00"], ["13:00", "17:00"]];
const week = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), day]));
const res = (id: string, role: Resource["role"], zones: string[], skills: string[] = []): Resource => ({ id, businessId: BUSINESS_ID, fullName: `Agent ${id}`, role, zones, skills, weeklyHours: week, isActive: true });

function fakeBooking(w: World) {
  const rows: (Booking & { blockedUntil?: string; sentKinds: string[] })[] = [];
  const notes: { title: string; body: string; resourceId?: string | null }[] = [];
  const expired = new Set<string>();
  const clash = (id: string | null, resourceId: string | null, start: string | null, end: string | null) =>
    !!resourceId && rows.some((r) => r.id !== id && r.resourceId === resourceId && r.status !== "cancelled" && Date.parse(start!) < Date.parse(r.endsAt!) + 900_000 && Date.parse(end!) + 900_000 > Date.parse(r.startsAt!));
  const store: BookingStore = {
    listResources: async () => [res("A", "agent", ["Logpom"]), res("T", "technician", ["Douala"], ["electricite"])],
    listAbsences: async () => [],
    listBusy: async (_b, _f, except) => rows.filter((r) => r.resourceId && r.status !== "cancelled" && r.id !== except).map((r) => ({ resourceId: r.resourceId!, startsAt: r.startsAt!, endsAt: new Date(Date.parse(r.endsAt!) + 900_000).toISOString() })),
    releaseExpired: async () => { for (const r of rows) if (expired.has(r.id) && r.status === "requested") r.status = "cancelled"; },
    listExpiring: async () => rows.filter((r) => expired.has(r.id) && r.status === "requested"),
    holdDeadline: async (_r, from) => new Date(Date.parse(from) + 30 * 60_000).toISOString(),
    create: async (b) => { if (clash(null, b.resourceId, b.startsAt, b.endsAt)) throw new SlotTakenError("slot_taken"); const row = { ...b, id: `b${rows.length + 1}`, sentKinds: [] }; rows.push(row); return row; },
    get: async (id) => rows.find((r) => r.id === id) ?? null,
    update: async (id, p) => {
      const r = rows.find((x) => x.id === id)!;
      const { confirmedAt: _c, sent, ...patch } = p;
      if (patch.startsAt && clash(id, patch.resourceId ?? r.resourceId, patch.startsAt, patch.endsAt!)) throw new SlotTakenError("slot_taken");
      Object.assign(r, patch); if (sent) r.sentKinds.push(sent);
    },
    listUpcoming: async (contactId, now) => rows.filter((r) => r.contactId === contactId && ["requested", "confirmed", "rescheduled"].includes(r.status) && (!r.startsAt || r.startsAt > now)),
    listDue: async (kind, from, to) => rows.filter((r) => ["confirmed", "rescheduled"].includes(r.status) && !r.sentKinds.includes(kind) && r.startsAt! >= from && r.startsAt! <= to && kind !== "followup"),
    upsertLead: async () => {}, notify: async (n) => void notes.push(n), assign: async () => {}, savePhoto: async () => "p.jpg"
  };
  w.deps.booking = store;
  return { rows, notes, expired, store };
}

const studio: CatalogItem = { id: "studio", businessId: BUSINESS_ID, kind: "product", name: "Studio à Logpom", priceXaf: 80000, variants: [], stockQuantity: null, isAvailable: true, imagePath: null,
  listingType: "location", reference: "IMMO-001", slug: "studio", attributes: { type: "studio", quartier: "Logpom", pieces: 1 } };
const elec = { ...studio, id: "elec", kind: "service" as const, listingType: "service" as const, reference: "SERV-001", name: "Électricité", attributes: { categorie: "electricite" } as never };

let w: World, f: ReturnType<typeof fakeBooking>;
beforeEach(() => {
  w = makeWorld();
  Object.assign(w.store.ctx.business, { immo: true, commerce: false, businessName: "Immoservice" });
  w.store.catalog = [studio, elec];
  f = fakeBooking(w);
});
const status = () => w.store.conversations[0].status;
async function book() {
  await w.say("IMMO-001");
  const slots = await w.say("oui");
  await w.say("1"); await w.say("Jean Mballa"); await w.say("677000000");
  return { slots, done: await w.say("oui") };
}

describe("visite", () => {
  it("trois créneaux, nom, numéro, confirmation, transfert et notification", async () => {
    const { slots, done } = await book();
    expect(slots).toContain("3. ");
    expect(done).toContain("pas encore confirmée");
    expect(f.rows).toHaveLength(1);
    expect(f.rows[0]).toMatchObject({ status: "requested", resourceId: "A", kind: "visit", propertyId: "studio" });
    expect(status()).toBe("human_handover");
    expect(f.notes[0].resourceId).toBe("A");
    expect(f.notes[0].body).toContain("Jean Mballa");
  });
  it("« confirmer » fonctionne pendant le transfert", async () => {
    await book();
    expect(await w.say("confirmer")).toContain("agent doit encore valider");
    expect(f.rows[0].status).toBe("requested");
    expect(f.notes.at(-1)!.title).toContain("à valider");
  });
  it("« modifier » propose de nouveaux créneaux et déplace la même ligne", async () => {
    await book(); const before = f.rows[0].startsAt;
    expect(await w.say("modifier")).toContain("1. ");
    expect(await w.say("2")).toContain("déplacé");
    expect(f.rows).toHaveLength(1);
    expect(f.rows[0].startsAt).not.toBe(before);
  });
  it("« annuler » libère immédiatement le créneau", async () => {
    await book();
    expect(await w.say("annuler")).toContain("annulé");
    expect(f.rows[0].status).toBe("cancelled");
    expect(await f.store.listBusy(BUSINESS_ID, "2000-01-01")).toHaveLength(0);
    expect(status()).toBe("human_handover");
  });
  it("« parler à un agent » prévient l'agent assigné ; les autres messages restent sans réponse du bot", async () => {
    await book();
    expect(await w.say("je veux parler à un agent")).toContain("transmise");
    expect(f.notes.at(-1)!.resourceId).toBe("A");
    expect(await w.say("merci beaucoup")).toBe("");
  });
  it("demande expirée : créneau libéré et client prévenu", async () => {
    await book(); f.expired.add("b1");
    expect((await runImmoJobs(w.deps)).expired).toBe(1);
    expect(f.rows[0].status).toBe("cancelled");
    expect(status()).toBe("open");
    expect(w.messenger.sent.at(-1)!.text).toContain("libéré");
  });
  it("confirmation par l'agent : le client reçoit son nom", async () => {
    await book();
    const r = await agentAction(w.deps, "b1", "confirm", { businessId: BUSINESS_ID });
    expect(r.status).toBe("confirmed");
    expect(w.messenger.sent.at(-1)!.text).toContain("Agent A");
    await expect(agentAction(w.deps, "b1", "confirm", { businessId: "autre" })).rejects.toThrow("introuvable");
  });
});

describe("intervention", () => {
  it("bâtiment, installation, adresse, urgence, photo, créneau", async () => {
    await w.say("SERV-001");
    expect(await w.say("oui")).toContain("bâtiment");
    await w.say("Maison"); await w.say("existante"); await w.say("Logbessou, carrefour"); await w.say("1");
    expect(await w.say("passer")).toContain("créneaux");
    await w.say("1"); await w.say("Jean Mballa"); await w.say("oui");
    await w.say("oui");
    expect(f.rows[0]).toMatchObject({ kind: "intervention", resourceId: "T", address: "Logbessou, carrefour" });
    expect(f.rows[0].notes).toContain("urgent");
  });
});

describe("créneaux", () => {
  const now = new Date("2027-01-04T07:00:00+01:00"); // lundi
  const base = { resources: [res("A", "agent", ["Logpom"])], absences: [], busy: [], now, durationMinutes: 45 };
  const local = (iso: string) => new Date(Date.parse(iso) + 3_600_000).toISOString().slice(11, 16);
  it("respecte le délai de 60 minutes, les horaires et la pause", () => {
    const s = computeSlots(base);
    expect(s).toHaveLength(3);
    for (const x of s) { expect(local(x.startsAt) >= "08:00").toBe(true); expect(local(x.endsAt) <= "17:00").toBe(true); expect(local(x.startsAt) >= "12:00" && local(x.startsAt) < "13:00").toBe(false); }
  });
  it("jamais de chevauchement, tampon compris, ni pendant une absence", () => {
    const busy = [{ resourceId: "A", startsAt: "2027-01-04T08:00:00+01:00", endsAt: "2027-01-04T12:00:00+01:00" }];
    expect(local(computeSlots({ ...base, busy })[0].startsAt)).toBe("13:00");
    const absences = [{ resourceId: "A", startsAt: "2027-01-04T00:00:00+01:00", endsAt: "2027-01-05T00:00:00+01:00" }];
    expect(computeSlots({ ...base, absences })[0].startsAt.startsWith("2027-01-05")).toBe(true);
  });
  it("choisit la ressource la moins chargée et filtre zone et compétence", () => {
    const two = [res("A", "agent", ["Logpom"]), res("B", "agent", ["Logpom"])];
    const busy = [{ resourceId: "A", startsAt: "2027-01-08T08:00:00+01:00", endsAt: "2027-01-08T09:00:00+01:00" }];
    expect(computeSlots({ ...base, resources: two, busy })[0].resourceId).toBe("B");
    expect(eligibleForVisit(two, "Logbessou")).toHaveLength(0);
    expect(eligibleForIntervention([res("T", "technician", ["Logpom"], ["electricite"])], "electricite", "Akwa")).toHaveLength(0);
  });
});
