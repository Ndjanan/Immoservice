/** Prise de rendez-vous (visite, intervention) et commandes du client, y compris pendant le transfert à un agent. */
import { sendText, type Ctx } from "../outbox";
import { formatDateTimeFr, normalize } from "../text";
import { SlotTakenError, type CatalogItem, type ImmoDraft } from "../types";
import { BUFFER_MIN, computeSlots, eligibleForIntervention, eligibleForVisit, type Booking, type Resource, type Slot } from "./booking";

const VISIT_MIN = 45, INTERVENTION_MIN = 90;
const COMMANDS = "Vous pouvez écrire « modifier », « annuler », « confirmer » ou « agent ».";
const say = (c: Ctx, t: string) => sendText(c, t).then(() => undefined);
const store = (c: Ctx) => { if (!c.deps.booking) throw new Error("booking_store_absent"); return c.deps.booking; };
const who = (c: Ctx, name?: string) => name || c.contact.displayName || c.contact.whatsappId;
const when = (iso: string) => formatDateTimeFr(iso);

function pause(c: Ctx) {
  c.conv.status = "human_handover";
  c.conv.humanHandoverAt = c.now.toISOString();
  c.state.handoverNotifiedAt = c.now.toISOString();
}

export async function availableSlots(c: Ctx, resources: Resource[], durationMinutes: number, exceptId?: string): Promise<Slot[]> {
  const s = store(c), now = c.now.toISOString(), businessId = c.bot.business.id;
  await s.releaseExpired();
  const [busy, absences, deadlines] = await Promise.all([
    s.listBusy(businessId, new Date(c.now.getTime() - 7 * 86_400_000).toISOString(), exceptId), s.listAbsences(businessId, now),
    Promise.all(resources.map(async (r) => [r.id, await s.holdDeadline(r.id, now)] as const))
  ]);
  return computeSlots({ resources, busy, absences, now: c.now, durationMinutes, notBefore: Object.fromEntries(deadlines) });
}

const slotList = (slots: Slot[]) => `${slots.map((s, i) => `${i + 1}. ${when(s.startsAt)}`).join("\n")}\nRépondez ${slots.map((_, i) => i + 1).join(", ")}.`;

async function eligible(c: Ctx, d: ImmoDraft, item: CatalogItem): Promise<Resource[]> {
  const all = await store(c).listResources(c.bot.business.id);
  return d.kind === "visit" ? eligibleForVisit(all, item.attributes?.quartier ?? "autre") : eligibleForIntervention(all, (item.attributes as { categorie?: string })?.categorie ?? "", d.details?.adresse ?? "");
}
const itemOf = async (c: Ctx, d: ImmoDraft) => (await c.data.catalog()).find((i) => i.id === d.selected);
const durationOf = async (c: Ctx, d: ImmoDraft) => d.kind === "visit" ? VISIT_MIN : (await c.data.services()).find((s) => s.catalogItemId === d.selected)?.durationMinutes ?? INTERVENTION_MIN;

/** Propose trois créneaux ; sans ressource compétente → demande à assigner ; sans créneau → rappel par un agent. */
export async function proposeSlots(c: Ctx, d: ImmoDraft, intro = "Voici les prochains créneaux disponibles :") {
  const item = await itemOf(c, d);
  if (!item) { c.state.immo = undefined; return say(c, "Cet article n'est plus proposé. Écrivez « menu »."); }
  const resources = await eligible(c, d, item);
  if (!resources.length) return createBooking(c, d, item, null);
  const slots = await availableSlots(c, resources, await durationOf(c, d), d.rescheduleId);
  if (!slots.length) {
    pause(c); c.state.immo = undefined;
    await store(c).notify({ businessId: c.bot.business.id, kind: "handover", conversationId: c.conv.id, title: `${who(c, d.name)} à rappeler`, body: `Aucun créneau libre : ${item.reference} ${item.name}.` });
    return say(c, "Je n'ai aucun créneau libre pour le moment. Un agent va vous rappeler.");
  }
  c.state.immo = { ...d, step: "slots", slots };
  await say(c, `${intro}\n${slotList(slots)}`);
}

export async function startVisit(c: Ctx, itemId: string) {
  await proposeSlots(c, { step: "slots", kind: "visit", selected: itemId });
}
export async function startIntervention(c: Ctx, itemId: string) {
  c.state.immo = { step: "building", kind: "intervention", selected: itemId, details: {} };
  await say(c, "Quel type de bâtiment ? Par exemple maison, immeuble, commerce ou bureau.");
}

