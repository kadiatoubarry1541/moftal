import type { Lot } from "./type";
// Messagerie des professionnels, visiteurs sans compte
// « texte français » → [anglais, arabe, mandingue, pular] (vide : le français s'affiche)
const lot: Lot = {
  "Votre établissement : {nom}": ["Your business: {nom}", "مؤسستك: {nom}", "", ""],
  "Connectez-vous pour prendre rendez-vous": ["Log in to book an appointment", "سجّل الدخول لحجز موعد", "", ""],
  "L'établissement pourra vous répondre. Après la connexion, vous revenez ici.": ["The business will be able to reply to you. After logging in, you come back here.", "ستتمكن المؤسسة من الرد عليك. بعد تسجيل الدخول ستعود إلى هنا.", "", ""],
};
export default lot;
