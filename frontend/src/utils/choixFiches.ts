// Champs qui se choisissent dans une liste quand on modifie une fiche, les mêmes
// valeurs qu'à l'ajout. Clé : « secteur/ressource », lue dans l'adresse de la fiche.
const CHOIX: Record<string, Record<string, string[]>> = {
  "enterprise/announcements": { type: ["general", "rh", "financier", "reunion", "urgent"] },
  "supplier/clients": { type_client: ["revendeur", "grossiste", "detaillant", "entreprise"] },
  "supplier/announcements": { type: ["general", "offre", "rupture", "nouveau", "urgent"] },
  "security/agents": { grade: ["Agent", "Chef d'équipe", "Superviseur", "Responsable", "Directeur"] },
  "security/clients": { type_contrat: ["ponctuel", "mensuel", "annuel", "permanent"] },
  "security/announcements": { type: ["general", "alerte", "consigne", "recrutement", "urgent"] },
  "imam/imams": { specialite: ["Général", "Fiqh", "Tafsir", "Hadith", "Coran", "Éducation islamique"] },
  "imam/predications": { type_pred: ["khutba", "cours", "conference", "autre"] },
  "imam/announcements": { type: ["general", "evenement", "urgent", "formation"] },
  "ngo/members": { role: ["bénévole", "coordinateur", "trésorier", "responsable", "partenaire"] },
  "ngo/donations": { type_don: ["financier", "materiel", "alimentaire", "medical", "autre"] },
  "ngo/announcements": { type: ["general", "appel_don", "evenement", "urgent", "recrutement"] },
  "journalist/reporters": {
    role: ["journaliste", "redacteur", "photographe", "caméraman", "éditeur"],
    specialite: ["Général", "Politique", "Sport", "Culture", "Économie", "Santé", "Technologie"],
  },
  "journalist/articles": { categorie: ["Actualité", "Politique", "Sport", "Culture", "Économie", "Santé", "Technologie", "Société"] },
  "journalist/subscribers": { type_abo: ["gratuit", "premium", "annuel"] },
  "journalist/announcements": { type: ["general", "recrutement", "partenariat", "evenement"] },
  "scientist/members": { titre: ["Chercheur", "Docteur", "Professeur", "Ingénieur", "Étudiant doctorat"] },
  "scientist/publications": { type_pub: ["article", "these", "rapport", "brevet", "communication"] },
  "scientist/announcements": { type: ["general", "appel_projet", "conference", "recrutement"] },
  "mosque/members": { role: ["imam", "muezzin", "enseignant", "responsable", "fidèle"] },
  "mosque/predications": { type: ["khutba", "cours", "conférence", "tarawih", "dars", "autre"] },
  "mosque/announcements": { type: ["general", "priere", "evenement", "urgence"] },
  "reseau/members": { role: ["président", "vice-président", "secrétaire", "trésorier", "responsable", "membre", "observateur"] },
  "reseau/announcements": { type: ["general", "urgent", "événement", "décision", "autre"] },
};

/** Listes à proposer pour la fiche à cette adresse : …/ngo-mgmt/CODE/members/12 */
export function choixDeLaFiche(url: string): Record<string, string[]> {
  const m = /\/([\w-]+)-mgmt\/[^/]+\/([\w-]+)\//.exec(url);
  return (m && CHOIX[`${m[1]}/${m[2]}`]) || {};
}