async function createBooking(c: Ctx, d: ImmoDraft, item: CatalogItem, slot: Slot | null) {
  const s = store(c), businessId = c.bot.business.id, visit = d.kind === "visit";
  const service = visit ? undefined : (await c.data.services()).find((x) => x.catalogItemId === item.id);
  const details = d.details ?? {};
  const booking = await s.create({
    businessId, contactId: c.contact.id, kind: d.kind!, status: "requested", resourceId: slot?.resourceId ?? null,
    propertyId: visit ? item.id : null, serviceId: service?.id ?? null, startsAt: slot?.startsAt ?? null, endsAt: slot?.endsAt ?? null,
    address: details.adresse ?? null, notes: visit ? null : `Bâtiment : ${details.batiment}. Installation : ${details.installation}. Urgence : ${details.urgence}.`,
    details: { ...details, ...(d.name ? { nom: d.name } : {}), ...(d.phone ? { telephone: d.phone } : {}) }, bufferMinutes: BUFFER_MIN
  });
  const phone = d.phone ?? c.contact.whatsappId;
  await s.upsertLead({ businessId, contactId: c.contact.id, phone, name: d.name, need: `${visit ? "Visite" : "Intervention"} ${item.reference}`, itemId: item.id });
  await s.notify({
    businessId, kind: "appointment_requested", resourceId: booking.resourceId, appointmentId: booking.id, conversationId: c.conv.id,
    title: slot ? "Nouvelle demande de rendez-vous" : "Demande à assigner",
    body: [`${who(c, d.name)} (${phone})`, `${item.reference} ${item.name}`, slot ? when(slot.startsAt) : "Créneau à fixer", booking.notes, booking.address].filter(Boolean).join(" · ")
  });
  if (booking.resourceId) await s.assign({ businessId, conversationId: c.conv.id, resourceId: booking.resourceId });
  pause(c);
  c.state.immo = undefined;
  await say(c, slot
    ? `Demande enregistrée pour ${when(slot.startsAt)}. Elle n'est pas encore confirmée : un agent le fera pendant ses horaires de travail.\n${COMMANDS}`
    : "Votre demande est enregistrée. Un agent va vous proposer un créneau ; rien n'est encore confirmé.");
}

async function moveBooking(c: Ctx, d: ImmoDraft, slot: Slot) {
  const s = store(c), b = await s.get(d.rescheduleId!);
  if (!b || b.status === "cancelled") { c.state.immo = undefined; return say(c, "Cette demande n'existe plus. Écrivez « agent »."); }
  const status = b.status === "requested" ? "requested" : "rescheduled";
  await s.update(b.id, { status, resourceId: slot.resourceId, startsAt: slot.startsAt, endsAt: slot.endsAt });
  await s.notify({ businessId: b.businessId, kind: "appointment_moved", resourceId: slot.resourceId, appointmentId: b.id, conversationId: c.conv.id, title: "Rendez-vous déplacé par le client", body: `${who(c)} : ${when(slot.startsAt)}` });
  await s.assign({ businessId: b.businessId, conversationId: c.conv.id, resourceId: slot.resourceId });
  c.state.immo = undefined;
  await say(c, `C'est déplacé au ${when(slot.startsAt)}.${status === "requested" ? " Un agent doit encore confirmer." : ""}`);
}

export const BOOKING_STEPS = ["building", "install", "address", "urgency", "photo", "slots", "name", "phone", "confirm", "pick"];

