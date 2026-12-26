import { useTraduction } from "../i18n/traduction";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { config } from "../config/api";

const VIDE = { prenom: "", nomFamille: "", age: "", familySize: "", location: "", situation: "", needs: "", urgency: "medium", religion: "Islam", occupation: "", healthCondition: "", phone: "", address: "", numeroH: "", contactPartage: "oui" };
type Form = typeof VIDE;
interface Personne extends Omit<Form, "needs" | "age" | "familySize" | "contactPartage"> { id: string; age: number; familySize: number; needs: string[]; isActive: boolean; contactPartage: boolean; totalRecu: number }
const URGENCES: Record<string, string> = { low: "Faible", medium: "Moyenne", high: "Élevée", critical: "Critique" };
const champ = "w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500";

export default function AdminZakat() {
  const { tr } = useTraduction()
  const navigate = useNavigate();
  const [liste, setListe] = useState<Personne[] | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [id, setId] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);

  const appeler = useCallback(async (chemin: string, method = "GET", corps?: unknown) => {
    const r = await fetch(`${config.API_BASE_URL}/zakat/admin/${chemin}`, {
      method, headers: { Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" }, body: corps ? JSON.stringify(corps) : undefined,
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.success) throw new Error(d.message || "Erreur de connexion. Réessayez.");
    return d;
  }, []);
  const charger = useCallback(() => appeler("pauvres").then((d) => setListe(d.personnes)).catch((e) => setMessage({ ok: false, texte: e.message })), [appeler]);
  useEffect(() => { void charger(); }, [charger]);

  const agir = async (chemin: string, method: string, corps?: unknown) => {
    if (envoi) return;
    setEnvoi(true); setMessage(null);
    try {
      const d = await appeler(chemin, method, corps);
      setMessage({ ok: true, texte: d.message }); setForm(null); setId("");
      await charger();
    } catch (e) { setMessage({ ok: false, texte: (e as Error).message }); }
    setEnvoi(false);
  };
  const envoyer = (e: FormEvent) => { e.preventDefault(); void agir(id ? `pauvre/${id}` : "ajouter-pauvre", id ? "PUT" : "POST", form && { ...form, contactPartage: form.contactPartage === "oui" }); };
  const modifier = (p: Personne) => {
    const f = { ...VIDE };
    for (const k of Object.keys(VIDE) as (keyof Form)[]) f[k] = k === "needs" ? p.needs.join(", ") : k === "contactPartage" ? (p.contactPartage ? "oui" : "") : String(p[k] ?? "");
    setForm(f); setId(p.id); setMessage(null); window.scrollTo({ top: 0 });
  };
  const texte = (cle: keyof Form) => ({ value: form?.[cle] ?? "", onChange: (e: { target: { value: string } }) => setForm((f) => f && { ...f, [cle]: e.target.value }), className: champ });
  const etiquette = "text-sm font-medium text-gray-700";

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b shadow-sm sticky top-0 z-10">
        <div className="max-w-3xl mx-auto px-4 min-h-14 py-1.5 flex items-center gap-3">
          <button onClick={() => navigate(-1)} aria-label={tr("Retour")} className="w-10 h-10 rounded-lg text-gray-600 hover:bg-gray-100">←</button>
          <h1 className="font-bold text-gray-800">{tr("🤲 Zakat — personnes en difficulté")}</h1>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 py-6 space-y-4">
        {message && <p role="status" className={`rounded-lg p-3 text-sm font-medium ${message.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>{message.texte}</p>}
        {!form ? (
          <button onClick={() => { setForm(VIDE); setId(""); setMessage(null); }} className="w-full bg-green-600 hover:bg-green-700 text-white font-semibold py-3 rounded-xl">{tr("+ Ajouter une personne")}</button>
        ) : (
          <form onSubmit={envoyer} className="bg-white rounded-xl border border-gray-200 p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <h2 className="font-bold text-gray-900 sm:col-span-2">{id ? tr("Modifier la fiche") : tr("Nouvelle personne")}</h2>
            <label className={etiquette}>{tr("Prénom *")}<input {...texte("prenom")} required maxLength={100} /></label>
            <label className={etiquette}>{tr("Nom *")}<input {...texte("nomFamille")} required maxLength={100} /></label>
            <label className={etiquette}>{tr("Âge")}<input {...texte("age")} type="number" min={0} max={130} /></label>
            <label className={etiquette}>{tr("Personnes dans la famille")}<input {...texte("familySize")} type="number" min={1} max={100} /></label>
            <label className={etiquette}>{tr("Ville *")}<input {...texte("location")} required maxLength={200} /></label>
            <label className={etiquette}>{tr("Urgence")}<select {...texte("urgency")}>{Object.entries(URGENCES).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
            <label className={`${etiquette} sm:col-span-2`}>{tr("Situation *")}<textarea {...texte("situation")} required rows={3} maxLength={1000} /></label>
            <label className={`${etiquette} sm:col-span-2`}>{tr("Besoins (séparés par des virgules)")}<input {...texte("needs")} placeholder={tr("Ex : riz, médicaments, loyer")} /></label>
            <label className={etiquette}>{tr("Métier")}<input {...texte("occupation")} maxLength={200} /></label>
            <label className={etiquette}>{tr("Santé")}<input {...texte("healthCondition")} maxLength={300} /></label>
            <label className={etiquette}>{tr("Religion")}<select {...texte("religion")}><option value="Islam">{tr("Islam")}</option><option value="Christianisme">{tr("Christianisme")}</option><option value="Autre">{tr("Autre")}</option></select></label>
            <p className="text-xs text-gray-600 sm:col-span-2 bg-amber-50 border border-amber-200 rounded-lg p-3">{tr("Tout ce qui est au-dessus est visible par les donateurs : ajoutez seulement une personne d'accord. Tout le monde apparaît dans Solidarité ; seules les personnes musulmanes apparaissent aussi dans Zakat. Le donateur choisit lui-même une personne et lui donne directement : il a besoin de son téléphone.")}</p>
            <label className={etiquette}>{tr("Téléphone (appel, Orange Money, MTN MoMo)")}<input {...texte("phone")} type="tel" maxLength={50} required={form.contactPartage === "oui"} /></label>
            <label className={etiquette}>{tr("Adresse exacte")}<input {...texte("address")} maxLength={300} /></label>
            <label className="text-sm text-gray-800 flex items-start gap-2 sm:col-span-2">
              <input type="checkbox" checked={form.contactPartage === "oui"} onChange={(e) => setForm({ ...form, contactPartage: e.target.checked ? "oui" : "" })} className="mt-1 h-4 w-4" />
              {tr("La personne est d'accord : le donateur qui la choisit reçoit son téléphone et son adresse. Sans cet accord, on ne peut pas lui donner.")}
            </label>
            <label className={`${etiquette} sm:col-span-2`}>{tr("NuméroH (si la personne a un compte)")}<input {...texte("numeroH")} maxLength={50} /></label>
            <div className="flex flex-wrap gap-3 sm:col-span-2">
              <button type="button" onClick={() => { setForm(null); setId(""); }} className="bg-gray-200 hover:bg-gray-300 text-gray-800 px-4 py-2 rounded-lg">{tr("Annuler")}</button>
              <button disabled={envoi} className="bg-green-600 hover:bg-green-700 text-white font-semibold px-4 py-2 rounded-lg disabled:opacity-50">{envoi ? "…" : tr("Enregistrer")}</button>
            </div>
          </form>
        )}
        {!liste ? !message && <p className="text-center text-gray-500 py-10">{tr("Chargement…")}</p>
          : liste.length === 0 ? <p className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">{tr("Personne dans la liste pour le moment.")}</p>
          : liste.map((p) => (
            <article key={p.id} className={`bg-white rounded-xl border border-gray-200 p-4 space-y-1 ${p.isActive ? "" : "opacity-60"}`}>
              <h2 className="font-bold text-gray-900 break-words">{p.prenom} {p.nomFamille}{!p.isActive && <span className="text-xs font-medium text-red-700">{" "}{tr("— retirée de la liste")}</span>}</h2>
              <p className="text-sm text-gray-600">{p.location}{" "}{tr("· Urgence :")}{" "}{URGENCES[p.urgency] || p.urgency} · {p.religion}</p>
              <p className="text-sm text-gray-700 whitespace-pre-wrap break-words">{p.situation}</p>
              <p className="text-sm font-semibold text-green-700">{tr("Dons notés par les donateurs :")}{" "}{p.totalRecu.toLocaleString("fr-FR")} GNF</p>
              {!p.contactPartage && p.isActive && <p className="text-sm text-amber-800">{tr("⚠️ Contact non partagé : les donateurs ne peuvent pas la joindre. Appuyez sur « Modifier ».")}</p>}
              <div className="flex flex-wrap gap-2 pt-1">
                <button onClick={() => modifier(p)} className="bg-gray-100 hover:bg-gray-200 text-gray-800 px-4 py-2 rounded-lg">{p.isActive ? tr("Modifier") : tr("Remettre dans la liste")}</button>
                {p.isActive && <button disabled={envoi} onClick={() => { if (confirm(`Retirer ${p.prenom} ${p.nomFamille} de la liste ?`)) void agir(`pauvre/${p.id}`, "DELETE"); }} className="bg-red-50 hover:bg-red-100 text-red-700 px-4 py-2 rounded-lg disabled:opacity-50">{tr("Retirer")}</button>}
              </div>
            </article>
          ))}
      </main>
    </div>
  );
}
