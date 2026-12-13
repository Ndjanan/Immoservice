/**
 * Assistant Immoservice (CATALOG_MODE = "immobilier") : 100 % règles, aucune réponse rédigée par l'IA,
 * donc aucun prix, surface, disponibilité ni délai inventé. La prise de rendez-vous est dans ../immo/flows.ts.
 */
import { publicUrl } from "../../routes/business/immo";
import { matchIntent } from "../lexicon";
import { sendItem, sendText, type Ctx } from "../outbox";
import { clip, formatOpeningHours, formatXaf, looksLikeQuestion, normalize } from "../text";
import type { CatalogItem, ImmoDraft } from "../types";
import { pickNumber, tryFaq } from "./info";
import { BOOKING_STEPS, commandOf, handleBookingStep, runCommand, startIntervention, startVisit } from "../immo/flows";

const NUM = ["1️⃣", "2️⃣", "3️⃣"];
const AGENT_HINT = "Écrivez « agent » pour parler à un agent, ou « menu ».";

export const extractReference = (text: string): string | null => {
  const m = /\b(IMMO|SERV)\s*[-–]?\s*(\d{1,6})\b/i.exec(text);
  return m ? `${m[1].toUpperCase()}-${m[2].padStart(3, "0")}` : null;
};

export interface Criteria { quartier?: string; type?: "studio" | "appartement"; budget?: number; pieces?: number; listing?: "vente" }

/** Lecture déterministe des critères dans une phrase. Un montant sous 1 000 n'est jamais deviné. */
export function parseCriteria(text: string): Criteria {
  const n = normalize(text);
  const out: Criteria = {};
  if (/logbessou/.test(n)) out.quartier = "Logbessou";
  else if (/logpom/.test(n)) out.quartier = "Logpom";
  if (/\bstudios?\b/.test(n)) out.type = "studio";
  else if (/\b(appartements?|appart|apparts)\b/.test(n)) out.type = "appartement";
  if (/\b(acheter|achat|a vendre|vente)\b/.test(n)) out.listing = "vente";
  const pieces = /\b(\d)\s*pieces?\b/.exec(n);
  if (pieces) out.pieces = Number(pieces[1]);
  const raw = text.toLowerCase();
  const k = /(\d{2,4})\s*(k\b|mille\b)/.exec(raw);
  const full = /(\d{1,3}(?:[ .\u00a0\u202f]\d{3})+|\d{4,9})(?!\d)/.exec(raw);
  const budget = k ? Number(k[1]) * 1000 : full ? Number(full[1].replace(/\D/g, "")) : 0;
  if (budget >= 1000 && budget <= 2_000_000_000) out.budget = budget;
  return out;
}

const isProperty = (i: CatalogItem) => i.listingType === "location" || i.listingType === "vente";
const today = (c: Ctx) => new Date(c.now.getTime() + 3_600_000).toISOString().slice(0, 10); // Douala = UTC+1
const laterDate = (c: Ctx, i: CatalogItem) => (i.attributes?.disponible_le && i.attributes.disponible_le > today(c) ? i.attributes.disponible_le : null);
const frDate = (d: string) => d.split("-").reverse().join("/");

function availability(c: Ctx, i: CatalogItem): string {
  if (!i.isAvailable) return "Indisponible pour le moment.";
  const d = laterDate(c, i);
  return d ? `Disponible à partir du ${frDate(d)}.` : "Disponible immédiatement.";
}

const priceText = (i: CatalogItem) => (i.priceXaf > 0 ? `${formatXaf(i.priceXaf)}${i.listingType === "location" ? "/mois" : ""}` : "Prix à confirmer par un agent");

export function propertyCaption(c: Ctx, i: CatalogItem, index?: number): string {
  const a = i.attributes ?? {};
  const url = publicUrl(c.bot.business.siteUrl, i.listingType, i.slug);
  const where = [a.quartier === "autre" ? null : a.quartier, c.bot.business.city].filter(Boolean).join(", ");
  return [
    `${index === undefined ? "" : `${NUM[index]} `}🏠 ${i.name}`,
    `💰 ${priceText(i)}`,
    a.surface_m2 ? `📐 ${a.surface_m2} m²` : null,
    a.pieces ? `🛏️ ${a.pieces} pièce${a.pieces > 1 ? "s" : ""}` : null,
    where ? `📍 ${where}` : null,
    "",
    `Description : ${i.description ? `${clip(i.description, 280).replace(/\.?$/, ".")} ` : ""}${availability(c, i)}`,
    url ? `\n🔗 Voir la fiche complète : ${url}` : null,
    `Réf. ${i.reference ?? ""}`
  ].filter((l) => l !== null).join("\n");
}

