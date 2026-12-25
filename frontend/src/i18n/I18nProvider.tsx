import React, { useCallback, useMemo, useState, useEffect, useRef } from "react";
import { LANG_LABELS, type LangCode } from "./strings";
import frStrings from "./langs/fr";
import { I18nContext } from "./I18nContext";
import { chargerTraductions } from "./traduction";

async function loadStrings(lang: LangCode): Promise<Record<string, string>> {
  if (lang === 'fr') return frStrings;
  await chargerTraductions(lang);
  switch (lang) {
    case 'en': return (await import('./langs/en')).default;
    case 'ar': return (await import('./langs/ar')).default;
    case 'man': return (await import('./langs/man')).default;
    case 'pul': return (await import('./langs/pul')).default;
    default: return frStrings;
  }
}

// Un seul design quelle que soit la langue : la page n'est jamais retournée en
// miroir (dir reste « ltr »). Chaque paragraphe en arabe s'écrit et s'aligne de
// droite à gauche tout seul (index.css, unicode-bidi: plaintext) ; menus,
// boutons et cartes restent à la même place dans les 5 langues.
const CODE_HTML: Record<LangCode, string> = { fr: 'fr', en: 'en', ar: 'ar', man: 'man', pul: 'ff' };
function appliquerLangue(l: LangCode) {
  const html = document.documentElement;
  html.dir = 'ltr';
  html.lang = CODE_HTML[l] || 'fr';
  html.dataset.langue = l;
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const stored = (localStorage.getItem("lang") as LangCode) || "fr";
  const [lang, setLangState] = useState<LangCode>(stored);
  const [dict, setDict] = useState<Record<string, string>>(frStrings);

  useEffect(() => {
    if (stored !== 'fr') {
      // Connexion coupée : le français reste affiché
      loadStrings(stored).then(setDict).catch(() => {});
    }
    appliquerLangue(stored);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, []);

  const demande = useRef(stored);
  const setLang = useCallback((l: LangCode) => {
    demande.current = l;
    localStorage.setItem("lang", l);
    // Les textes d'abord, puis l'affichage : la page change de langue d'un seul coup
    Promise.all([chargerTraductions(l), loadStrings(l).catch(() => frStrings)]).then(([, textes]) => {
      if (demande.current !== l) return; // une autre langue a été choisie entre-temps
      setDict(textes);
      setLangState(l);
      appliquerLangue(l);
    });
  }, []);

  const t = useCallback(
    (key: string) => dict[key] ?? frStrings[key] ?? key,
    [dict],
  );

  const value = useMemo(
    () => ({ lang, setLang, t, labels: LANG_LABELS }),
    [lang, setLang, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
