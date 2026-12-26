import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { choisirAccord, EVENEMENT_ACCORD, lireAccord, type Accord } from "../utils/consentement";
import { useTraduction } from "../i18n/traduction";

function useAccord(): Accord {
  const [accord, setAccord] = useState<Accord>(lireAccord);
  useEffect(() => {
    const relire = () => setAccord(lireAccord());
    window.addEventListener(EVENEMENT_ACCORD, relire);
    return () => window.removeEventListener(EVENEMENT_ACCORD, relire);
  }, []);
  return accord;
}

const BOUTON = "flex-1 min-h-[44px] px-4 rounded-xl text-sm font-bold border-2 border-emerald-700";

function Choix() {
  const { tr } = useTraduction();
  return (
    <div className="flex gap-2">
      <button type="button" onClick={() => choisirAccord("non")} className={`${BOUTON} bg-white text-emerald-800`}>{tr("Refuser")}</button>
      <button type="button" onClick={() => choisirAccord("oui")} className={`${BOUTON} bg-emerald-700 text-white`}>{tr("Accepter")}</button>
    </div>
  );
}

/** Question posée une seule fois, en bas de l'écran. Moftal marche pareil sans répondre. */
export function BandeauAccord() {
  const { tr } = useTraduction();
  if (useAccord()) return null;
  return (
    <section aria-label={tr("Votre vie privée")} className="fixed inset-x-0 bottom-0 z-[9000] p-3 pointer-events-none" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom, 0px))" }}>
      <div className="pointer-events-auto mx-auto max-w-md rounded-2xl bg-white border border-gray-200 shadow-xl p-4">
        <p className="text-sm text-gray-700 leading-snug mb-3">
          {tr("Pouvons-nous enregistrer les pages ouvertes et les clics, sans vos textes ni vos photos, pour corriger les problèmes du site ?")}{" "}
          <Link to="/politique-confidentialite" className="underline text-emerald-800">{tr("En savoir plus")}</Link>
        </p>
        <Choix />
      </div>
    </section>
  );
}

/** Pour changer d'avis (page Politique de confidentialité). */
export function ReglageAccord() {
  const { tr } = useTraduction();
  const accord = useAccord();
  return (
    <div className="mt-3 rounded-xl border border-gray-200 p-3">
      <p className="text-sm font-semibold text-gray-800 mb-2">
        {accord === "oui" ? tr("Votre choix : accepté") : accord === "non" ? tr("Votre choix : refusé") : tr("Vous n'avez pas encore choisi")}
      </p>
      <Choix />
    </div>
  );
}
