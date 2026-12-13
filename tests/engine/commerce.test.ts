import { beforeEach, describe, expect, it } from "vitest";
import { makeWorld, type World } from "./helpers";

let w: World;
beforeEach(() => { w = makeWorld(); w.store.ctx.business.commerce = false; });

describe("vente désactivée (Immoservice)", () => {
  it("le menu n'offre pas « Commander » et propose un agent", async () => {
    const r = await w.say("Bonjour");
    expect(r).not.toContain("Commander");
    expect(r).toContain("Parler à un agent");
  });
  it("« je veux commander » ne crée aucune commande", async () => {
    const r = await w.say("je veux commander la robe wax");
    expect(r).not.toMatch(/Quel article|panier/i);
    expect(w.store.orders).toHaveLength(0);
  });
  it("le paiement n'expose ni numéro ni consigne", async () => {
    const r = await w.say("Comment payer ?");
    expect(r).not.toContain("670000009");
    expect(r).not.toContain("MoMo");
  });
  it("le catalogue ne contient aucun lien de commande", async () => {
    expect(await w.say("vous avez des pagnes ?")).not.toMatch(/command/i);
  });
});
