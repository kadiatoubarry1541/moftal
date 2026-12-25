import { useNavigate } from "react-router-dom";
import { useTraduction } from "../i18n/traduction";
import { cheminConnexion } from "../utils/connexionRetour";

/** Visiteur non connecté : la liste demande un compte. Jamais « aucun résultat » à la place. */
export default function InvitationConnexion({ className = "" }: { className?: string }) {
  const navigate = useNavigate();
  const { tr } = useTraduction();
  return (
    <div className={`rounded-xl border border-gray-200 bg-gray-50 p-6 text-center ${className}`}>
      <p className="text-gray-600 mb-4">{tr("Connectez-vous pour voir cette liste.")}</p>
      <button type="button" onClick={() => navigate(cheminConnexion())} className="min-h-[44px] px-6 py-2 rounded-lg bg-green-700 hover:bg-green-800 text-white font-medium">
        {tr("Se connecter")}
      </button>
    </div>
  );
}
