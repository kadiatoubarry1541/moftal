import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { PAGE_MAJ_PROFIL } from "../utils/profilPage";
import { useTraduction } from "../i18n/traduction";

// Compte créé avec seulement téléphone + mot de passe (identifiant provisoire
// « TMP-… ») : on rappelle de mettre le profil à jour, et quand le serveur
// refuse une action (code PROFILE_INCOMPLETE) on explique pourquoi.

function isProvisionalSession(): boolean {
  try {
    const s = JSON.parse(localStorage.getItem("session_user") || "null");
    const n = s?.numeroH || s?.userData?.numeroH;
    return typeof n === "string" && n.startsWith("TMP-");
  } catch {
    return false;
  }
}

let guardInstalled = false;
const listeners = new Set<(message: string) => void>();

function installGuard() {
  if (guardInstalled) return;
  guardInstalled = true;
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (...args: Parameters<typeof fetch>) => {
    const response = await originalFetch(...args);
    if (response.status === 403) {
      response.clone().json()
        .then((d: { code?: string; message?: string }) => { if (d?.code === "PROFILE_INCOMPLETE") listeners.forEach((l) => l(d.message)); })
        .catch(() => {});
    }
    return response;
  };
}

export default function ProfileCompletionPrompt() {
  const { pathname } = useLocation();
  const { tr } = useTraduction();
  const navigate = useNavigate();
  const [provisional, setProvisional] = useState(isProvisionalSession);
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(() => {
    try { return sessionStorage.getItem("profil-rappel-ferme") === "1"; } catch { return false; }
  });

  useEffect(() => { setProvisional(isProvisionalSession()); }, [pathname]);

  useEffect(() => {
    installGuard();
    const l = (msg: string) => setBlockedMessage(msg);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);

  const goComplete = () => { setBlockedMessage(null); navigate(PAGE_MAJ_PROFIL); };
  // Sur la page du profil, le formulaire est déjà là : pas de bannière par-dessus
  const onCompletePage = pathname.startsWith("/moi/profil");
  // Dans l'application d'un établissement (école, clinique…) ou l'Espace Pro : le pro
  // y travaille sans rappel Moftal par-dessus (le rappel cachait le bouton « Enregistrer »)
  const dansAppEtablissement = /^\/(gestion-[a-z0-9-]+|espace-pro)(\/|$)/.test(pathname);

  return (
    <>
      {/* Sur téléphone, le bouton passe sous le texte : à côté, il l'écrasait (un mot par ligne). */}
      {/* Rappel discret : sous les fenêtres du site (z-50), jamais par-dessus leurs boutons */}
      {provisional && !onCompletePage && !dansAppEtablissement && !dismissed && !blockedMessage && (
        <div role="status" style={{ position: "fixed", left: 12, right: 12, bottom: 64, zIndex: 49, maxWidth: 480, margin: "0 auto" }}
          className="flex flex-wrap sm:flex-nowrap items-start sm:items-center gap-x-3 gap-y-2 rounded-2xl bg-white border border-amber-200 shadow-lg px-4 py-3">
          <span className="text-2xl">👤</span>
          <div className="w-[calc(100%-5.75rem)] sm:w-auto sm:flex-1 min-w-0">
            <p className="text-sm font-bold text-gray-900">{tr("Mettez votre profil à jour")}</p>
            <p className="text-xs text-gray-500">{tr("1 minute pour recevoir votre NuméroH, tout débloquer et pouvoir récupérer votre compte (avec un email).")}</p>
          </div>
          <button type="button" onClick={goComplete}
            className="order-last sm:order-none flex-1 sm:flex-none px-3 py-2 rounded-xl text-xs font-bold text-white"
            style={{ background: "linear-gradient(135deg,#f59e0b,#ea580c)" }}>
            {tr("Mettre à jour")}
          </button>
          <button type="button" aria-label={tr("Plus tard")} onClick={() => { setDismissed(true); try { sessionStorage.setItem("profil-rappel-ferme", "1"); } catch { /* */ } }}
            className="flex-shrink-0 text-gray-500 sm:text-gray-400 text-xs sm:text-lg px-2 py-2 sm:p-1">
            {/* Téléphone : à gauche du bouton, car la bulle des messages cachait la croix */}
            <span className="sm:hidden">{tr("Plus tard")}</span><span className="hidden sm:inline">✕</span>
          </button>
        </div>
      )}

      {blockedMessage && (
        <div style={{ position: "fixed", inset: 0, zIndex: 99998, background: "rgba(15,23,42,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
          onClick={() => setBlockedMessage(null)}>
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full text-center shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="text-4xl">👤</div>
            <h2 className="mt-2 text-lg font-bold text-gray-900">{tr("Encore une petite étape")}</h2>
            <p className="mt-1 text-sm text-gray-600">{tr(blockedMessage)}</p>
            <button type="button" onClick={goComplete}
              className="mt-4 w-full py-3 rounded-xl font-bold text-white"
              style={{ background: "linear-gradient(135deg,#f59e0b,#ea580c)" }}>
              {tr("✏️ Mettre mon profil à jour")}
            </button>
            <button type="button" onClick={() => setBlockedMessage(null)} className="mt-2 text-sm text-gray-500">{tr("Plus tard")}</button>
          </div>
        </div>
      )}
    </>
  );
}
