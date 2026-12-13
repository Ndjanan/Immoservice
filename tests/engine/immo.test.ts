import { beforeEach, describe, expect, it } from "vitest";
import { extractReference, parseCriteria } from "../../apps/api/src/engine/flows/immo";
import type { CatalogItem } from "../../apps/api/src/engine/types";
import { BUSINESS_ID, makeWorld, type World } from "./helpers";

const item = (id: string, reference: string, name: string, price: number, attributes: CatalogItem["attributes"], extra: Partial<CatalogItem> = {}): CatalogItem => ({
  id, businessId: BUSINESS_ID, kind: "product", name, priceXaf: price, variants: [], stockQuantity: null, isAvailable: true, imagePath: null,
  listingType: "location", reference, slug: id, attributes, ...extra
});
let w: World;
beforeEach(() => {
  w = makeWorld();
  Object.assign(w.store.ctx.business, { immo: true, commerce: false, city: "Douala", siteUrl: "https://immo.test", businessName: "Immoservice" });
  w.store.faqs = [];
  w.store.catalog = [
    item("studio-logpom", "IMMO-001", "Studio à Logpom", 80000, { type: "studio", quartier: "Logpom", pieces: 1, surface_m2: 35 }, { imagePath: "a.webp", description: "Studio propre" }),
    item("studio-logbessou", "IMMO-002", "Studio à Logbessou", 70000, { type: "studio", quartier: "Logbessou", pieces: 1, surface_m2: 28, disponible_le: "2099-01-05" }),
    item("studio-meuble", "IMMO-003", "Studio meublé", 95000, { type: "studio", quartier: "Logpom", pieces: 1, surface_m2: 32 }),
    item("appart", "IMMO-004", "Appartement Logpom", 150000, { type: "appartement", quartier: "Logpom", pieces: 3, surface_m2: 85 }),
    item("elec", "SERV-001", "Électricité bâtiment", 0, { zone: "Douala" }, { kind: "service", listingType: "service" })
  ];
});
const status = () => w.store.conversations[0].status;

describe("assistant Immoservice", () => {
  it("accueil à quatre choix", async () => {
    const r = await w.say("Bonjour");
    for (const l of ["1. Voir les biens disponibles", "2. Demander une visite", "3. Demander une intervention technique", "4. Parler à un agent"]) expect(r).toContain(l);
  });
  it("référence venue du site : données exactes, image, lien", async () => {
    const r = await w.say("Bonjour, je viens du site. Je m'intéresse au bien IMMO-001.");
    for (const s of ["Studio à Logpom", "35 m²", "1 pièce", "Disponible immédiatement", "https://immo.test/biens/studio-logpom", "programmer une visite"]) expect(r).toContain(s);
    expect(r.replace(/\s/g, " ")).toMatch(/80 000.*\/mois/);
    expect(w.messenger.sent.some((s) => s.kind === "image")).toBe(true);
  });
  it("référence inconnue ou non publiée : un agent vérifie, rien n'est inventé", async () => {
    const r = await w.say("Je m'intéresse au bien IMMO-099");
    expect(r).toContain("agent va vérifier");
    expect(r).not.toContain("FCFA");
    expect(status()).toBe("human_handover");
  });
  it("trois critères d'un coup : 3 options au plus, écarts signalés", async () => {
    const r = await w.say("Je cherche un studio à Logpom, budget 80 000");
    expect(r).toContain("les 3 options");
    expect(r.indexOf("1️⃣ 🏠 Studio à Logpom")).toBeGreaterThanOrEqual(0);
    expect(r).toContain("au-dessus de votre budget");
    expect(r).toContain("disponible le 05/01/2099");
    expect(r).toContain("hors du quartier demandé");
    expect(r).not.toContain("Appartement");
    expect(await w.say("1")).toContain("programmer une visite");
  });
  it("parcours guidé : quartier, budget, type, pièces", async () => {
    await w.say("Bonjour");
    expect(await w.say("1")).toContain("quartier");
    expect(await w.say("peu importe")).toContain("budget");
    expect(await w.say("200000")).toContain("studio ou un appartement");
    expect(await w.say("appartement")).toContain("pièces");
    expect(await w.say("3")).toContain("Appartement Logpom");
  });
  it("aucun bien dans le budget : rien de hors budget", async () => {
    const r = await w.say("studio à Logpom 20000 FCFA");
    expect(r).toContain("Aucun bien disponible");
    expect(r).not.toContain("80");
  });
  it("oui après une fiche : transfert à un agent, aucun rendez-vous annoncé", async () => {
    await w.say("IMMO-001");
    expect(await w.say("oui")).toContain("aucun rendez-vous n'est encore confirmé");
    expect(status()).toBe("human_handover");
    expect(w.store.notifications.at(-1)!.body).toContain("IMMO-001");
    expect(w.store.appointments).toHaveLength(0);
  });
  it("intervention depuis une référence de service", async () => {
    const r = await w.say("Je souhaite une intervention SERV-001");
    expect(r).toContain("Sur devis");
    await w.say("oui");
    expect(status()).toBe("human_handover");
  });
  it("« pas de visite » ne transfère pas", async () => {
    await w.say("IMMO-001");
    expect(await w.say("non, pas de visite")).toContain("Voir les biens disponibles");
    expect(status()).toBe("open");
  });
  it("budget illisible : la question est reposée", async () => {
    await w.say("Bonjour"); await w.say("1"); await w.say("Logpom");
    expect(await w.say("80")).toContain("budget maximum");
  });
  it("question hors sujet : pas d'invention", async () => {
    const r = await w.say("quelle est la caution exacte ?");
    expect(r).toContain("un agent peut vous la confirmer");
  });
  it("lecture des références et des montants", () => {
    expect(extractReference("immo 12")).toBe("IMMO-012");
    expect(extractReference("serv-003.")).toBe("SERV-003");
    expect(parseCriteria("studio 80k à logbessou")).toEqual({ quartier: "Logbessou", type: "studio", budget: 80000 });
    expect(parseCriteria("35 m2, 2 pièces")).toEqual({ pieces: 2 });
  });
});
