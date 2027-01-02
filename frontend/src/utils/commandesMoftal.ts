import { localeDate, trHors } from "../i18n/traduction";
import { config } from "../config/api";

// Commandes payées (voir backend/src/utils/paiementsPro.js) : mêmes statuts partout.
export type StatutCommande = "paye" | "prete" | "recuperee" | "livree" | "validee" | "a_rembourser" | "rembourse";
export interface CommandePayee {
  id: string; numero: string; genre?: "commande" | "service"; montant: number; statut: StatutCommande; raison?: string | null;
  articles: { nom: string; prix: number; quantite: number; manque?: number }[]; motif?: string | null; adresse?: string | null;
  mode_service?: string | null; paye_le: string; livre_le?: string | null; nom?: string | null; telephone?: string | null; code?: string | null;
  frais_livraison?: number; video?: string | null; probleme?: string | null; debloque_par?: string | null;
  etablissement?: string | null; pro_telephone?: string | null; pro_adresse?: string | null; pro_ville?: string | null;
}

export const STATUTS: Record<StatutCommande, { texte: string; fond: string; couleur: string }> = {
  paye:         { texte: "Payée, à préparer",       fond: "#fef3c7", couleur: "#92400e" },
  prete:        { texte: "Prête",                   fond: "#dbeafe", couleur: "#1e40af" },
  recuperee:    { texte: "En route chez le client", fond: "#ede9fe", couleur: "#5b21b6" },
  livree:       { texte: "Livrée, à confirmer",     fond: "#ffedd5", couleur: "#9a3412" },
  validee:      { texte: "Confirmée",               fond: "#dcfce7", couleur: "#166534" },
  a_rembourser: { texte: "À rembourser",            fond: "#fee2e2", couleur: "#991b1b" },
  rembourse:    { texte: "Remboursée",              fond: "#e5e7eb", couleur: "#374151" },
};

/** Appel à /api/paiement-pro ; lance une erreur avec le message du serveur si c'est refusé. */
export async function appelCommandes(chemin: string, corps?: unknown) {
  const fichier = corps instanceof FormData;
  const r = await fetch(`${config.API_BASE_URL}/paiement-pro/${chemin}`, {
    method: corps ? "POST" : "GET",
    headers: { ...(fichier ? {} : { "Content-Type": "application/json" }), Authorization: `Bearer ${localStorage.getItem("token") || ""}` },
    body: fichier ? corps : corps ? JSON.stringify(corps) : undefined,
  }).catch(() => { throw new Error(trHors("Erreur de connexion. Réessayez.")); });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.success) throw new Error(trHors(d.message || "Erreur serveur"));
  return d;
}
export const gnf = (n: number) => `${(Number(n) || 0).toLocaleString("fr-FR")} GNF`;
export const quand = (d: string) => new Date(d).toLocaleString(localeDate(), { dateStyle: "short", timeStyle: "short" });
