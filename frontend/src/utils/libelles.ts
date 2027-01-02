import type { Tr } from "../i18n/traduction";

// Valeurs enregistrées en base (sans accent ni espace) → texte montré à l'écran.
const LIBELLES: Record<string, string> = {
  // Moyens de paiement
  especes: "Espèces", orange_money: "Orange Money", mobile_money: "Mobile Money", virement: "Virement",
  carte: "Carte bancaire", cheque: "Chèque", credit: "Crédit", moftal_pay: "Moftal Pay",
  // Annonces
  general: "Général", promotion: "Promotion", fermeture: "Fermeture", evenement: "Événement", recrutement: "Recrutement",
  appel_offre: "Appel d'offres", plat_jour: "Plat du jour", bien_disponible: "Bien disponible", hausse_loyer: "Hausse de loyer",
  travaux: "Travaux", avis_locataires: "Avis aux locataires",
  promo: "Promotion", trajet: "Trajet", livraison: "Livraison", urgent: "Urgent",
  rh: "RH / Personnel", financier: "Financier", reunion: "Réunion", offre: "Offre commerciale", rupture: "Rupture de stock", nouveau: "Nouveau produit",
  alerte: "Alerte sécurité", consigne: "Consigne", formation: "Formation", appel_don: "Appel aux dons", partenariat: "Partenariat",
  appel_projet: "Appel à projets", conference: "Conférence", "conférence": "Conférence", priere: "Prière", urgence: "Urgence", "événement": "Événement", "décision": "Décision",
  // Clients, contrats, abonnements, dons, publications
  revendeur: "Revendeur", grossiste: "Grossiste", detaillant: "Détaillant", entreprise: "Entreprise",
  ponctuel: "Ponctuel", mensuel: "Mensuel", annuel: "Annuel", permanent: "Permanent", gratuit: "Gratuit", premium: "Premium",
  materiel: "Matériel", alimentaire: "Alimentaire", medical: "Médical", sadaqa: "Sadaqa", zakat: "Zakat", waqf: "Waqf", lilmosquee: "Pour la mosquée", autre: "Autre",
  mensuelle: "Mensuelle", trimestrielle: "Trimestrielle", annuelle: "Annuelle", ponctuelle: "Ponctuelle",
  khutba: "Khutba", cours: "Cours", tarawih: "Tarawih", dars: "Dars",
  article: "Article", these: "Thèse", rapport: "Rapport", brevet: "Brevet", communication: "Communication",
  // Rôles
  journaliste: "Journaliste", redacteur: "Rédacteur", photographe: "Photographe", "caméraman": "Caméraman", "éditeur": "Éditeur",
  "bénévole": "Bénévole", coordinateur: "Coordinateur", "trésorier": "Trésorier", responsable: "Responsable", partenaire: "Partenaire",
  imam: "Imam", muezzin: "Muezzin", enseignant: "Enseignant", "fidèle": "Fidèle",
  "président": "Président", "vice-président": "Vice-président", "secrétaire": "Secrétaire", membre: "Membre", observateur: "Observateur",
  // Biens, véhicules et travaux
  appartement: "Appartement", maison: "Maison", villa: "Villa", studio: "Studio", chambre: "Chambre", bureau: "Bureau", boutique: "Boutique",
  magasin: "Magasin", entrepot: "Entrepôt", terrain: "Terrain", reparation: "Réparation", peinture: "Peinture", plomberie: "Plomberie",
  electricite: "Électricité", menuiserie: "Menuiserie", nettoyage: "Nettoyage",
  voiture: "Voiture", minibus: "Minibus", bus: "Bus", camion: "Camion", moto: "Moto", taxi: "Taxi", camionnette: "Camionnette",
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
