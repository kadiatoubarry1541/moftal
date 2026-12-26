import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTraduction } from "../i18n/traduction";
import { choisirAccordSuivi, lireAccordSuivi } from "../utils/accordSuivi";

/** « Acceptez-vous le suivi des visites ? » — demandé une seule fois par appareil. */
export default function DemandeAccordSuivi({ avecBarre }: { avecBarre: boolean }) {
  const { tr } = useTraduction();
  const [repondu, setRepondu] = useState(() => lireAccordSuivi() !== null);
  useEffect(() => {
    const suivre = () => setRepondu(true);
    window.addEventListener("accord-suivi", suivre);
    return () => window.removeEventListener("accord-suivi", suivre);
  }, []);
  if (repondu) return null;
  return (
    <div role="region" aria-label={tr("Suivi des visites")}
      style={{ position: "fixed", left: 10, right: 10, bottom: `calc(${avecBarre ? 64 : 8}px + env(safe-area-inset-bottom, 0px))`, zIndex: 49, maxWidth: 480, margin: "0 auto" }}
      className="rounded-2xl bg-white border border-gray-200 shadow-lg px-4 py-3">
      <p className="text-xs text-gray-700 leading-snug">
        <b>{tr("Acceptez-vous le suivi des visites ?")}</b>{" "}
        {tr("Il nous aide à corriger les erreurs. Vos textes et vos photos ne sont jamais enregistrés.")}{" "}
        <Link to="/politique-confidentialite" className="underline text-gray-600">{tr("En savoir plus")}</Link>
      </p>
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={() => choisirAccordSuivi("non")}
          className="flex-1 min-h-[40px] rounded-xl text-sm font-bold border border-gray-300 bg-white text-gray-800">{tr("Refuser")}</button>
        <button type="button" onClick={() => choisirAccordSuivi("oui")}
          className="flex-1 min-h-[40px] rounded-xl text-sm font-bold border border-gray-300 bg-white text-gray-800">{tr("Accepter")}</button>
      </div>
    </div>
  );
}
