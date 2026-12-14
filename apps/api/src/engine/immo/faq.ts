/** FAQ rédigée par l'agence (réponse mot pour mot, jamais générée) et choix par numéro. */
import { sendText, type Ctx } from "../outbox";
import { normalize, parseInteger, tokenize } from "../text";
import type { FaqRow } from "../types";

export function matchFaqs(text: string, faqs: FaqRow[]): { faq: FaqRow; score: number }[] {
  const n = normalize(text), tokens = new Set(tokenize(text));
  const out: { faq: FaqRow; score: number }[] = [];
  for (const faq of faqs) {
    if (!faq.isActive) continue;
    if (normalize(faq.question) === n) { out.push({ faq, score: 1 }); continue; }
    const kw = (faq.keywords ?? []).map(normalize).filter(Boolean);
    const kwHit = kw.some((k) => new RegExp(`(^|\\s)${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(s|x)?(\\s|$)`).test(n));
    const q = new Set(tokenize(faq.question));
    let inter = 0;
    for (const t of tokens) if (q.has(t)) inter++;
    const a = q.size ? inter / q.size : 0, b = tokens.size ? inter / tokens.size : 0;
    const f1 = a + b > 0 ? (2 * a * b) / (a + b) : 0;
    const score = kwHit ? Math.max(0.85, f1) : f1;
    if (score > 0) out.push({ faq, score });
  }
  return out.sort((x, y) => y.score - x.score);
}

export async function tryFaq(c: Ctx, text: string): Promise<boolean> {
  const [best, second] = matchFaqs(text, await c.data.faqs());
  if (!best || best.score < 0.6 || (second && best.score - second.score < 0.1 && best.score < 0.85)) return false;
  await sendText(c, best.faq.answer);
  return true;
}

/** « 2 », « le 2 », « numéro 2 » → index 1. */
export function pickNumber(text: string, max: number): number | null {
  const n = normalize(text);
  if (!/^(le\s+|la\s+|l')?(n\s*[°o]?\s*|numero\s*|num\s*|choix\s*|option\s*)?\d{1,2}(\s*(svp|stp|merci|s'il (vous|te) plait))?$/.test(n)) return null;
  const v = parseInteger(n);
  return v !== null && v >= 1 && v <= max ? v - 1 : null;
}
