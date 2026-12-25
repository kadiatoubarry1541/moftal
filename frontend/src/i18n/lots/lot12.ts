import type { Lot } from "./type";
// « texte français » → [anglais, arabe, mandingue, pular]
// Listes réservées aux personnes connectées
const lot: Lot = {
  "Connectez-vous pour voir cette liste.": ["Sign in to see this list.", "سجّلوا الدخول لرؤية هذه القائمة.", "Sigin ka lisi in ye.", "Ceŋo ngam yiyde ndee doggol."],
  "Événements et annonces": ["Events and announcements", "الفعاليات والإعلانات", "Kow ni kunnafoniw", "Kewuuji e kabaruuji"],
  "Urgent": ["Urgent", "عاجل", "Teliya", "Heñoraangal"],
  "{n} places": ["{n} places", "{n} مقعدًا", "Yɔrɔ {n}", "Joɗorɗe {n}"],
};
export default lot;
