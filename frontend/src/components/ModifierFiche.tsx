import { useState } from "react";
import { envoyerGestion } from "../utils/envoyerGestion";
import { useTraduction } from "../i18n/traduction";
import { libelle } from "../utils/libelles";
import { choixDeLaFiche } from "../utils/choixFiches";

// Fenêtre « Modifier » commune aux gestions internes : reprend la fiche,
// laisse corriger chaque champ modifiable et l'enregistre sur le serveur
// (PUT). En cas d'échec, envoyerGestion prévient et rien n'est changé à l'écran.

const LIBELLES: Record<string, string> = {
  nom: "Nom", prenom: "Prénom", telephone: "Téléphone", numero_h: "Numéro Moftal", role: "Rôle",
  competence: "Compétence", titre: "Titre", description: "Description", statut: "Statut",
  date_debut: "Date de début", date_fin: "Date de fin", budget: "Budget (GNF)", donateur_nom: "Donateur",
  montant: "Montant (GNF)", type_don: "Type de don", date_don: "Date du don", contenu: "Contenu", type: "Type",
  specialite: "Spécialité", categorie: "Catégorie", date_pub: "Date de publication", email: "Email",
  type_abo: "Type d'abonnement", poste: "Poste", departement: "Département", adresse: "Adresse",
  secteur: "Secteur", client_nom: "Client", domaine: "Domaine", institution: "Institution",
  auteur_nom: "Auteur", type_pub: "Type de publication", resume: "Résumé", responsable: "Responsable",
  prix_gros: "Prix de gros (GNF)", prix_detail: "Prix de détail (GNF)", stock: "Stock", unite: "Unité",
  type_client: "Type de client", montant_total: "Montant total (GNF)", date_commande: "Date de commande",
  notes: "Notes", grade: "Grade", zone: "Zone", agent_nom: "Agent", lieu: "Lieu", type_contrat: "Type de contrat",
  membre_nom: "Membre", type_cot: "Type de cotisation", periode: "Période", date_paiement: "Date de paiement",
  niveau_coran: "Niveau (Coran)", telephone_parent: "Téléphone du parent", rang: "Rang", sourate: "Sourate",
  date_pred: "Date", type_pred: "Type", imam_nom: "Imam", mosquee: "Mosquée", nom_mosquee: "Mosquée",
  ville: "Ville", reporter_nom: "Journaliste",
  prix: "Prix (GNF)", prix_base: "Prix de base (GNF)", prix_unitaire: "Prix unitaire (GNF)", duree_min: "Durée (minutes)", salaire: "Salaire (GNF)",
  zone_intervention: "Zone d'intervention", cout_estime: "Coût estimé (GNF)", cout_reel: "Coût réel (GNF)", priorite: "Priorité",
  client_telephone: "Téléphone du client", date_rdv: "Date du rendez-vous", heure_rdv: "Heure", quantite: "Quantité", quantite_prevue: "Quantité prévue",
  date_fin_prevue: "Fin prévue", date_livraison_prevue: "Livraison prévue", prochaine_etape: "Prochaine étape", date_echeance: "Date de l'échéance",
  honoraires: "Honoraires (GNF)", immatriculation: "Immatriculation", type_vehicule: "Type de véhicule", marque: "Marque", capacite: "Capacité",
  permis: "N° de permis", type_permis: "Catégorie de permis", lieu_depart: "Départ", lieu_arrivee: "Arrivée", date_depart: "Date de départ",
  heure_depart: "Heure de départ", places_total: "Nombre de places", adresse_collecte: "Adresse de collecte", adresse_livraison: "Adresse de livraison",
  poids: "Poids (kg)", type_bien: "Type de bien", surface: "Surface (m²)", nb_pieces: "Nombre de pièces", loyer_mensuel: "Loyer / prix (GNF)",
  charges: "Charges (GNF)", cni: "N° de pièce d'identité", date_entree: "Date d'entrée", loyer: "Loyer (GNF)", caution: "Caution (GNF)",
  mois_concerne: "Mois concerné", type_paiement: "Mode de paiement", type_intervention: "Type d'intervention", numero: "Numéro", service: "Service",
  type_chambre: "Type de chambre",
};

function typeChamp(c: string): "number" | "date" | "time" | "month" | "textarea" | "text" {
  if (c.startsWith("heure")) return "time";
  if (c === "mois_concerne") return "month";
  if (c.startsWith("date")) return "date";
  if (/^(montant|budget|prix|stock|rang|salaire|cout|loyer|caution|charges|honoraires|quantite|capacite|places|surface|nb_pieces|poids|duree)/.test(c)) return "number";
  if (/^(contenu|description|resume|notes)$/.test(c)) return "textarea";
  return "text";
}

