import { useTraduction } from "../i18n/traduction";
import BoutonRetour from "../components/BoutonRetour";
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { config } from "../config/api";
import type { CompteProfessionnel } from "../types/pro";

const API = (config.API_BASE_URL || "").replace(/\/api\/?$/, "") || (import.meta.env.VITE_API_URL || "");

export default function MonEspacePro() {
  const { tr } = useTraduction();
  const navigate = useNavigate();
  const token = localStorage.getItem("token");

  useEffect(() => {
    if (!token) {
      navigate("/login", { replace: true });
      return;
    }

    fetch(`${API}/api/professionals/my-accounts`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((data) => {
        const accounts: CompteProfessionnel[] = data.accounts || [];

        const activeAccounts = accounts.filter(
          (a) => a.status === "approved" && a.subscriptionStatus === "active"
        );

        if (activeAccounts.length === 1) {
          // Formule complète → sa gestion interne ; formule Visibilité → ses rendez-vous
          navigate(activeAccounts[0].planType === "full"
            ? `/gestion-interne?tab=pro&ouvrir=${activeAccounts[0].id}`
            : `/espace-pro/${activeAccounts[0].id}`, { replace: true });
          return;
        }

        if (activeAccounts.length > 1 || accounts.length > 0) {
          navigate("/mes-comptes-pro", { replace: true });
          return;
        }

        navigate("/inscription-pro", { replace: true });
      })
      .catch(() => {
        navigate("/mes-comptes-pro", { replace: true });
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, []);

  return (
    <div className="relative min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
      <BoutonRetour vers="/compte" forme="sombre" className="absolute top-3 left-2" />
      <div className="flex flex-col items-center gap-3">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600" />
        <p className="text-gray-500 dark:text-gray-400 text-sm">
          {tr("Redirection vers votre espace professionnel...")}
        </p>
      </div>
    </div>
  );
}
