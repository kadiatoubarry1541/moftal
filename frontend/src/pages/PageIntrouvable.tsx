import { Link } from "react-router-dom";
import { useTraduction } from "../i18n/traduction";

/** Adresse qui n'existe pas (lien mal copié, page retirée). */
export default function PageIntrouvable() {
  const { tr } = useTraduction();
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-16 bg-stone-50">
      <p className="text-6xl font-black" style={{ color: "#22a722" }}>404</p>
      <h1 className="mt-3 text-xl font-bold text-gray-900">{tr("Page introuvable")}</h1>
      <p className="mt-2 text-sm text-gray-600 max-w-sm">{tr("Cette page n'existe pas ou n'existe plus. Vérifiez l'adresse, ou repartez de l'accueil.")}</p>
      <div className="mt-6 flex flex-col gap-3 w-full max-w-xs">
        <Link to="/" className="py-3 rounded-xl font-bold text-white" style={{ background: "#22a722" }}>{tr("Retour à l'accueil")}</Link>
        <Link to="/services" className="py-3 rounded-xl font-bold border border-gray-300 text-gray-800 bg-white">{tr("Voir les services")}</Link>
      </div>
    </div>
  );
}