async function presentProperty(c: Ctx, i: CatalogItem) {
  c.state.misses = 0;
  await sendItem(c, i, propertyCaption(c, i));
  c.state.immo = { step: "visit", selected: i.id };
  await sendText(c, "Souhaitez-vous programmer une visite ? Répondez « oui », ou « agent » pour parler à quelqu'un.");
}

async function presentService(c: Ctx, i: CatalogItem) {
  const a = i.attributes ?? {};
  const lines = [`🔧 ${i.name}`, i.description, a.zone ? `📍 Zone : ${a.zone}` : null, a.delai ? `⏱️ Délai : ${a.delai}` : null,
    i.priceXaf > 0 ? `💰 ${formatXaf(i.priceXaf)}` : "💰 Sur devis", `Réf. ${i.reference ?? ""}`];
  await sendItem(c, i, lines.filter(Boolean).join("\n"));
  c.state.immo = { step: "intervention", selected: i.id };
  await sendText(c, "Souhaitez-vous demander une intervention ? Répondez « oui », ou « agent » pour parler à quelqu'un.");
}

async function handover(c: Ctx, reason: string, reply: string) {
  const now = c.now.toISOString();
  c.conv.status = "human_handover";
  c.conv.humanHandoverAt = now;
  c.state.immo = undefined; c.state.flow = "idle";
  const recent = (await c.deps.store.recentMessages(c.conv.id, 6)).filter((m) => m.direction === "inbound").slice(-3);
  const who = c.contact.displayName ? `${c.contact.displayName} (${c.contact.whatsappId})` : c.contact.whatsappId;
  await c.deps.store.insertNotification({
    businessId: c.bot.business.id, kind: "handover", conversationId: c.conv.id, title: `${who} attend un agent`,
    body: `${reason}\n${recent.map((m) => `• ${clip(m.transcription ?? m.body ?? "", 140)}`).join("\n")}`.trim()
  });
  c.state.handoverNotifiedAt = now;
  const hours = formatOpeningHours(await c.data.hours());
  await sendText(c, hours ? `${reply} Nos horaires : ${hours}.` : reply);
}
const toAgent = (c: Ctx, reason: string) => handover(c, reason, "Je transmets votre demande à un agent, qui vous répondra ici.");

export async function immoMenu(c: Ctx) {
  const hello = c.bot.bot.welcomeMessage?.trim() || `Bonjour et bienvenue chez ${c.bot.business.businessName}.`;
  c.state.immo = { step: "menu" };
  await sendText(c, `${hello}\n1. Voir les biens disponibles\n2. Demander une visite\n3. Demander une intervention technique\n4. Parler à un agent`);
}

// ---------- Recommandation ----------
const QUESTIONS = {
  quartier: "Quel quartier souhaitez-vous ? Logpom, Logbessou, ou « peu importe ».",
  budget: "Quel est votre budget maximum en FCFA ? Par exemple 80000, ou « peu importe ».",
  type: "Cherchez-vous un studio ou un appartement ? Vous pouvez répondre « peu importe ».",
  pieces: "Combien de pièces voulez-vous ? Répondez par un chiffre, ou « peu importe »."
} as const;
type Slot = keyof typeof QUESTIONS;

/** `undefined` = pas encore demandé ; `null` = peu importe. */
async function ask(c: Ctx, draft: ImmoDraft) {
  c.state.misses = 0;
  const slot = (["quartier", "budget", "type", "pieces"] as const).find((k) => draft[k] === undefined);
  // Quartier, budget et type donnés d'emblée : on ne redemande pas le nombre de pièces.
  if (!slot || (slot === "pieces" && draft.direct)) return recommend(c, draft);
  c.state.immo = { ...draft, step: slot };
  await sendText(c, QUESTIONS[slot]);
}

