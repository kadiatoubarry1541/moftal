import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { config } from "../config/api";
import { useTraduction } from "../i18n/traduction";

/** Bouton des responsables (chef de famille, imam, chef de quartier) : présenter une personne à aider. */
export default function PresenterPersonne() {
  const { tr } = useTraduction();
  const [responsable, setResponsable] = useState(false);
  useEffect(() => {
    let actif = true;
    fetch(`${config.API_BASE_URL}/zakat/responsable/acces`, { headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } })
      .then((r) => r.json()).then((d) => { if (actif) setResponsable(d.responsable === true); })
      .catch(() => { /* le bouton reste caché ; la liste, elle, affiche l'erreur */ });
    return () => { actif = false; };
  }, []);
  if (!responsable) return null;
  return (
    <Link to="/personnes-a-aider" className="block bg-green-600 hover:bg-green-700 text-white font-semibold text-center rounded-xl px-4 py-3">
      🤲 {tr("Présenter une personne à aider")}
    </Link>
  );
}
