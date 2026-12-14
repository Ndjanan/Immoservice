import { CircleHelp, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useToast } from "../components/toast";
import { Button, ConfirmDialog, EmptyState, ErrorBox, Field, PageHeader, Spinner, Toggle } from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { useAsync } from "../lib/useAsync";
import type { Faq } from "../lib/types";

interface Draft { id?: string; question: string; answer: string; keywords: string }
const empty: Draft = { question: "", answer: "", keywords: "" };
const kw = (s: string) => [...new Set(s.split(/[,;]/).map((x) => x.trim()).filter(Boolean))].slice(0, 10);

export default function FaqPage() {
  const toast = useToast();
  const faqs = useAsync(async () => (await api.getPage<Faq[]>("/faqs?limit=200")).data, []);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<{ question?: string; answer?: string }>({});
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<Faq | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const err: typeof errors = {};
    if (draft.question.trim().length < 3) err.question = "Écrivez la question d'un client (au moins 3 lettres).";
    if (!draft.answer.trim()) err.answer = "Écrivez la réponse que doit donner votre assistant.";
    setErrors(err);
    if (Object.keys(err).length) return;
    const body = { question: draft.question.trim(), answer: draft.answer.trim(), keywords: kw(draft.keywords) };
    setSaving(true);
    try {
      if (draft.id) await api.patch(`/faqs/${draft.id}`, body); else await api.post("/faqs", body);
      toast("Question enregistrée."); setDraft(null); faqs.reload();
    } catch (e2) { toast(errorMessage(e2), "error"); } finally { setSaving(false); }
  }

  async function toggle(f: Faq, v: boolean) {
    try { await api.patch(`/faqs/${f.id}`, { is_active: v }); faqs.reload(); } catch (e) { toast(errorMessage(e), "error"); }
  }
  async function remove() {
    if (!toDelete) return;
    setSaving(true);
    try { await api.del(`/faqs/${toDelete.id}`); toast("Question supprimée."); setToDelete(null); faqs.reload(); } catch (e) { toast(errorMessage(e), "error"); } finally { setSaving(false); }
  }
  return (
    <>
      <PageHeader title="Questions fréquentes" subtitle="Votre assistant répond d'abord avec ces réponses : elles sont fiables à 100 %."
        action={!draft && <button className="btn-primary btn-sm shrink-0" onClick={() => { setDraft(empty); setErrors({}); }}><Plus size={18} /> Ajouter</button>} />

      {draft && (
        <form onSubmit={save} noValidate className="card mb-4 space-y-4">
          <h2 className="text-lg font-bold">{draft.id ? "Modifier la question" : "Nouvelle question"}</h2>
          <Field label="Question d'un client" error={errors.question}>{(id, d) => <input id={id} aria-describedby={d} className="input" maxLength={300} value={draft.question} onChange={(e) => setDraft({ ...draft, question: e.target.value })} placeholder="Ex. Faut-il verser une caution ?" />}</Field>
          <Field label="Votre réponse" error={errors.answer}>{(id, d) => <textarea id={id} aria-describedby={d} className="input min-h-[110px] py-2" maxLength={1500} value={draft.answer} onChange={(e) => setDraft({ ...draft, answer: e.target.value })} placeholder="Ex. Oui, deux mois de loyer." />}</Field>
          <Field label="Autres façons de poser la question (facultatif)" hint="Mots séparés par des virgules : caution, avance…">{(id, d) => <input id={id} aria-describedby={d} className="input" value={draft.keywords} onChange={(e) => setDraft({ ...draft, keywords: e.target.value })} />}</Field>
          <div className="grid gap-2"><Button type="submit" loading={saving}>Enregistrer</Button><button type="button" className="btn-secondary" onClick={() => setDraft(null)} disabled={saving}>Annuler</button></div>
        </form>
      )}

      {faqs.loading && <Spinner />}
      {faqs.error && <ErrorBox message={faqs.error} onRetry={faqs.reload} />}
      {faqs.data && faqs.data.length === 0 && !draft && <EmptyState icon={<CircleHelp />} title="Aucune question pour l'instant">Caution, documents demandés, zones d’intervention : ce sont les questions les plus posées.</EmptyState>}
      <div className="grid gap-3">{faqs.data?.map((f) => (
        <div key={f.id} className={`card ${f.is_active ? "" : "opacity-70"}`}>
          <b className="block">{f.question}</b><p className="mt-1 whitespace-pre-line text-slate-700">{f.answer}</p>
          <div className="mt-3 flex items-center gap-2">
            <Toggle checked={f.is_active} onChange={(v) => toggle(f, v)} label={`Activer la question ${f.question}`} /><span className="text-sm">{f.is_active ? "Active" : "Désactivée"}</span>
            <button className="btn-secondary btn-sm ml-auto" onClick={() => { setDraft({ id: f.id, question: f.question, answer: f.answer, keywords: f.keywords.join(", ") }); setErrors({}); window.scrollTo({ top: 0 }); }} aria-label={`Modifier ${f.question}`}><Pencil size={16} /> Modifier</button>
            <button className="btn-danger btn-sm" onClick={() => setToDelete(f)} aria-label={`Supprimer ${f.question}`}><Trash2 size={16} /></button>
          </div>
        </div>))}</div>
      <ConfirmDialog open={!!toDelete} title="Supprimer cette question ?" confirmLabel="Oui, supprimer" danger loading={saving} onConfirm={remove} onCancel={() => setToDelete(null)}>« {toDelete?.question} »</ConfirmDialog>
    </>
  );
}
