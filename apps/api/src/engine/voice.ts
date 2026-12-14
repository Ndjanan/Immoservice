/** Messages vocaux : transcription par Workers AI (Whisper). Seul usage d'IA du projet. */
import type { Bindings } from "../env";
import { sendText, type Ctx } from "./outbox";

export const MAX_VOICE_BYTES = 1_000_000; // environ une minute
export type Transcribe = (audio: ArrayBuffer) => Promise<string>;

export const workersTranscribe = (env: Bindings): Transcribe => async (audio) => {
  const bytes = new Uint8Array(audio);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const out = (await (env.AI as unknown as { run(m: string, i: unknown): Promise<{ text?: string }> })
    .run("@cf/openai/whisper-large-v3-turbo", { audio: btoa(bin), task: "transcribe", language: "fr", vad_filter: true })) ?? {};
  return (out.text ?? "").trim();
};

/** Texte entendu, ou null si une réponse a déjà été envoyée au client. */
export async function handleVoice(c: Ctx): Promise<string | null> {
  const retry = async () => { await sendText(c, "Je n'arrive pas à comprendre ce vocal. Écrivez votre message, ou « agent » pour parler à quelqu'un."); return null; };
  if (!c.deps.transcribe || !c.job.mediaRef) return retry();
  try {
    const media = await c.deps.messenger.downloadMedia({ botId: c.bot.bot.id, mediaRef: c.job.mediaRef });
    if (media.data.byteLength > MAX_VOICE_BYTES) { await sendText(c, "Ce vocal est trop long. Envoyez-en un d'une minute au maximum, ou écrivez."); return null; }
    const text = await c.deps.transcribe(media.data);
    if (text.length < 2) return retry();
    await c.deps.store.setTranscription(c.job.providerMessageId, text);
    await sendText(c, `J'ai compris : « ${text.length > 200 ? `${text.slice(0, 199)}…` : text} »`);
    return text;
  } catch (e) {
    c.deps.log("warn", "voice_failed", { error: String((e as Error).message) });
    return retry();
  }
}
