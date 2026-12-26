// Traductions des pages, rangées par lots : chaque fichier lotN.ts exporte
// { "texte français": [anglais, arabe, mandingue, pular] }.
import type { Lot } from "./type";

const modules = import.meta.glob<{ default: Lot }>("./lot*.ts", { eager: true });

/** « texte français » → traduction, pour une langue (0 anglais, 1 arabe, 2 mandingue, 3 pular). */
export function lotsDe(langue: 0 | 1 | 2 | 3): Record<string, string> {
  const dico: Record<string, string> = {};
  for (const m of Object.values(modules)) {
    for (const [fr, trad] of Object.entries(m.default)) if (trad[langue]) dico[fr] = trad[langue];
  }
  return dico;
}
