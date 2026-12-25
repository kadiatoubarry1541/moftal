import { useCallback } from "react";
import { useI18n } from "./useI18n";

// Traduction des textes tr("…") : pages de l'école, gestions, sites des pros,
// installation, hors connexion. La clé est le texte français lui-même : sans
// traduction connue, le français s'affiche tel quel (jamais une clé technique).
// Variables : tr("Supprimer {nom} ?", { nom }) — les {…} sont gardées dans la traduction.
export type Tr = (fr: string, vars?: Record<string, string | number | null | undefined>) => string;

// Une langue n'est téléchargée que par ceux qui la choisissent : le français (la
// langue des textes eux-mêmes) n'a rien à charger, la page s'ouvre plus vite.
const DICOS: Record<string, Record<string, string>> = {};
const FICHIERS: Record<string, () => Promise<{ default: Record<string, string> }>> = {
  en: () => import("./dicos/en"),
  ar: () => import("./dicos/ar"),
  man: () => import("./dicos/man"),
  pul: () => import("./dicos/pul"),
};

/** À attendre avant d'afficher une langue. Sans réseau : le français reste affiché. */
export async function chargerTraductions(lang: string): Promise<void> {
  if (DICOS[lang] || !FICHIERS[lang]) return;
  try { DICOS[lang] = (await FICHIERS[lang]()).default; } catch { /* on réessaiera au prochain choix */ }
}

function remplir(texte: string, vars?: Record<string, string | number | null | undefined>) {
  if (!vars) return texte;
  return texte.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k] ?? "") : m));
}

export function traduire(lang: string, fr: string, vars?: Record<string, string | number | null | undefined>) {
  // Champ vide venu de la base : rien à traduire (sinon la page entière plantait)
  if (fr == null) return "";
  // Sans traduction connue, le français s'affiche
  const dico = DICOS[lang];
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
