import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./index.css";
import "./styles/globals.css";
import "./styles/pro-mobile.css";
import App from "./App.tsx";
import { I18nProvider } from "./i18n/I18nProvider";
import { chargerTraductions, langueCourante } from "./i18n/traduction";
import { ThemeProvider } from "./contexts/ThemeContext";
import { ErrorBoundary } from "./components/ErrorBoundary";
import PWAUpdatePrompt from "./components/PWAUpdatePrompt";
import { installOfflineSync } from "./utils/offlineSync";
import { installerLimiteDureesMedias } from "./utils/dureesMedias";
import { echangerCodeOuverture } from "./utils/codeOuverture";
import { noterLancementApp, appPlayInstallee, estDansAppPlay } from "./utils/appMoftalInstallee";
import { signalerApplicationOuverte } from "./utils/applicationInstallee";
import { signalerErreur, erreurSansImportance } from "./utils/signalerErreur";
import { demarrerSuiviSiAccord } from "./utils/consentement";

// Supprimer les anciennes données de test qui stockaient des mots de passe en clair
const keysToClean = [
  'dernier_vivant', 'vivant_written', 'vivant_video',
  'compte_test_G0C0P0R0E0F0_0', 'compte_test_G96C1P2R3E2F1_4',
  'compte_test_G96C1P2R3E2F1_5', 'compte_test_G96C1P2R3E2F1_6',
];
keysToClean.forEach(key => {
  const val = localStorage.getItem(key);
  if (val) {
    try {
      const data = JSON.parse(val);
      // Supprimer uniquement si c'était un compte de test avec mot de passe en clair
      if (data.password) localStorage.removeItem(key);
    } catch { localStorage.removeItem(key); }
  }
});

// Ancien compte administrateur (G0…), redevenu simple utilisateur : si son
// ancien rôle « admin » est encore enregistré sur ce téléphone, on le retire
// (plus de couronne ni de boutons d'administration, même avant de se reconnecter).
try {
  const brut = localStorage.getItem('session_user');
  if (brut) {
    const session = JSON.parse(brut);
    const u = session?.userData || session;
    if (u && String(u.numeroH || '').trim().replace(/\s+/g, ' ') === 'G0C0P0R0E0F0 0' && (u.role !== 'user' || u.isAdmin)) {
      u.role = 'user';
      u.isAdmin = false;
      localStorage.setItem('session_user', JSON.stringify(session));
    }
  }
} catch { /* session illisible : laissée telle quelle */ }

const basename = '';

