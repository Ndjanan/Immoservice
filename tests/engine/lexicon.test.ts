import { describe, expect, it } from "vitest";
import { matchIntent } from "../../apps/api/src/engine/lexicon";
import { normalize } from "../../apps/api/src/engine/text";

describe("intentions", () => {
  it.each([
    ["STOP", "stop"], ["reprendre", "optin"], ["je veux parler à un agent", "handover"], ["annuler mon rendez-vous", "cancel_appointment"],
    ["je veux reporter le rdv", "reschedule_appointment"], ["vous ouvrez à quelle heure ?", "hours"], ["c'est où ?", "address"],
    ["c'est combien le studio", "price_question"], ["je cherche un logement", "search"], ["merci beaucoup", "thanks"], ["menu", "menu"], ["Bonsoir", "greeting"]
  ])("%s → %s", (text, intent) => { expect(matchIntent(normalize(text))).toBe(intent); });
});