async function recommend(c: Ctx, d: ImmoDraft) {
  const listing = d.listing ?? "location";
  const pool = (await c.data.catalog()).filter((i) => isProperty(i) && i.listingType === listing && i.isAvailable && (!d.type || i.attributes?.type === d.type));
  // Au-delà de 20 % du budget, on ne propose pas ; entre les deux, on le signale.
  const affordable = pool.filter((i) => !d.budget || (i.priceXaf > 0 && i.priceXaf <= d.budget * 1.2));
  const score = (i: CatalogItem) => [
    d.quartier && i.attributes?.quartier !== d.quartier ? 1 : 0,
    d.budget && i.priceXaf > d.budget ? 1 : 0,
    laterDate(c, i) ? 1 : 0,
    d.pieces ? Math.abs((i.attributes?.pieces ?? 0) - d.pieces) : 0,
    -(i.attributes?.surface_m2 ?? 0)
  ];
  const top = affordable.sort((a, b) => { const x = score(a), y = score(b); const k = x.findIndex((v, j) => v !== y[j]); return k < 0 ? 0 : x[k] - y[k]; }).slice(0, 3);
  if (!top.length) {
    c.state.immo = { step: "menu" };
    await sendText(c, `Aucun bien disponible ne correspond à ces critères pour le moment. ${AGENT_HINT}`);
    return;
  }
  for (let k = 0; k < top.length; k++) await sendItem(c, top[k], propertyCaption(c, top[k], k));
  const why = (i: CatalogItem) => [
    d.quartier ? (i.attributes?.quartier === d.quartier ? "dans votre quartier" : `à ${i.attributes?.quartier}, hors du quartier demandé`) : null,
    d.budget ? (i.priceXaf > d.budget ? "au-dessus de votre budget" : "dans votre budget") : null,
    laterDate(c, i) ? `disponible le ${frDate(laterDate(c, i)!)}` : "disponible maintenant",
    d.pieces && i.attributes?.pieces !== d.pieces ? `${i.attributes?.pieces} pièce(s)` : null
  ].filter(Boolean).join(", ");
  const choices = top.map((_, k) => String(k + 1)).join(", ").replace(/, (\d)$/, " ou $1");
  await sendText(c, `Voici ${top.length === 1 ? "l'option la plus proche" : `les ${top.length} options les plus proches`} de votre demande :\n${top.map((i, k) => `${NUM[k]} ${i.name} — ${priceText(i)} — ${why(i)}`).join("\n")}\n\nLequel souhaitez-vous visiter ?\nRépondez ${choices}.`);
  c.state.immo = { step: "choose", options: top.map((i) => i.id) };
}

async function serviceList(c: Ctx) {
  const services = (await c.data.catalog()).filter((i) => i.listingType === "service" && i.isAvailable).slice(0, 3);
  if (!services.length) return toAgent(c, "Demande d'intervention (aucun service publié).");
  c.state.immo = { step: "service", options: services.map((i) => i.id) };
  await sendText(c, `Quel type d'intervention ?\n${services.map((i, k) => `${k + 1}. ${i.name}`).join("\n")}\nRépondez par un numéro.`);
}

