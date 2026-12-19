import { useEffect, useState } from "react";
import { config } from "../config/api";

/**
 * Une application (Moftal, ou l'app d'une gestion interne) ne s'installe qu'une
 * fois sur un appareil.
 *
 * - L'app installée, à chaque ouverture, se signale au serveur (enregistré en
 *   base) et le note sur l'appareil.
 * - Le site, ouvert dans le navigateur du même appareil, le demande avant de
 *   proposer l'installation : si l'app est déjà là, il dit « déjà installée ».
 *
 * La base est indispensable : l'app d'une gestion (gestions.moftal.com) et le
 * site (moftal.com), ou l'app et Safari sur iPhone, ne partagent pas la mémoire
 * du téléphone. On reconnaît le même appareil à son empreinte (écran, système,
 * langue, fuseau…), identique dans l'app et dans le navigateur.
 */

const VALIDITE_MS = 60 * 24 * 3600 * 1000; // sans ouverture depuis 60 jours : supprimée
const cleLocale = (app: string) => `appOuverte_${app}`;
const EVT = "moftal-installation";

function estEnModeApp() {
  return window.matchMedia("(display-mode: standalone)").matches || (window.navigator as { standalone?: boolean }).standalone === true;
}
function surDomaineGestions() { return window.location.hostname.startsWith("gestions."); }
function surSiteMoftal() { return /(^|\.)moftal\.com$/.test(window.location.hostname) && !surDomaineGestions(); }

