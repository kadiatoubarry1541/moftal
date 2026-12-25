import { useCallback } from "react";
import { useI18n } from "./useI18n";

// Dictionnaires chargés seulement pour la langue choisie : en français (la
// plupart des visites), le téléphone ne télécharge plus aucune traduction.
const DICOS: Record<string, Record<string, string>> = {};
const enCours: Record<string, Promise<void>> = {};

/** Charge les traductions d'une langue (une seule fois). Rien à faire en français. */
export function chargerTraductions(lang: string): Promise<void> {
  if (lang === "fr" || DICOS[lang]) return Promise.resolve();
  const principal = lang === "ar" ? () => import("./ar-ecole") : lang === "en" ? () => import("./tr-en")
    : lang === "man" ? () => import("./tr-man") : lang === "pul" ? () => import("./tr-pul") : null;
  if (!principal) return Promise.resolve();
  enCours[lang] ??= Promise.all([principal(), import("./lots")])
    .then(([dico, { LOTS }]) => { DICOS[lang] = { ...LOTS[lang], ...dico.default }; })
    .catch((e) => { delete enCours[lang]; throw e; });
  return enCours[lang];
}

// Traduction des textes tr("…") : pages de l'école, gestions, sites des pros,
// installation, hors connexion. La clé est le texte français lui-même : sans
// traduction connue, le français s'affiche tel quel (jamais une clé technique).
// Variables : tr("Supprimer {nom} ?", { nom }) — les {…} sont gardées dans la traduction.
export type Tr = (fr: string, vars?: Record<string, string | number | null | undefined>) => string;

function remplir(texte: string, vars?: Record<string, string | number | null | undefined>) {
  if (!vars) return texte;
  return texte.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k] ?? "") : m));
}

export function traduire(lang: string, fr: string, vars?: Record<string, string | number | null | undefined>) {
  // Anglais, arabe, mandingue et pular : traduction complète. Sans traduction connue, le français s'affiche.
  const dico = DICOS[lang];
  // Champ vide venu de la base (tr(eleve.niveau)) : rien à traduire. Avant, la page
  // entière plantait dans toutes les langues sauf le français.
  if (fr == null) return "";
  const base = dico ? (dico[fr] ?? dico[fr.trim()] ?? fr) : fr;
  return remplir(base, vars);
}

/** Langue choisie hors React (impression, messages…). */
export function langueCourante(): string {
  try { return localStorage.getItem("lang") || "fr"; } catch { return "fr"; }
}

/** tr() hors React : utilise la langue enregistrée. */
export const trHors: Tr = (fr, vars) => traduire(langueCourante(), fr, vars);

export function useTraduction() {
  const { lang, setLang, t } = useI18n();
  // « t » change quand un dictionnaire vient d'arriver : les textes se remettent à jour
  // eslint-disable-next-line react-hooks/exhaustive-deps -- « t » voulu, voir ci-dessus
  const tr: Tr = useCallback((fr, vars) => traduire(lang, fr, vars), [lang, t]);
  const isAr = lang === "ar";
  // Dates et nombres : chiffres latins (0-9) même en arabe, comme sur les documents guinéens
  const locale = isAr ? "ar-u-nu-latn" : lang === "en" ? "en-GB" : "fr-FR";
  // Même disposition dans toutes les langues : la page n'est jamais retournée (voir I18nProvider)
  return { tr, lang, setLang, isAr, dir: "ltr" as "rtl" | "ltr", locale };
}
