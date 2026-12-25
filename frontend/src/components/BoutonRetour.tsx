import { useNavigate } from "react-router-dom";
import { useI18n } from "../i18n/useI18n";

interface Props {
  /** Page ouverte s'il n'y a pas de page précédente (lien reçu, application rouverte ici) */
  secours?: string;
  /** Va toujours à cette page (ex. connexion : la page précédente y renverrait aussitôt) */
  vers?: string;
  /** fleche : « ‹ » blanche pour un en-tête coloré ; sombre : « ‹ » foncée pour un en-tête blanc ; bouton : « ← Retour » */
  forme?: "fleche" | "sombre" | "bouton";
  className?: string;
}

/** Bouton retour commun : page précédente, sinon la page de secours. */
export default function BoutonRetour({ secours = "/compte", vers, forme = "bouton", className = "" }: Props) {
  const navigate = useNavigate();
  const { t } = useI18n();

  const retour = () => {
    // idx : rang de la page dans l'historique de Moftal (0 = première page ouverte)
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (vers) navigate(vers);
    else if (idx > 0) navigate(-1);
    else navigate(secours, { replace: true });
  };

  if (forme === "bouton") {
    return (
      <button type="button" onClick={retour}
        className={`inline-flex items-center whitespace-nowrap flex-shrink-0 min-h-[44px] px-4 py-2 rounded-lg font-medium bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-200 transition-colors ${className}`}>
        {t("btn.back_arrow")}
      </button>
    );
  }
  return (
    <button type="button" onClick={retour} aria-label={t("btn.back")}
      className={`flex-shrink-0 w-11 h-11 flex items-center justify-center rounded-lg text-4xl font-bold leading-none transition-colors ${
        forme === "fleche" ? "text-white hover:bg-white/20" : "text-gray-800 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-gray-700"
      } ${className}`}>
      ‹
    </button>
  );
}