/** Application à laquelle appartient la page : « moftal », « gestion:CODE » ou « pro:ID ». */
export function cleApp(pathname = window.location.pathname): string {
  const g = pathname.match(/^\/gestion-[^/]+\/([^/?#]+)/);
  if (g) return `gestion:${g[1]}`;
  const p = pathname.match(/^\/espace-pro\/([^/?#]+)/);
  if (p) return `pro:${p[1]}`;
  return "moftal";
}

export function plateforme(): "android" | "ios" | "ordinateur" | "autre" {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android/i.test(ua)) return "android";
  if (/Windows|Macintosh|Linux|CrOS/.test(ua)) return "ordinateur";
  return "autre";
}

/** Empreinte de l'appareil : la même dans l'app installée et dans le navigateur. */
export function empreinteAppareil(): string {
  const s = window.screen;
  const cote = [s.width, s.height].sort((a, b) => a - b).join("x");
  let fuseau = "";
  try { fuseau = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { /* */ }
  const brut = [plateforme(), cote, window.devicePixelRatio || 1, navigator.hardwareConcurrency || 0,
    navigator.maxTouchPoints || 0, (navigator.language || "").slice(0, 2), fuseau].join("|");
  // Petit hachage (FNV-1a) : on n'envoie pas ces détails en clair
  let h = 0x811c9dc5;
  for (let i = 0; i < brut.length; i++) { h ^= brut.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return `${plateforme()}-${(h >>> 0).toString(36)}-${cote}`;
}

const entetes = () => {
  const token = localStorage.getItem("token");
  return token ? { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } : null;
};

function noteLocale(app: string): boolean {
  try { return Date.now() - Number(localStorage.getItem(cleLocale(app)) || 0) < VALIDITE_MS; } catch { return false; }
}

/**
 * Quelle application installée tourne en ce moment ? null si l'on est dans le
 * navigateur (ou une gestion ouverte dans la fenêtre de l'app Moftal).
 */
function appEnCours(dansAppPlay: boolean): string | null {
  const app = cleApp();
  let depuisMoftal = false;
  try { depuisMoftal = sessionStorage.getItem("gestionOuverteDepuisMoftal") === "1"; } catch { /* */ }
  if (app === "moftal") {
    if (surDomaineGestions()) return null;
    return dansAppPlay || estEnModeApp() ? "moftal" : null;
  }
  // L'app d'une gestion ne s'installe que depuis gestions.moftal.com
  if (app.startsWith("gestion:") && surSiteMoftal()) return null;
  return estEnModeApp() && !depuisMoftal && !dansAppPlay ? app : null;
}

/** À appeler au démarrage : l'app installée se signale (appareil + base). */
export function signalerApplicationOuverte(dansAppPlay: boolean) {
  const app = appEnCours(dansAppPlay);
  if (!app) return;
  try {
    localStorage.setItem(cleLocale(app), String(Date.now()));
    // Notes déjà lues par les boutons d'installation de la gestion
    const code = app.split(":")[1];
    if (app.startsWith("gestion:")) localStorage.setItem(`gestionInstalled_${code}`, "1");
    if (app.startsWith("pro:")) localStorage.setItem(`proInstalled_${code}`, "1");
    if (app === "moftal") localStorage.setItem("mainAppInstalled", "1");
  } catch { /* */ }
  const h = entetes();
  if (!h || navigator.onLine === false) return;
  fetch(`${config.API_BASE_URL}/installations/lancement`, {
    method: "POST", headers: h,
    body: JSON.stringify({ app, appareil: empreinteAppareil(), plateforme: plateforme() }),
  }).catch(() => { /* sans connexion : signalé à la prochaine ouverture */ });
}

/** L'app est-elle déjà installée sur CET appareil ? (note locale, puis la base) */
export async function dejaInstallee(app: string): Promise<boolean> {
  if (noteLocale(app)) return true;
  const h = entetes();
  if (!h || navigator.onLine === false) return false;
  try {
    const q = new URLSearchParams({ app, appareil: empreinteAppareil() });
    const r = await fetch(`${config.API_BASE_URL}/installations?${q}`, { headers: h });
    const d = await r.json().catch((): null => null);
    return !!(r.ok && d?.success && d.installee);
  } catch { return false; }
}

/** La personne a supprimé l'app de cet appareil : on peut la réinstaller. */
export async function signalerRetiree(app: string): Promise<boolean> {
  try {
    localStorage.removeItem(cleLocale(app));
    const code = app.split(":")[1];
    if (app.startsWith("gestion:")) localStorage.removeItem(`gestionInstalled_${code}`);
    if (app.startsWith("pro:")) localStorage.removeItem(`proInstalled_${code}`);
    if (app === "moftal") localStorage.removeItem("mainAppInstalled");
  } catch { /* */ }
  window.dispatchEvent(new CustomEvent(EVT, { detail: { app, installee: false } }));
  const h = entetes();
  if (!h) return true;
  try {
    const r = await fetch(`${config.API_BASE_URL}/installations/retiree`, {
      method: "POST", headers: h, body: JSON.stringify({ app, appareil: empreinteAppareil() }),
    });
    return r.ok;
  } catch { return false; }
}

/** Installation acceptée ici même : notée tout de suite (avant la 1re ouverture). */
export function noterInstallee(app: string) {
  try { localStorage.setItem(cleLocale(app), String(Date.now())); } catch { /* */ }
  window.dispatchEvent(new CustomEvent(EVT, { detail: { app, installee: true } }));
}

/**
 * true = déjà installée sur cet appareil, false = non, null = vérification en cours.
 * Si le navigateur propose lui-même l'installation, c'est qu'elle n'est pas là
 * (supprimée depuis) : on l'efface alors de la base.
 */
export function useDejaInstallee(app: string | null): boolean | null {
  const [etat, setEtat] = useState<boolean | null>(() => (app && noteLocale(app) ? true : null));
  useEffect(() => {
    if (!app) { setEtat(false); return; }
    let fini = false;
    dejaInstallee(app).then((v) => { if (!fini) setEtat((e) => (e === false && !v ? false : v)); });
    const onEvt = (e: Event) => {
      const d = (e as CustomEvent<{ app: string; installee: boolean }>).detail;
      if (d?.app === app) setEtat(d.installee);
    };
    const onPrompt = () => {
      // Le navigateur propose d'installer l'app de CETTE page : elle n'est pas installée
      void signalerRetiree(app);
      setEtat(false);
    };
    window.addEventListener(EVT, onEvt);
    window.addEventListener("beforeinstallprompt", onPrompt);
    if ((app === "moftal" && window.__pwaInstallPrompt) || (app !== "moftal" && window.__pwaGestionPrompt)) onPrompt();
    return () => {
      fini = true;
      window.removeEventListener(EVT, onEvt);
      window.removeEventListener("beforeinstallprompt", onPrompt);
    };
  }, [app]);
  return etat;
}