/** Étape en cours d'une prise de rendez-vous. */
export async function handleBookingStep(c: Ctx, text: string): Promise<void> {
  const d = c.state.immo!, n = normalize(text), details = { ...(d.details ?? {}) };
  const value = text.trim().slice(0, 200);
  const next = (step: ImmoDraft["step"], question: string) => { c.state.immo = { ...d, step, details }; return say(c, question); };
  switch (d.step) {
    case "building": details.batiment = value; return next("install", "L'installation est-elle nouvelle ou existante ?");
    case "install":
      if (!/nouvel|neu[fv]|existant|ancien/.test(n)) return say(c, "Répondez « nouvelle » ou « existante ».");
      details.installation = /nouvel|neu[fv]/.test(n) ? "nouvelle" : "existante";
      return next("address", "Quelle est l'adresse exacte ? Quartier et point de repère.");
    case "address":
      if (value.length < 5) return say(c, "Donnez-moi une adresse plus précise : quartier et point de repère.");
      details.adresse = value; return next("urgency", "Quel est le niveau d'urgence ? 1. Urgent  2. Cette semaine  3. Pas pressé");
    case "urgency": {
      const u = /^1|urgent/.test(n) ? "urgent" : /^2|semaine/.test(n) ? "cette semaine" : /^3|presse/.test(n) ? "pas pressé" : null;
      if (!u) return say(c, "Répondez 1, 2 ou 3.");
      details.urgence = u; return next("photo", "Envoyez une photo si possible, ou écrivez « passer ».");
    }
    case "photo":
      if (!/^(passer|non|pas de photo|aucune)/.test(n)) return say(c, "Envoyez la photo, ou écrivez « passer ».");
      return proposeSlots(c, { ...d, details });
    case "slots": {
      const i = /^\s*([1-3])\b/.exec(text)?.[1];
      const slot = i ? d.slots?.[Number(i) - 1] : undefined;
      if (!slot) return say(c, `Choisissez un créneau.\n${slotList(d.slots ?? [])}`);
      if (d.rescheduleId) {
        try { return await moveBooking(c, d, slot); }
        catch (e) { if (e instanceof SlotTakenError) return proposeSlots(c, d, "Ce créneau vient d'être pris. En voici d'autres :"); throw e; }
      }
      c.state.immo = { ...d, step: "name", slot };
      return say(c, "Quel est votre nom complet ?");
    }
    case "name":
      if (value.length < 3 || /\d{5,}/.test(value)) return say(c, "Écrivez votre nom complet, s'il vous plaît.");
      c.state.immo = { ...d, step: "phone", name: value };
      return say(c, `Quel numéro WhatsApp utiliser ? Répondez « oui » pour ${c.contact.whatsappId}.`);
    case "phone": {
      const digits = value.replace(/[\s().-]/g, "");
      const phone = /^(oui|ok|meme|celui)/.test(n) ? c.contact.whatsappId : /^6\d{8}$/.test(digits) ? `+237${digits}` : /^\+\d{10,15}$/.test(digits) ? digits : null;
      if (!phone) return say(c, "Numéro non reconnu. Exemple : 677000000, ou « oui ».");
      c.state.immo = { ...d, step: "confirm", phone };
      return say(c, `Je récapitule : ${d.kind === "visit" ? "visite" : "intervention"} ${when(d.slot!.startsAt)}, au nom de ${d.name} (${phone}). Vous confirmez ? Répondez « oui » ou « non ».`);
    }
    case "confirm": {
      if (/^non\b/.test(n)) { c.state.immo = undefined; return say(c, "D'accord, rien n'est enregistré. Écrivez « menu »."); }
      if (!/^(oui|ok|je confirme|confirmer|d'?accord)/.test(n)) return say(c, "Répondez « oui » pour confirmer la demande, ou « non ».");
      const item = await itemOf(c, d);
      if (!item) { c.state.immo = undefined; return say(c, "Cet article n'est plus proposé. Écrivez « menu »."); }
      try { return await createBooking(c, d, item, d.slot!); }
      catch (e) { if (e instanceof SlotTakenError) return proposeSlots(c, d, "Ce créneau vient d'être pris. En voici d'autres :"); throw e; }
    }
    case "pick": {
      const i = /^\s*(\d)\b/.exec(text)?.[1];
      const id = i ? d.options?.[Number(i) - 1] : undefined;
      if (!id) return say(c, "Répondez par le numéro du rendez-vous.");
      c.state.immo = undefined;
      return act(c, d.command!, (await store(c).get(id))!);
    }
  }
}

export async function handlePhotoStep(c: Ctx): Promise<boolean> {
  const d = c.state.immo;
  if (d?.step !== "photo" || !c.job.mediaRef) return false;
  let path = "";
  try {
    const media = await c.deps.messenger.downloadMedia({ botId: c.bot.bot.id, mediaRef: c.job.mediaRef });
    path = await store(c).savePhoto(c.bot.business.id, media.data, media.mime);
  } catch (e) { c.deps.log("warn", "intervention_photo_failed", { error: String((e as Error).message) }); }
  await proposeSlots(c, { ...d, details: { ...d.details, ...(path ? { photo: path } : {}) } }, path ? "Photo reçue. Voici les prochains créneaux :" : "Je n'ai pas pu enregistrer la photo, mais voici les créneaux :");
  return true;
}

export type Command = "cancel" | "modify" | "confirm";
export function commandOf(text: string): Command | null {
  const n = normalize(text);
  if (/^(annuler|annule|annulez|je veux annuler)\b/.test(n)) return "cancel";
  if (/^(modifier|modifie|deplacer|reporter|changer (le )?(creneau|rendez)|je veux (modifier|deplacer|reporter))\b/.test(n)) return "modify";
  if (/^(confirmer|confirme|je confirme)\b/.test(n)) return "confirm";
  return null;
}

async function act(c: Ctx, command: Command, b: Booking): Promise<void> {
  const s = store(c);
  const resource = (await s.listResources(c.bot.business.id)).find((r) => r.id === b.resourceId);
  const label = b.startsAt ? when(b.startsAt) : "à fixer";
  const note = (kind: "appointment_cancelled" | "appointment_booked" | "appointment_requested", title: string) =>
    s.notify({ businessId: b.businessId, kind, resourceId: b.resourceId, appointmentId: b.id, conversationId: c.conv.id, title, body: `${who(c)} : ${label}` });
  if (command === "cancel") {
    await s.update(b.id, { status: "cancelled" });
    await note("appointment_cancelled", "Rendez-vous annulé par le client");
    return say(c, `Votre rendez-vous (${label}) est annulé.`);
  }
  if (command === "confirm") {
    // « confirmer » note la présence du client ; seul un agent valide le rendez-vous.
    if (!b.startsAt) return say(c, "Aucun créneau n'est encore fixé. Un agent va vous en proposer un.");
    await note(b.status === "requested" ? "appointment_requested" : "appointment_booked", b.status === "requested" ? "Le client confirme sa présence : à valider" : "Le client confirme sa présence");
    return say(c, b.status === "requested"
      ? `Votre présence est notée pour ${label}. Un agent doit encore valider le rendez-vous.`
      : `Merci, votre présence est notée pour ${label}${resource ? `, avec ${resource.fullName}` : ""}.`);
  }
  const itemId = b.propertyId ?? (await c.data.services()).find((x) => x.id === b.serviceId)?.catalogItemId;
  if (!itemId) return say(c, "Un agent va vous proposer un nouveau créneau.");
  await proposeSlots(c, { step: "slots", kind: b.kind, selected: itemId, rescheduleId: b.id, details: b.details });
}

/** false = aucun rendez-vous à venir pour ce client. */
export async function runCommand(c: Ctx, command: Command): Promise<boolean> {
  await store(c).releaseExpired();
  const list = await store(c).listUpcoming(c.contact.id, c.now.toISOString());
  if (!list.length) return false;
  if (list.length === 1) await act(c, command, list[0]);
  else {
    const top = list.slice(0, 5);
    c.state.immo = { step: "pick", command, options: top.map((b) => b.id) };
    await say(c, `Quel rendez-vous ?\n${top.map((b, i) => `${i + 1}. ${b.startsAt ? when(b.startsAt) : "créneau à fixer"}`).join("\n")}`);
  }
  return true;
}

/** Pendant le transfert : seules ces commandes réveillent le bot. true = traité. */
export async function handleImmoHandover(c: Ctx, text: string): Promise<boolean> {
  if (!c.deps.booking) return false;
  const command = commandOf(text);
  if (command) return (await runCommand(c, command));
  const d = c.state.immo;
  if (d && (d.step === "pick" || (d.step === "slots" && d.rescheduleId)) && /^\s*\d\b/.test(text)) { await handleBookingStep(c, text); return true; }
  if (/\bagent\b|parler a (un|quelqu)/.test(normalize(text))) {
    const next = (await store(c).listUpcoming(c.contact.id, c.now.toISOString()))[0];
    await store(c).notify({ businessId: c.bot.business.id, kind: "handover", resourceId: next?.resourceId, appointmentId: next?.id, conversationId: c.conv.id, title: `${who(c)} demande un agent`, body: text.slice(0, 200) });
    await say(c, "Votre demande est transmise à l'agent.");
    return true;
  }
  return false;
}
