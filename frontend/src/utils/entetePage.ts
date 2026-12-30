// Titre, description et adresse officielle de chaque page publique : c'est ce que
// les moteurs de recherche affichent. Avant, toutes les pages s'appelaient « Moftal ».
import { useEffect } from "react";

const SITE = "https://moftal.com";
export const TITRE_ACCUEIL = "Moftal — Famille, santé, éducation et services en Guinée";
export const DESCRIPTION_ACCUEIL = "Moftal réunit votre famille et les services de Guinée : arbre généalogique, écoles, cliniques, commerces, artisans, rendez-vous et solidarité.";

const PAGES: Record<string, [titre: string, description: string]> = {
  "/": [TITRE_ACCUEIL, DESCRIPTION_ACCUEIL],
  "/services": ["Services en Guinée — Moftal", "Trouvez une école, une clinique, un commerce, un artisan ou un transporteur en Guinée et prenez rendez-vous dans Moftal."],
  "/professionnels": ["Professionnels en Guinée — Moftal", "La liste des professionnels et établissements inscrits sur Moftal, avec prise de rendez-vous en ligne."],
  "/liste-professionnels": ["Professionnels en Guinée — Moftal", "La liste des professionnels et établissements inscrits sur Moftal, avec prise de rendez-vous en ligne."],
  "/inscription-pro": ["Inscrire mon établissement — Moftal", "Inscrivez votre établissement sur Moftal : visibilité, rendez-vous en ligne et gestion interne."],
  "/vivant": ["Créer un compte — Moftal", "Créez votre compte Moftal gratuitement avec votre téléphone."],
  "/login": ["Connexion — Moftal", "Connectez-vous à votre compte Moftal."],
  "/ecoles": ["Écoles en Guinée — Moftal", "Trouvez une école en Guinée et faites une demande d'inscription en ligne."],
  "/mosquee": ["Mosquées et imams en Guinée — Moftal", "Les mosquées et les imams de Guinée présents sur Moftal."],
  "/transport": ["Transport en Guinée — Moftal", "Trouvez un transporteur en Guinée et réservez dans Moftal."],
  "/immobilier": ["Immobilier en Guinée — Moftal", "Louer, acheter ou visiter un logement ou un terrain en Guinée avec des agences inscrites sur Moftal."],
  "/restaurants": ["Restaurants en Guinée — Moftal", "Trouvez un restaurant en Guinée et commandez dans Moftal."],
  "/beaute": ["Beauté et coiffure en Guinée — Moftal", "Salons de coiffure et de beauté en Guinée, avec rendez-vous en ligne."],
  "/juridique": ["Avocats et conseil juridique en Guinée — Moftal", "Trouvez un avocat ou un conseil juridique en Guinée et prenez rendez-vous."],
  "/artisans": ["Artisans en Guinée — Moftal", "Trouvez un artisan en Guinée : ses services, ses prix et la prise de rendez-vous."],
  "/commerce": ["Commerces en Guinée — Moftal", "Les boutiques et commerces de Guinée, leurs produits et leurs prix."],
  "/entreprise": ["Entreprises en Guinée — Moftal", "Les entreprises de Guinée présentes sur Moftal."],
  "/fournisseurs": ["Fournisseurs en Guinée — Moftal", "Les fournisseurs de Guinée et leurs produits."],
  "/vendeurs": ["Vendeurs en Guinée — Moftal", "Les vendeurs de Guinée et leurs produits."],
  "/producteurs": ["Producteurs en Guinée — Moftal", "Les producteurs de Guinée et leurs produits."],
  "/journalistes": ["Journalistes en Guinée — Moftal", "Les journalistes et médias de Guinée présents sur Moftal."],
  "/mairie": ["Mairies de Guinée — Moftal", "Les mairies de Guinée et leurs services aux habitants."],
  "/echange": ["Acheter et vendre en Guinée — Moftal", "Achetez et vendez des produits en Guinée dans Moftal."],
  "/famille/histoire": ["Histoire de l'humanité et de la Guinée — Moftal", "Le récit de l'humanité, de l'Afrique et de la Guinée."],
  "/guide-entrepreneur": ["Guide de l'entrepreneur en Guinée — Moftal", "Créer et gérer son activité en Guinée, étape par étape."],
  "/professeur-ia": ["Professeur IA — Moftal", "Posez vos questions d'école au Professeur IA de Moftal."],
  "/conditions-utilisation": ["Conditions d'utilisation — Moftal", "Les conditions générales d'utilisation de Moftal."],
  "/politique-confidentialite": ["Politique de confidentialité — Moftal", "Les données que Moftal enregistre, pourquoi, et comment les supprimer."],
};

// Sites des établissements : leur titre est posé par la page, une fois le nom chargé
const VITRINE = /^\/(clinique|commerce|ecole|madrasa|mosquee|imam|ngo|entreprise|journaliste|scientifique|securite|immobilier|restaurant|transport|reseau-vitrine|mairie|fournisseur|vendeur|beaute-vitrine|juridique-vitrine|artisan|producteur)\/[^/]+$/;

const balise = (selecteur: string, creer: () => HTMLElement) =>
  document.head.querySelector<HTMLElement>(selecteur) || document.head.appendChild(creer());

function poser(titre: string, description: string) {
  document.title = titre;
  document.querySelector('meta[name="description"]')?.setAttribute("content", description);
}

/** Titre de la page ouverte. La gestion d'un établissement garde son propre titre. */
export function useEntetePage(pathname: string) {
  useEffect(() => {
    const chemin = pathname.replace(/\/+$/, "") || "/";
    const publique = !!PAGES[chemin] || VITRINE.test(chemin);
    // Pages personnelles, gestions et adresses inconnues : pas dans les résultats de recherche
    document.querySelector('meta[name="robots"]')?.setAttribute("content", publique ? "index, follow" : "noindex");
    if (publique) {
      balise('link[rel="canonical"]', () => Object.assign(document.createElement("link"), { rel: "canonical" }))
        .setAttribute("href", SITE + chemin);
    } else document.head.querySelector('link[rel="canonical"]')?.remove();
    if (chemin.startsWith("/gestion-")) return;
    const [titre, description] = PAGES[chemin] || ["Moftal", DESCRIPTION_ACCUEIL];
    poser(titre, description);
  }, [pathname]);
}

/** Site d'un établissement : son nom dans le titre et les résultats de recherche. */
export function useEnteteEtablissement(nom?: string | null, description?: string | null) {
  useEffect(() => {
    if (!nom) return;
    const texte = String(description || "").replace(/\s+/g, " ").trim().slice(0, 155);
    poser(`${nom} — Moftal`, texte || `${nom} : présentation, services et demandes en ligne sur Moftal.`);
  }, [nom, description]);
}
