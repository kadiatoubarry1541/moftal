import { trHors, localeDate } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useCallback, useEffect, useState } from "react";
import { config } from "../config/api";
import PhotoProfil from "./PhotoProfil";

/**
 * Administration : décès signalés par la famille. Le compte d'une personne
 * n'est fermé qu'après la confirmation d'un administrateur ; le signalement
 * peut aussi être rejeté (avec un motif envoyé à la personne qui l'a fait).
 */
interface Signalement {
  id: number;
  status: "pending" | "confirmed" | "rejected";
  createdAt: string;
  traiteLe: string | null;
  dateDeces: string | null;
  anneeDeces: number | null;
  causeDeces: string | null;
  motifRejet: string | null;
  numeroHD: string | null;
  membre: { numeroH: string; prenom?: string | null; nomFamille?: string | null; photo?: string | null; type?: string | null };
  reporter: { numeroH: string; prenom?: string | null; nomFamille?: string | null };
}

type Filtre = "pending" | "confirmed" | "rejected";

const entetes = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" });
const nom = (p: { prenom?: string | null; nomFamille?: string | null; numeroH: string }) =>
  `${p.prenom || ""} ${p.nomFamille || ""}`.trim() || p.numeroH;

export default function AdminDecesSignales() {
  const { tr } = useTraduction()
  const [filtre, setFiltre] = useState<Filtre>("pending");
  const [liste, setListe] = useState<Signalement[]>([]);
  const [chargement, setChargement] = useState(false);
  const [message, setMessage] = useState("");
  const [enCours, setEnCours] = useState<number | null>(null);

  const charger = useCallback(async (f: Filtre) => {
    setChargement(true);
    try {
      const r = await fetch(`${config.API_BASE_URL}/family-tree/signalements-deces?status=${f}`, { headers: entetes() });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.success) setListe(d.signalements || []);
      else { setListe([]); setMessage(trHors(d.message || "Impossible de charger les signalements.")); }
    } catch {
      setMessage(trHors("Erreur de connexion."));
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => { void charger(filtre); }, [charger, filtre]);

  const traiter = async (s: Signalement, decision: "confirmer" | "rejeter") => {
    let motif = "";
    if (decision === "confirmer") {
      if (!window.confirm(tr("Confirmer le décès de {nom} ? Son compte sera fermé et il rejoindra les défunts de son arbre.", { nom: nom(s.membre) }))) return;
    } else {
      const saisi = window.prompt(tr("Refuser le signalement concernant {nom}. Motif (facultatif) :", { nom: nom(s.membre) }), "");
      if (saisi === null) return;
      motif = saisi;
    }
    setEnCours(s.id);
    setMessage("");
    try {
      const r = await fetch(`${config.API_BASE_URL}/family-tree/signalements-deces/${s.id}/${decision}`, {
        method: "POST",
        headers: entetes(),
        body: JSON.stringify(motif ? { motif } : {})
      });
      const d = await r.json().catch(() => ({}));
      setMessage(r.ok && d.success ? `✅ ${d.message}` : `❌ ${d.message || tr("Erreur : rien n'a été enregistré.")}`);
      if (r.ok && d.success) await charger(filtre);
    } catch {
      setMessage(trHors("❌ Erreur de connexion : rien n'a été enregistré."));
    } finally {
      setEnCours(null);
    }
  };

  const onglets: { id: Filtre; label: string }[] = [
    { id: "pending", label: "À confirmer" },
    { id: "confirmed", label: "Confirmés" },
    { id: "rejected", label: "Refusés" }
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h2 className="text-xl font-bold text-gray-800">{tr("🕯️ Décès signalés par les familles")}</h2>
        <button onClick={() => void charger(filtre)} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm">{tr("Actualiser")}</button>
      </div>
      <p className="text-sm text-gray-600">
        {tr("Un proche a signalé le décès d'une personne. Son compte n'est fermé qu'après votre confirmation.")}
      </p>
      <div className="flex flex-wrap gap-2">
        {onglets.map((o) => (
          <button
            key={o.id}
            onClick={() => { setMessage(""); setFiltre(o.id); }}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium ${filtre === o.id ? "bg-gray-800 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
          >
            {tr(o.label)}
          </button>
        ))}
      </div>
      {message && <div className="p-3 rounded-lg bg-gray-50 border border-gray-200 text-sm">{trHors(message)}</div>}

      {chargement ? (
        <div className="text-center py-12 text-gray-500">{tr("Chargement…")}</div>
      ) : liste.length === 0 ? (
        <div className="text-center py-12 text-gray-500">{tr("Aucun signalement.")}</div>
      ) : (
        <div className="space-y-3">
          {liste.map((s) => (
            <div key={s.id} className="bg-white border border-gray-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <PhotoProfil photo={s.membre.photo} prenom={s.membre.prenom || undefined} nomFamille={s.membre.nomFamille || undefined} className="w-12 h-12 shrink-0" />
                <div className="min-w-0">
                  <div className="font-bold text-gray-900">{nom(s.membre)}</div>
                  <div className="text-xs text-gray-500 break-all">{s.membre.numeroH}</div>
                  <div className="text-sm text-gray-700 mt-1">
                    {tr("Signalé par")}{" "}<strong>{nom(s.reporter)}</strong> le {new Date(s.createdAt).toLocaleDateString(localeDate())}
                  </div>
                  <div className="text-sm text-gray-600">
                    {s.dateDeces
                      ? `${tr("Date du décès :")} ${new Date(s.dateDeces).toLocaleDateString(localeDate())}`
                      : s.anneeDeces ? `${tr("Année du décès :")} ${s.anneeDeces}` : tr("Date du décès non précisée")}
                    {s.causeDeces ? ` ${trHors("— cause : {a}", { a: s.causeDeces })}` : ""}
                  </div>
                  {s.status === "confirmed" && s.numeroHD && (
                    <div className="text-xs text-gray-500 mt-1">{tr("Fiche du défunt :")}{" "}{s.numeroHD}</div>
                  )}
                  {s.status === "rejected" && s.motifRejet && (
                    <div className="text-xs text-gray-500 mt-1">{tr("Motif :")}{" "}{s.motifRejet}</div>
                  )}
                </div>
              </div>
              {s.status === "pending" && (
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    disabled={enCours === s.id}
                    onClick={() => void traiter(s, "confirmer")}
                    className="px-3 py-2 rounded-lg bg-gray-800 text-white text-sm font-medium hover:bg-gray-900 disabled:opacity-50"
                  >
                    {tr("Confirmer le décès")}
                  </button>
                  <button
                    disabled={enCours === s.id}
                    onClick={() => void traiter(s, "rejeter")}
                    className="px-3 py-2 rounded-lg border border-gray-300 text-gray-700 text-sm font-medium hover:bg-gray-50 disabled:opacity-50"
                  >
                    {tr("Rejeter")}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