/** Fiche lue champ par champ (employé, client, contrat…) */
export type Fiche = Record<string, unknown>;

/** Ce qu'un écran de gestion passe à la fenêtre « Modifier » */
export interface EditionFiche {
  titre: string;
  url: string;
  /** La fiche à modifier, telle qu'affichée dans la liste */
  item: object;
  colonnes: string[];
  /** Reçoit la fiche modifiée : ses champs d'avant, remplacés par ceux saisis */
  onSaved: (item: Fiche) => void;
  /** Champs à choisir dans une liste (valeurs enregistrées) */
  choix?: Record<string, string[]>;
  /** PATCH : pour les changements permis aussi aux employés à accès limité */
  methode?: "PUT" | "PATCH";
}

export default function ModifierFiche({ titre, url, item, colonnes, choix: choixDonnes, methode = "PUT", couleur = "#1a8f1a", onClose, onSaved }: EditionFiche & {
  couleur?: string;
  onClose: () => void;
}) {
  // Le statut se change avec son propre sélecteur (valeurs fixes) : pas ici.
  const choix = { ...choixDeLaFiche(url), ...choixDonnes };
  const { tr } = useTraduction();
  const champs = colonnes.filter(c => !c.endsWith("_id") && c !== "est_paye" && c !== "statut");
  const [form, setForm] = useState<Record<string, string | number>>(() =>
    Object.fromEntries(champs.map(c => {
      const v = (item as Fiche)[c];
      if (typeChamp(c) === "date" && v) return [c, String(v).slice(0, 10)];
      if (typeChamp(c) === "time" && v) return [c, String(v).slice(0, 5)];
      // Montants lus en base : « 5000.00 » s'affiche « 5000 »
      if (typeChamp(c) === "number" && v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v))) return [c, Number(v)];
      return [c, typeof v === "number" ? v : String(v ?? "")];
    })));
  const [saving, setSaving] = useState(false);

  const enregistrer = async () => {
    setSaving(true);
    const token = localStorage.getItem("token");
    const ok = await envoyerGestion(url, {
      method: methode,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    setSaving(false);
    if (ok) { onSaved({ ...item, ...form }); onClose(); }
  };

  const inp = { width: "100%", padding: "9px 12px", border: "1px solid #e2e8f0", borderRadius: 8, fontSize: 14, outline: "none", boxSizing: "border-box" as const };
  return (
    <div onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 10050, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: "white", borderRadius: 14, padding: 22, width: "100%", maxWidth: 480, maxHeight: "88vh", overflowY: "auto" }}>
        <h3 style={{ margin: "0 0 14px", fontSize: 17, fontWeight: 800, color: "#0f172a" }}>✏️ {titre}</h3>
        {champs.map(c => (
          <label key={c} style={{ display: "block", marginBottom: 10 }}>
            <span style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#475569", marginBottom: 4 }}>{LIBELLES[c] ? tr(LIBELLES[c]) : c}</span>
            {choix[c] ? (
              <select value={form[c]} onChange={e => setForm(f => ({ ...f, [c]: e.target.value }))} style={inp}>
                {/* La valeur déjà enregistrée reste proposée, même hors de la liste */}
                {[...new Set([String(form[c]), ...choix[c]])].map(v => <option key={v} value={v}>{v ? libelle(tr, v) : "—"}</option>)}
              </select>
            ) : typeChamp(c) === "textarea" ? (
              <textarea value={form[c]} onChange={e => setForm(f => ({ ...f, [c]: e.target.value }))} rows={3} style={{ ...inp, resize: "vertical" }} />
            ) : (
              <input type={typeChamp(c)} value={form[c]} onChange={e => setForm(f => ({ ...f, [c]: e.target.value }))} style={inp} />
            )}
          </label>
        ))}
        <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
          <button onClick={onClose} style={{ flex: 1, padding: 11, background: "#f1f5f9", color: "#334155", border: "none", borderRadius: 10, fontWeight: 700, cursor: "pointer" }}>{tr("Annuler")}</button>
          <button onClick={enregistrer} disabled={saving} style={{ flex: 1, padding: 11, background: couleur, color: "white", border: "none", borderRadius: 10, fontWeight: 700, cursor: "pointer", opacity: saving ? 0.7 : 1 }}>
            {saving ? tr("Enregistrement…") : tr("Enregistrer")}
          </button>
        </div>
      </div>
    </div>
  );
}
