import { useEffect, useState } from "react";
import { useTraduction } from "../i18n/traduction";
import { choisirAccordSuivi, lireAccordSuivi } from "../utils/accordSuivi";

/** Changer d'avis à tout moment sur le suivi des visites (page Confidentialité). */
export default function ChoixSuivi() {
  const { tr } = useTraduction();
  const [choix, setChoix] = useState(lireAccordSuivi);
  useEffect(() => {
    const suivre = () => setChoix(lireAccordSuivi());
    window.addEventListener("accord-suivi", suivre);
    return () => window.removeEventListener("accord-suivi", suivre);
  }, []);
  const accepte = choix === "oui";
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <span className="text-sm font-semibold text-gray-800">{accepte ? tr("Suivi des visites : accepté") : tr("Suivi des visites : refusé")}</span>
      <button type="button" onClick={() => choisirAccordSuivi(accepte ? "non" : "oui")}
        className="min-h-[40px] px-4 rounded-xl text-sm font-bold border border-gray-300 bg-white text-gray-800">
        {accepte ? tr("Refuser le suivi") : tr("Accepter le suivi")}
      </button>
    </div>
  );
}
