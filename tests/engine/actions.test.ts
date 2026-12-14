import { beforeEach, describe, expect, it } from "vitest";
import { resumeBot, sendBusinessReply } from "../../apps/api/src/engine/actions";
import { makeWorld, type World } from "./helpers";

let w: World;
beforeEach(() => { w = makeWorld(); });
const conv = () => w.store.conversations[0];

describe("réponse d'un agent et reprise du bot", () => {
  it("l'agent répond : le bot se met en pause, puis reprend", async () => {
    await w.say("Bonjour");
    await sendBusinessReply(w.deps, conv().id, "Je vous appelle.", { businessId: "m1" });
    expect(conv().status).toBe("human_handover");
    expect(w.store.messages.some((m) => m.sender === "business")).toBe(true);
    expect(await w.say("Merci")).toBe("");
    await resumeBot(w.deps, conv().id, { businessId: "m1" });
    expect(await w.say("menu")).toContain("Voir les biens disponibles");
  });
  it("refuse une autre entreprise, la fenêtre fermée et un client STOP", async () => {
    await w.say("Bonjour");
    await expect(sendBusinessReply(w.deps, conv().id, "x", { businessId: "autre" })).rejects.toMatchObject({ code: "not_found" });
    w.store.conversations[0].lastInboundAt = "2026-11-10T08:00:00Z";
    await expect(sendBusinessReply(w.deps, conv().id, "x")).rejects.toMatchObject({ code: "window_closed" });
    await w.say("STOP");
    await expect(sendBusinessReply(w.deps, conv().id, "x")).rejects.toMatchObject({ code: "opted_out" });
    expect(await w.say("Bonjour")).toBe("");
  });
});

describe("vocal et accès", () => {
  it("un vocal est transcrit puis traité", async () => {
    w.messenger.media.set("v", { data: new ArrayBuffer(10), mime: "audio/ogg" });
    w.deps.transcribe = async () => "je cherche un studio";
    const r = await w.say("", { type: "audio", mediaRef: "v", text: undefined });
    expect(r).toContain("J'ai compris");
    expect(r).toContain("quartier");
  });
  it("assistant désactivé : silence", async () => {
    w.access.value = { allowed: false } as never;
    expect(await w.say("Bonjour")).toBe("");
  });
});
