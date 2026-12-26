// Accord de la personne pour l'enregistrement anonymisé de sa visite (pages ouvertes,
// clics, erreurs), fait par un prestataire extérieur. Rien n'est chargé tant qu'elle
// n'a pas accepté ; refuser est aussi simple qu'accepter, et le choix se change à tout
// moment (page Politique de confidentialité). Préférence gardée sur l'appareil.
const CLE = "accord-mesures-v1";
export const EVENEMENT_ACCORD = "accord-mesures-change";
export type Accord = "oui" | "non" | null;

export function lireAccord(): Accord {
  try {
    const v = localStorage.getItem(CLE);
    return v === "oui" || v === "non" ? v : null;
  } catch { return null; }
}

export function choisirAccord(accord: "oui" | "non") {
  const avant = lireAccord();
  try { localStorage.setItem(CLE, accord); } catch { /* navigation privée : redemandé la prochaine fois */ }
  window.dispatchEvent(new Event(EVENEMENT_ACCORD));
  if (accord === "oui") demarrerSuiviSiAccord();
  // Accord retiré : le suivi déjà chargé ne s'arrête qu'en rechargeant la page
  else if (avant === "oui") window.location.reload();
}

type Requete = { body?: unknown; headers?: Record<string, unknown> };
type Suivi = { init: (application: string, reglages: object) => void };
let charge = false;

export function demarrerSuiviSiAccord() {
  if (charge || !import.meta.env.PROD || lireAccord() !== "oui") return;
  charge = true;
  const script = document.createElement("script");
  script.async = true;
  script.crossOrigin = "anonymous";
  script.src = "https://cdn.logr-in.com/LogRocket.min.js";
  script.onload = () => {
    const suivi = (window as unknown as { LogRocket?: Suivi }).LogRocket;
    // Aucun texte de l'écran, rien de ce que la personne tape, aucun contenu échangé
    // avec le serveur ni jeton de connexion : masqués avant tout envoi.
    const vider = (r: Requete) => {
      r.body = null;
      for (const nom of Object.keys(r.headers || {})) {
        if (/^(authorization|x-anti-robot)$/i.test(nom)) delete r.headers![nom];
      }
      return r;
    };
    suivi?.init("0vmbcf/moftal", {
      dom: { textSanitizer: true, inputSanitizer: true, imageSanitizer: true },
      network: { requestSanitizer: vider, responseSanitizer: vider },
      shouldCaptureIP: false,
    });
  };
  document.head.appendChild(script);
}
