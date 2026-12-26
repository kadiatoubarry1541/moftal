import { useTraduction } from "../i18n/traduction";
import { useState } from "react";
import { InfosMoftal } from "./InfosMoftal";

// Fenêtre « Aide » : monte du bas, avec les renseignements de Moftal (le pied de page,
// tel qu'il est). Utilisée dans le profil, Services et Échanges.
export function FenetreAide({ onClose }: { onClose: () => void }) {
  const { tr } = useTraduction()
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center" role="dialog" aria-modal="true" aria-label={tr("Aide")}>
      <div className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden />
      <div className="relative w-full max-w-2xl bg-gray-900 text-white rounded-t-2xl pt-3" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))' }}>
        <div className="flex items-center justify-between px-4 mb-2">
          <span className="font-extrabold text-base">{tr("❓ Aide")}</span>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr("Fermer")}
            className="w-8 h-8 rounded-full bg-gray-700 hover:bg-gray-600 flex items-center justify-center text-sm"
          >
            ✕
          </button>
        </div>
        <InfosMoftal />
      </div>
    </div>
  );
}

// Petit bouton « Aide » pour un en-tête sombre (Services, Échanges)
export function BoutonAide() {
  const { tr } = useTraduction()
  const [ouvert, setOuvert] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOuvert(true)}
        aria-label={tr("Aide")}
        className="flex-shrink-0 flex flex-col items-center justify-center gap-0.5 w-11 h-11 rounded-xl bg-white/10 hover:bg-white/20 text-white text-[10px] font-bold leading-none transition-colors"
      >
        <span aria-hidden="true" className="text-base leading-none">❓</span>
        {tr("Aide")}
      </button>
      {ouvert && <FenetreAide onClose={() => setOuvert(false)} />}
    </>
  );
}
