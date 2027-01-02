import { trHors, localeDate } from "../i18n/traduction";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { config } from "../config/api";
import { useTraduction } from "../i18n/traduction";
import PaymentModal from "./PaymentModal";

type Periode = "mois" | "troisMois" | "an";
const PERIODES: { cle: Periode; purpose: string; label: string }[] = [
  { cle: "mois", purpose: "professeur_mois", label: "1 mois" },
  { cle: "troisMois", purpose: "professeur_3mois", label: "3 mois" },
  { cle: "an", purpose: "professeur_an", label: "1 an (2 mois offerts)" },
];
interface Fiche {
  specialty: string;
  city?: string | null;
  bio?: string | null;
  qualifications?: string[] | null;
  experience?: number | null;
  hourlyRate?: string | number | null;
  isAvailable: boolean;
  statut: "pending" | "approved" | "rejected";
  decisionReason?: string | null;
  id: string;
  abonnement: { aJour: boolean; finLe: string; prix: Record<Periode, number> };
}
interface Demande { id: string; studentName: string; message: string; status: string; requestedAt: string }

const VIDE = { specialty: "", city: "", experience: "", hourlyRate: "", qualifications: "", bio: "" };
const champ = "w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-purple-500";

async function appeler(chemin: string, method = "GET", corps?: unknown) {
  const r = await fetch(`${config.API_BASE_URL}/education/${chemin}`, {
    method,
    headers: { Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.success) throw new Error(trHors(d.message || "Erreur de connexion. Réessayez."));
  return d;
}

/** S'inscrire comme professeur, suivre sa validation, répondre aux élèves. */
export default function ProfesseurIndependant({ onChange }: { onChange: () => void }) {
  const { tr, locale } = useTraduction();
  const [fiche, setFiche] = useState<Fiche | null>(null);
  const [pret, setPret] = useState(false);
  const [demandes, setDemandes] = useState<Demande[]>([]);
  const [verrouillees, setVerrouillees] = useState(0);
  const [periode, setPeriode] = useState<(typeof PERIODES)[number] | null>(null);
  const [ouvert, setOuvert] = useState(false);
  const [form, setForm] = useState(VIDE);
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);

  const charger = useCallback(async () => {
    try {
      const { professor } = await appeler("my-professor-profile");
      setFiche(professor);
      if (professor) {
        const d = await appeler("professor-requests");
        setDemandes(d.requests); setVerrouillees(d.verrouillees || 0);
      }
      setPret(true);
    } catch (e) { setMessage({ ok: false, texte: (e as Error).message }); }
  }, []);
  useEffect(() => { void charger(); }, [charger]);

  const agir = async (action: () => Promise<{ message?: string }>) => {
    if (envoi) return;
    setEnvoi(true); setMessage(null);
    try {
      const d = await action();
      setMessage({ ok: true, texte: trHors(d.message) || "" });
      setOuvert(false);
      await charger(); onChange();
    } catch (e) { setMessage({ ok: false, texte: (e as Error).message }); }
    setEnvoi(false);
  };

  const ouvrir = () => {
    setForm(fiche ? {
      specialty: fiche.specialty || "", city: fiche.city || "", bio: fiche.bio || "",
      experience: fiche.experience ? String(fiche.experience) : "", hourlyRate: Number(fiche.hourlyRate) ? String(Number(fiche.hourlyRate)) : "",
      qualifications: (fiche.qualifications || []).join(", "),
    } : VIDE);
    setMessage(null); setOuvert(true);
  };
  const envoyer = (e: FormEvent) => {
    e.preventDefault();
    const nouvelle = !fiche || fiche.statut === "rejected";
    void agir(() => appeler(nouvelle ? "register-professor" : "my-professor-profile", nouvelle ? "POST" : "PUT", form));
  };
  const texte = (cle: keyof typeof VIDE) => ({ value: form[cle], onChange: (e: { target: { value: string } }) => setForm({ ...form, [cle]: e.target.value }), className: champ });
  const enAttente = demandes.filter((d) => d.status === "pending");

  return (
    <section className="bg-white rounded-xl shadow-sm border border-purple-200 p-5 space-y-4">
      {message && <p role="status" className={`rounded-lg p-3 text-sm font-medium ${message.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>{tr(message.texte)}</p>}

      {pret && !ouvert && (!fiche ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-bold text-gray-900">🎓 {tr("Vous êtes professeur ?")}</h3>
            <p className="text-sm text-gray-600">{tr("Inscrivez-vous : après validation, les élèves vous trouvent ici et vous demandent des cours.")}</p>
            <p className="text-sm text-gray-600">{tr("3 mois gratuits, puis 10 000 GNF par mois (20 000 hors d'Afrique).")}</p>
          </div>
          <button onClick={ouvrir} className="bg-purple-600 hover:bg-purple-700 text-white font-semibold px-4 py-2 rounded-lg">{tr("Devenir professeur")}</button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-bold text-gray-900 break-words">🎓 {tr("Ma fiche de professeur")} — {fiche.specialty}</h3>
            <p className={`text-sm ${fiche.statut === "approved" ? "text-green-700" : fiche.statut === "rejected" ? "text-red-700" : "text-amber-700"}`}>
              {fiche.statut === "approved" ? (fiche.isAvailable ? tr("Validée : les élèves vous voient.") : tr("En pause : les élèves ne vous voient plus."))
                : fiche.statut === "rejected" ? tr("Non validée. Corrigez votre fiche et renvoyez-la.") : tr("En attente de validation.")}
            </p>
            {fiche.statut === "rejected" && fiche.decisionReason && <p className="text-sm text-gray-700">{tr("Motif :")} {fiche.decisionReason}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {fiche.statut === "approved" && (
              <button disabled={envoi} onClick={() => agir(() => appeler("my-professor-profile", "PUT", { isAvailable: !fiche.isAvailable }))}
                className="bg-gray-100 hover:bg-gray-200 text-gray-800 px-4 py-2 rounded-lg disabled:opacity-50">{fiche.isAvailable ? tr("Me mettre en pause") : tr("Redevenir disponible")}</button>
            )}
            <button onClick={ouvrir} className="bg-purple-600 hover:bg-purple-700 text-white px-4 py-2 rounded-lg">{tr("Modifier ma fiche")}</button>
          </div>
        </div>
      ))}

      {!ouvert && fiche?.statut === "approved" && (
        <div className={`rounded-lg border p-4 space-y-3 ${fiche.abonnement.aJour ? "bg-gray-50 border-gray-200" : "bg-amber-50 border-amber-300"}`}>
          <p className="text-sm text-gray-800">
            {fiche.abonnement.aJour
              ? tr("Abonnement valable jusqu'au {date}.", { date: new Date(fiche.abonnement.finLe).toLocaleDateString(locale) })
              : <>🔒 {tr("Votre abonnement est terminé : réglez-le pour voir vos demandes et y répondre. Tout est gardé.")}{verrouillees > 0 && <strong> {tr("Demandes en attente : {n}", { n: verrouillees })}</strong>}</>}
          </p>
          <div className="flex flex-wrap gap-2">
            {PERIODES.map((p) => (
              <button key={p.cle} onClick={() => setPeriode(p)} className="bg-white border border-purple-300 hover:bg-purple-50 text-purple-800 text-sm font-semibold px-3 py-2 rounded-lg">
                {tr(p.label)} : {fiche.abonnement.prix[p.cle].toLocaleString("fr-FR")} GNF
              </button>
            ))}
          </div>
        </div>
      )}
      {periode && fiche && (
        <PaymentModal isOpen onClose={() => setPeriode(null)} onSuccess={() => { setPeriode(null); void charger(); }} amount={fiche.abonnement.prix[periode.cle]}
          purpose={periode.purpose} relatedId={fiche.id} description={`Abonnement professeur — ${periode.label}`} />
      )}

      {ouvert && (
        <form onSubmit={envoyer} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="text-sm font-medium text-gray-700 md:col-span-2">{tr("Matières enseignées")} *
            <input {...texte("specialty")} required maxLength={200} placeholder={tr("Ex : Mathématiques, Physique, Coran")} />
          </label>
          <label className="text-sm font-medium text-gray-700">{tr("Ville / quartier")}
            <input {...texte("city")} maxLength={120} />
          </label>
          <label className="text-sm font-medium text-gray-700">{tr("Années d'expérience")}
            <input {...texte("experience")} type="number" min={0} max={80} inputMode="numeric" />
          </label>
          <label className="text-sm font-medium text-gray-700">{tr("Tarif par heure (GNF)")}
            <input {...texte("hourlyRate")} type="number" min={0} inputMode="numeric" />
          </label>
          <label className="text-sm font-medium text-gray-700">{tr("Diplômes (séparés par des virgules)")}
            <input {...texte("qualifications")} maxLength={1000} />
          </label>
          <label className="text-sm font-medium text-gray-700 md:col-span-2">{tr("Présentation")}
            <textarea {...texte("bio")} rows={3} maxLength={2000} />
          </label>
          <p className="text-xs text-gray-500 md:col-span-2">{tr("N'écrivez ni numéro ni e-mail : l'élève reçoit vos contacts quand vous acceptez sa demande.")}</p>
          <div className="flex flex-wrap gap-3 md:col-span-2">
            <button type="button" onClick={() => setOuvert(false)} className="bg-gray-200 hover:bg-gray-300 text-gray-800 px-4 py-2 rounded-lg">{tr("Annuler")}</button>
            <button disabled={envoi} className="bg-purple-600 hover:bg-purple-700 text-white font-semibold px-4 py-2 rounded-lg disabled:opacity-50">{envoi ? "…" : tr("Envoyer")}</button>
          </div>
        </form>
      )}

      {enAttente.length > 0 && fiche?.statut === "approved" && (
        <div className="space-y-3">
          <h4 className="font-semibold text-gray-900">📩 {tr("Demandes reçues")} ({enAttente.length})</h4>
          {enAttente.map((d) => (
            <article key={d.id} className="border border-gray-200 rounded-lg p-4">
              <p className="font-medium text-gray-900">{d.studentName} <span className="text-xs text-gray-500">{new Date(d.requestedAt).toLocaleDateString(localeDate())}</span></p>
              <p className="text-sm text-gray-700 whitespace-pre-wrap break-words my-2">{d.message}</p>
              <div className="flex gap-2">
                <button disabled={envoi} onClick={() => agir(() => appeler(`professor-requests/${d.id}`, "PUT", { status: "approved" }))} className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg disabled:opacity-50">{tr("Accepter")}</button>
                <button disabled={envoi} onClick={() => agir(() => appeler(`professor-requests/${d.id}`, "PUT", { status: "rejected" }))} className="bg-gray-200 hover:bg-gray-300 text-gray-800 px-4 py-2 rounded-lg disabled:opacity-50">{tr("Refuser")}</button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
