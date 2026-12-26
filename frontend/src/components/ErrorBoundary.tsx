import { Component, ErrorInfo, ReactNode } from "react";
import { notify } from "../utils/toast";
import { trHors } from "../i18n/traduction";
import { signalerErreur } from "../utils/signalerErreur";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  // L'erreur a-t-elle vraiment été enregistrée sur le serveur ?
  signalee: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, signalee: false };
  }

  static getDerivedStateFromError(): Partial<State> {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("🚨 Erreur capturée par ErrorBoundary:", error);
    console.error("📋 Détails de l'erreur:", errorInfo);
    console.error("📍 Stack trace:", error.stack);

    // Après un déploiement, le navigateur peut garder en mémoire une page qui
    // référence d'anciens fichiers (noms avec hash) qui n'existent plus sur le
    // serveur — ça donne "Failed to fetch dynamically imported module". Un
    // rechargement récupère la page à jour. main.tsx a le même filet pour les
    // rejets de promesse non gérés ; ce cas-ci passe par React (composant lazy
    // dans un Suspense), donc on le rattrape ici aussi — même clé de session
    // pour ne déclencher qu'un seul rechargement automatique au total.
    const isStaleChunkError =
      /Failed to fetch dynamically imported module|ChunkLoadError|Loading chunk/i.test(
        error.message || ""
      );
    if (isStaleChunkError) {
      const key = "chunk-reload-v1";
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, "1");
        window.location.reload();
        return;
      }
    }

    // Enregistrée dans le journal des erreurs (page Diagnostic de l'admin)
    signalerErreur({
      message: error.message || String(error),
      pile: `${error.stack || ""}\n--- composants ---${errorInfo.componentStack || ""}`,
    }).then((ok) => { if (ok) this.setState({ signalee: true }); });

    // Essayer d'afficher une notification (mais ne pas bloquer si ça échoue)
    try {
      notify.error(trHors("Une erreur inattendue s'est produite. Veuillez réessayer."));
    } catch (e) {
      console.error("Impossible d'afficher la notification:", e);
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, signalee: false });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      // Le détail technique va dans le journal des erreurs, jamais à l'écran
      return (
        <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 px-4">
          <div className="max-w-2xl w-full bg-white dark:bg-gray-800 rounded-xl shadow-lg p-8 text-center">
            <div className="text-6xl mb-4">⚠️</div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-2">
              {trHors("Oups ! Une erreur est survenue")}
            </h1>
            <p className="text-gray-600 dark:text-gray-400 mb-4">
              {this.state.signalee
                ? trHors("Nous nous excusons pour ce désagrément. L'erreur a été enregistrée et sera corrigée.")
                : trHors("Nous nous excusons pour ce désagrément.")}
            </p>

            {/* Boutons d'action */}
            <div className="flex gap-4 justify-center flex-wrap">
              <button
                onClick={this.handleReset}
                className="px-6 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg transition-colors font-medium"
              >
                🔄 {trHors("Réessayer")}
              </button>
              <button
                onClick={() => window.location.reload()}
                className="px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors font-medium"
              >
                🔃 {trHors("Recharger la page")}
              </button>
              <button
                onClick={() => (window.location.href = "/")}
                className="px-6 py-2 bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 rounded-lg transition-colors font-medium"
              >
                🏠 {trHors("Retour à l'accueil")}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

