import { GESTION_VITRINE_PATHS } from "./gestionVitrines";
import { config } from "../config/api";

// Titre, description et adresse officielle de chaque page publique, pour les moteurs
// de recherche et l'onglet du navigateur. Les autres pages (compte, gestion, admin…)
// demandent à ne pas apparaître dans les résultats de recherche.
const DEFAUT = "Moftal réunit famille, santé, éducation, services et échanges en Guinée : arbre familial, rendez-vous et professionnels près de vous.";
const PAGES: Record<string, [titre: string, description?: string]> = {
  "/": ["Moftal — Famille et services en Guinée"],
  "/services": ["Services et professionnels", "Cliniques, écoles, commerces, artisans, mairies : trouvez un professionnel en Guinée et prenez rendez-vous."],
  "/professionnels": ["Annuaire des professionnels", "La liste des professionnels et établissements présents sur Moftal, avec prise de rendez-vous."],
  "/liste-professionnels": ["Annuaire des professionnels", "La liste des professionnels et établissements présents sur Moftal, avec prise de rendez-vous."],
  "/inscription-pro": ["Inscrire son établissement", "Donnez de la visibilité à votre établissement, recevez des rendez-vous et gérez votre activité."],
  "/sante": ["Santé : cliniques et agents de santé", "Cliniques et agents de santé en Guinée : informations et prise de rendez-vous."],
  "/education": ["Éducation : cours et formations", "Cours, écoles, professeurs et formations pour apprendre en Guinée."],
  "/ecoles": ["Écoles", "Les écoles présentes sur Moftal : informations et contact."],
  "/echange": ["Échanges : acheter et vendre", "Produits agricoles, vêtements, meubles, électronique : achetez et vendez près de chez vous."],
  "/solidarite": ["Solidarité", "Aider les familles et les personnes en difficulté en Guinée."],
  "/famille": ["Famille et arbre généalogique", "Créez votre arbre familial et gardez le lien avec vos proches."],
  "/recit": ["Récits et histoire", "L'histoire et les récits des peuples de Guinée et d'ailleurs."],
  "/restaurants": ["Restaurants"], "/transport": ["Transport"], "/immobilier": ["Immobilier"], "/beaute": ["Beauté"],
  "/juridique": ["Conseil juridique"], "/artisans": ["Artisans"], "/securite": ["Sécurité"], "/journalistes": ["Journalistes"],
  "/commerce": ["Commerces"], "/entreprise": ["Entreprises"], "/fournisseurs": ["Fournisseurs"], "/vendeurs": ["Vendeurs"],
  "/producteurs": ["Producteurs"], "/mosquee": ["Mosquées"], "/mairie": ["Mairies"], "/guinee": ["La Guinée"],
  "/basse-guinee": ["Basse-Guinée"], "/haute-guinee": ["Haute-Guinée"], "/fouta-djallon": ["Fouta-Djallon"], "/guinee-forestiere": ["Guinée forestière"],
  "/professeur-ia": ["Professeur IA", "Un professeur disponible à tout moment pour expliquer les leçons et aider aux devoirs."],
  "/info-wallou": ["Info Moftal"],
  "/conditions-utilisation": ["Conditions d'utilisation"], "/politique-confidentialite": ["Politique de confidentialité"], "/mentions-legales": ["Mentions légales"],
};
const VITRINES = new Set([...Object.values(GESTION_VITRINE_PATHS), "imam"]);

function balise(selecteur: string, creer: () => HTMLElement, attribut: string, valeur: string) {
  let el = document.head.querySelector<HTMLElement>(selecteur);
  if (!el) { el = creer(); document.head.appendChild(el); }
  el.setAttribute(attribut, valeur);
}
const meta = (attribut: "name" | "property", nom: string, contenu: string) =>
  balise(`meta[${attribut}="${nom}"]`, () => { const m = document.createElement("meta"); m.setAttribute(attribut, nom); return m; }, "content", contenu);

function ecrire(titre: string, description: string, chemin: string, visible: boolean) {
  document.title = titre;
  const adresse = `https://moftal.com${chemin}`;
  meta("name", "description", description);
  meta("name", "robots", visible ? "index, follow" : "noindex");
  meta("property", "og:title", titre);
  meta("property", "og:description", description);
  meta("property", "og:url", adresse);
  balise('link[rel="canonical"]', () => { const l = document.createElement("link"); l.setAttribute("rel", "canonical"); return l; }, "href", adresse);
}

/** Met à jour l'en-tête de la page. Renvoie de quoi annuler si on change de page avant la fin. */
export function decrirePage(pathname: string): () => void {
  const chemin = pathname.replace(/\/+$/, "") || "/";
  const [, rubrique, code, suite] = chemin.split("/");
  if (code && !suite && VITRINES.has(rubrique)) {
    const annuler = new AbortController();
    // Le nom est déjà écrit par le relais (worker.js) à l'arrivée directe sur la page
    fetch(`${config.API_BASE_URL}/professionals/pro-manifest/by-tenant/${code}`, { signal: annuler.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const connu = d?.name && d.name !== decodeURIComponent(code);
        if (connu) ecrire(`${d.name} — Moftal`, `${d.name} sur Moftal : informations, services et prise de contact.`, chemin, true);
        else ecrire("Moftal", DEFAUT, chemin, false);
      })
      .catch(() => { /* hors connexion ou page déjà quittée : l'en-tête reste tel quel */ });
    return () => annuler.abort();
  }
  const page = PAGES[chemin];
  const titre = !page ? "Moftal" : chemin === "/" ? page[0] : `${page[0]} — Moftal`;
  ecrire(titre, page?.[1] || DEFAUT, chemin, !!page);
  return () => {};
}