// Sur gestions.moftal.com : récupérer la session transmise par Moftal.
// Moftal passe un code à usage unique (« _c ») échangé contre la session — la
// session elle-même n'est jamais dans l'adresse. « _t »/« _s » restent lus pour
// les anciens liens, puis retirés de l'adresse.
async function preparerSessionGestion() {
  if (window.location.hostname !== 'gestions.moftal.com') return;
  const _p = new URLSearchParams(window.location.search);
  const _c = _p.get('_c');
  const _t = _p.get('_t');
  const _s = _p.get('_s');
  // Arrivée par un lien de Moftal (et non par l'icône de l'app de la gestion) :
  // on le note pour ne jamais afficher « Application installée » dans ce cas.
  if (_c || _t || _s) sessionStorage.setItem('gestionOuverteDepuisMoftal', '1');
  if (_t) localStorage.setItem('token', decodeURIComponent(_t));
  if (_s) localStorage.setItem('session_user', decodeURIComponent(_s));
  if (_c || _t || _s) {
    _p.delete('_c'); _p.delete('_t'); _p.delete('_s');
    const clean = window.location.pathname + (_p.toString() ? '?' + _p.toString() : '');
    window.history.replaceState({}, '', clean);
  }
  // Code refusé ou expiré : on n'ouvre jamais la gestion avec une ancienne
  // session restée sur l'appareil (elle pourrait être celle d'un autre compte)
  if (_c && !(await echangerCodeOuverture(_c))) {
    localStorage.removeItem('token');
    localStorage.removeItem('session_user');
  }
  // Pas encore connecté (lien de l'application reçu par un employé…) : on se
  // connecte ici même, puis on revient sur la gestion. (Avant : renvoi vers
  // moftal.com, d'où la session ne revenait jamais sur ce domaine.)
  if (!localStorage.getItem('token') && !/^\/(login|login-membre|inscription|mot-de-passe|conditions)/.test(window.location.pathname)) {
    window.location.replace(`/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }
}

// Recharge automatique si un chunk JS est introuvable après un nouveau déploiement
window.addEventListener('unhandledrejection', (event) => {
  const msg = (event.reason as Error)?.message || '';
  const isChunkError =
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('ChunkLoadError') ||
    msg.includes('Loading chunk');
  if (isChunkError) {
    const key = 'chunk-reload-v1';
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, '1');
      window.location.reload();
    }
    return;
  }
  // Autre erreur oubliée : signalée au journal des erreurs (page Diagnostic de l'admin)
  if (msg && !erreurSansImportance(msg)) {
    signalerErreur({ message: msg, pile: (event.reason as Error)?.stack || null });
  }
});

// Erreur de script dans une page : signalée aussi
window.addEventListener('error', (event) => {
  const msg = event.message || '';
  if (msg && !erreurSansImportance(msg)) {
    signalerErreur({ message: msg, pile: event.error?.stack || `${event.filename}:${event.lineno}:${event.colno}` });
  }
});

// Moftal installée depuis le Play Store ou depuis le site : noté pour ne jamais
// proposer d'installer une deuxième fois la même application sur ce téléphone.
noterLancementApp();

// Swapper le manifest AVANT que React monte — Chrome doit voir le bon manifest dès le chargement
// pour déclencher beforeinstallprompt avec la bonne identité (app principale OU gestion spécifique)
const _manifestLink = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
const _pathname = window.location.pathname;

const _proPathMatch = _pathname.match(/^\/espace-pro\/([^/]+)/);
const _gestionMatch = _pathname.match(/^(\/gestion-[^/]+\/([^/]+))/);

const _pageOrigin = encodeURIComponent(window.location.origin);

const _host = window.location.hostname;
if (_gestionMatch && _manifestLink && /(^|\.)moftal\.com$/.test(_host) && !_host.startsWith('gestions.')) {
  // Gestion ouverte sur moftal.com : son app ne s'installe que depuis
  // gestions.moftal.com (sinon deux applications pour la même gestion).
  _manifestLink.remove();
} else if (_proPathMatch && _manifestLink) {
  // EspacePro (/espace-pro/:id) → manifest same-origin via proxy /api/
  _manifestLink.setAttribute('href', `/api/professionals/pro-manifest/${_proPathMatch[1]}?origin=${_pageOrigin}`);
} else if (_gestionMatch && _manifestLink) {
  // Pages Gestion (/gestion-clinique/:code etc.) → manifest same-origin via proxy /api/
  // Toujours la racine de la gestion : une seule identité d'application par établissement
  const _encodedStart = encodeURIComponent(_gestionMatch[1]);
  _manifestLink.setAttribute('href', `/api/professionals/pro-manifest/by-tenant/${_gestionMatch[2]}?startUrl=${_encodedStart}&origin=${_pageOrigin}`);
} else if (_manifestLink && window.location.hostname.startsWith('gestions.')) {
  // gestions.moftal.com hors d'une gestion (connexion…) : aucune application à
  // installer ici. Sinon le téléphone pouvait y installer un deuxième « Moftal ».
  _manifestLink.remove();
}

// Capturer le prompt d'installation PWA le plus tôt possible (avant montage React)
// __pwaInstallPrompt = prompt de l'app principale (scope /)
// __pwaGestionPrompt = prompt de la gestion interne (scope spécifique)
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  const isGestionPage = _gestionMatch || _proPathMatch;
  if (isGestionPage) {
    window.__pwaGestionPrompt = e;
  } else if (!appPlayInstallee()) {
    // App du Play Store déjà sur ce téléphone : pas de deuxième installation
    window.__pwaInstallPrompt = e;
  }
  window.dispatchEvent(new CustomEvent('pwa-prompt-ready'));
});

function initAndRender() {
  demarrerSuiviSiAccord();
  // App installée ouverte : notée en base pour cet appareil, pour que le site
  // dise ensuite « déjà installée » au lieu de proposer une 2e installation.
  signalerApplicationOuverte(estDansAppPlay());
  // Santé & Éducation : données gardées sur l'appareil + envoi différé hors connexion
  installOfflineSync();
  // Vidéos 1 min max, audios 5 s max — vérifié pour tous les champs fichier
  installerLimiteDureesMedias();

  if ('serviceWorker' in navigator) {
    // En développement : enregistrement manuel (VitePWA désactivé en dev)
    // En production : VitePWA enregistre automatiquement son SW workbox
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter basename={basename}>
        <ThemeProvider>
          <I18nProvider>
            <App />
            <PWAUpdatePrompt />
          </I18nProvider>
        </ThemeProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
  );
}

// Autre langue que le français : ses textes d'abord (3 s au plus, sinon le site
// s'affiche en français et se traduit dès qu'ils arrivent)
const traductionsPretes = Promise.race([
  chargerTraductions(langueCourante()).catch(() => {}),
  new Promise((fini) => setTimeout(fini, 3000)),
]);
void Promise.allSettled([preparerSessionGestion(), traductionsPretes]).then(initAndRender);