const YES = /^(oui|ok|okay|d'?accord|yes|volontiers|bien sur)\b/;
const NO = /^(non|no|pas maintenant|plus tard)\b|\bpas (de |d')?(visite|intervention)\b/;
const ANY = /\b(peu importe|n'?importe|je ne sais pas|sais pas|pas de preference|aucune preference)\b/;

export async function handleImmo(c: Ctx, text: string): Promise<void> {
  const n = normalize(text);
  const draft = c.state.immo;
  const catalog = await c.data.catalog(); // uniquement les articles publiés
  const booking = !!c.deps.booking;

  // Prise de rendez-vous en cours : « menu », « agent » et « annuler » permettent d'en sortir.
  if (draft && booking && BOOKING_STEPS.includes(draft.step) && !extractReference(text)) {
    if (matchIntent(n) === "handover") return toAgent(c, "Le client a demandé un agent pendant une prise de rendez-vous.");
    if (/^(menu|accueil|recommencer|retour)$/.test(n)) return immoMenu(c);
    if (commandOf(text) === "cancel" && draft.step !== "pick") return immoMenu(c);
    return handleBookingStep(c, text);
  }
  const command = booking ? commandOf(text) : null;
  if (command && draft?.step !== "visit" && draft?.step !== "intervention" && (await runCommand(c, command))) return;

  const ref = extractReference(text);
  if (ref) {
    const item = catalog.find((i) => i.reference === ref);
    if (!item) return handover(c, `Référence ${ref} introuvable ou non publiée.`, `Je ne trouve pas la référence ${ref} pour le moment. Un agent va vérifier et vous répondre ici.`);
    return item.listingType === "service" ? presentService(c, item) : presentProperty(c, item);
  }

  const intent = matchIntent(n);
  if (intent === "handover") return toAgent(c, "Le client a demandé un agent.");
  if (intent === "cancel_appointment" || intent === "reschedule_appointment") {
    if (booking && (await runCommand(c, intent === "cancel_appointment" ? "cancel" : "modify"))) return;
    return toAgent(c, "Le client veut annuler ou déplacer un rendez-vous.");
  }
  if (/^(menu|accueil|recommencer|retour)$/.test(n) || intent === "menu") return immoMenu(c);

  const found = parseCriteria(text);
  const hasCriteria = found.type !== undefined || found.quartier !== undefined || found.budget !== undefined;

  if (draft) {
    const options = draft.options ?? [];
    const idx = options.length ? pickNumber(text, options.length) : null;
    switch (draft.step) {
      case "menu": {
        const choice = pickNumber(text, 4);
        if (choice === 0 || choice === 1) return ask(c, { step: "quartier" });
        if (choice === 2) return serviceList(c);
        if (choice === 3) return toAgent(c, "Demande via le menu.");
        break;
      }
      case "choose": case "service": {
        const item = idx === null ? undefined : catalog.find((i) => i.id === options[idx]);
        if (item) return draft.step === "service" ? presentService(c, item) : presentProperty(c, item);
        break;
      }
      case "visit": case "intervention": {
        const item = catalog.find((i) => i.id === draft.selected);
        const visit = draft.step === "visit";
        if (NO.test(n)) return immoMenu(c);
        if (YES.test(n) || (visit ? /\b(programmer|planifier|reserver|demander)\b.*\bvisite\b|^visite\b/ : /^intervention\b/).test(n)) {
          if (!item) return toAgent(c, "Demande sur un article qui n'est plus publié.");
          if (booking) return visit ? startVisit(c, item.id) : startIntervention(c, item.id);
          return handover(c, `${visit ? "Demande de visite" : "Demande d'intervention"} : ${item.reference} ${item.name}.`,
            `C'est noté. Un agent va vous proposer un créneau ici ; aucun rendez-vous n'est encore confirmé.`);
        }
        break;
      }
      case "quartier": case "budget": case "type": case "pieces": {
        const next: ImmoDraft = { ...draft, ...found };
        const slot: Slot = draft.step;
        if (ANY.test(n)) next[slot] = null as never;
        else if (slot === "pieces" && /^[1-9]( pieces?)?$/.test(n)) next.pieces = Number(n[0]);
        else if (slot === "quartier" && /\bautre\b/.test(n)) next.quartier = "autre";
        if (next[slot] !== undefined) return ask(c, next);
        // Réponse illisible (« 80 » pour un budget) : on repose la question ; une vraie question passe à la suite.
        if (!looksLikeQuestion(text) && !hasCriteria && c.state.misses < 2) {
          c.state.misses += 1;
          return void (await sendText(c, `Je n'ai pas compris. ${QUESTIONS[slot]}`));
        }
        break;
      }
    }
  }

  if (hasCriteria) {
    const d: ImmoDraft = { step: "quartier", ...found };
    d.direct = d.quartier !== undefined && d.budget !== undefined && d.type !== undefined;
    return ask(c, d);
  }
  if (intent === "greeting") return immoMenu(c);
  if (intent === "thanks") return void (await sendText(c, "Avec plaisir. Écrivez « menu » si vous avez une autre demande."));
  if (await tryFaq(c, text)) return;
  if (intent === "hours") {
    const h = formatOpeningHours(await c.data.hours());
    return void (await sendText(c, h ? `🕘 Nos horaires : ${h}.` : `Un agent va vous confirmer les horaires. ${AGENT_HINT}`));
  }
  if (intent === "address") {
    const where = [c.bot.business.address, c.bot.business.city].filter(Boolean).join(", ");
    return void (await sendText(c, where ? `📍 ${where}.` : `Un agent va vous confirmer l'adresse. ${AGENT_HINT}`));
  }
  if (intent === "payment_info") return void (await sendText(c, `Aucun paiement ne se fait par ce chat. ${AGENT_HINT}`));
  if (/\bvisite/.test(n)) return ask(c, { step: "quartier" });
  if (/\b(intervention|panne|electricien|electricite|solaire|photovolta|maintenance|depannage)/.test(n)) return serviceList(c);
  if (/\b(bien|biens|logement|maison|louer|location|loyer)\b/.test(n) || intent === "price_question" || intent === "recommend") return ask(c, { step: "quartier" });

  c.state.misses += 1;
  if (c.state.misses >= 3) { c.state.misses = 0; return toAgent(c, "Message non compris à plusieurs reprises."); }
  await sendText(c, `Je n'ai pas cette information : un agent peut vous la confirmer. ${AGENT_HINT}`);
}
