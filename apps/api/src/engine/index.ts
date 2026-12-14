/** Point d'entrée du moteur pour l'API et la Queue. */
import type { Bindings } from "../env";
import * as actions from "./actions";
import { defaultDeps } from "./wiring";

export const sendBusinessReply = (env: Bindings, conversationId: string, text: string, opts: actions.ActionOpts = {}) => actions.sendBusinessReply(defaultDeps(env), conversationId, text, opts);
export const resumeBot = (env: Bindings, conversationId: string, opts: actions.ActionOpts = {}) => actions.resumeBot(defaultDeps(env), conversationId, opts);
export { EngineActionError } from "./actions";
export { handleQueueBatch } from "./queue";
