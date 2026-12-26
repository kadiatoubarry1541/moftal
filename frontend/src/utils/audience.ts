import { config } from "../config/api";

// Compte les pages vues, en totaux anonymes (voir backend/src/services/audience.js) :
// ni compte, ni NuméroH, ni identifiant d'appareil ne sont envoyés. L'appareil retient
// seulement la date de sa dernière visite, pour ne compter qu'un visiteur par jour.
const CLE = "audience-dernier-jour";
let derniere = "";

export function compterPage(chemin: string) {
  if (!import.meta.env.PROD || chemin === derniere || /^\/admin(\/|$)/.test(chemin)) return;
  derniere = chemin;
  let nouveau = false;
  try {
    const jour = new Date().toISOString().slice(0, 10);
    nouveau = localStorage.getItem(CLE) !== jour;
    if (nouveau) localStorage.setItem(CLE, jour);
  } catch { /* stockage fermé : la page est comptée, pas le visiteur */ }
  fetch(`${config.API_BASE_URL}/audience`, {
    method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ page: chemin, nouveau }),
  }).catch(() => { /* hors connexion : page non comptée */ });
}
