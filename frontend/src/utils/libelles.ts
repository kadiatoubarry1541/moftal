import type { Tr } from "../i18n/traduction";

// Valeurs enregistrées en base (sans accent ni espace) → texte montré à l'écran.
const LIBELLES: Record<string, string> = {
  // Moyens de paiement
  especes: "Espèces", orange_money: "Orange Money", mobile_money: "Mobile Money", virement: "Virement",
  carte: "Carte bancaire", cheque: "Chèque", credit: "Crédit",
  // Annonces
  general: "Général", promotion: "Promotion", fermeture: "Fermeture", evenement: "Événement", recrutement: "Recrutement",
  appel_offre: "Appel d'offres", plat_jour: "Plat du jour", bien_disponible: "Bien disponible", hausse_loyer: "Hausse de loyer",
  travaux: "Travaux", avis_locataires: "Avis aux locataires",
  promo: "Promotion", trajet: "Trajet", livraison: "Livraison", urgent: "Urgent",
  // Priorités et états
  urgente: "Urgente", haute: "Haute", normale: "Normale", basse: "Basse", paye: "Payé", en_attente: "En attente", partiel: "Partiel",
  actif: "Actif", inactif: "Inactif", en_maintenance: "En maintenance", disponible: "Disponible", en_service: "En service", conge: "En congé",
  prevu: "Prévu", en_cours: "En cours", termine: "Terminé", annule: "Annulé", confirme: "Confirmé", "en livraison": "En livraison", livre: "Livré",
  libre: "Libre", occupee: "Occupée", reservee: "Réservée",
};

/** Texte à montrer pour une valeur de liste : jamais « orange_money », mais « Orange Money ». */
export function libelle(tr: Tr, valeur?: string | null): string {
  if (!valeur) return "";
  const traduit = tr(valeur);
  if (traduit !== valeur) return traduit;
  return tr(LIBELLES[valeur] || LIBELLES[valeur.replace(/_/g, " ")] || valeur);
}
