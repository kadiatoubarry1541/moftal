import type { Lot } from "./type";
// Livraison gratuite (minimum) et paiement automatique après 3 jours
// « texte français » → [anglais, arabe, mandingue, pular] (vide : le français s'affiche)
const lot: Lot = {
  "Livraison gratuite dès {n} produits et {montant} d'achats.": ["Free delivery from {n} products and {montant} of purchases.", "توصيل مجاني ابتداءً من {n} منتجات ومشتريات بقيمة {montant}.", "", ""],
  "À partir de {montant} d'achats.": ["From {montant} of purchases.", "ابتداءً من مشتريات بقيمة {montant}.", "", ""],
  "Livraison gratuite": ["Free delivery", "توصيل مجاني", "", ""],
  "dès {n} produits et {montant} d'achats": ["from {n} products and {montant} of purchases", "ابتداءً من {n} منتجات ومشتريات بقيمة {montant}", "", ""],
  "dès {n} produits": ["from {n} products", "ابتداءً من {n} منتجات", "", ""],
  "Montant minimum des produits (GNF)": ["Minimum product amount (GNF)", "الحد الأدنى لقيمة المنتجات (GNF)", "", ""],
  "Laissez vide pour ne pas mettre de minimum.": ["Leave empty for no minimum.", "اتركه فارغًا لعدم وضع حد أدنى.", "", ""],
  "Payé automatiquement : aucun problème signalé en 3 jours.": ["Paid automatically: no problem reported in 3 days.", "دُفع تلقائيًا: لم يُبلَّغ عن أي مشكلة خلال 3 أيام.", "", ""],
  "L'argent du client est gardé par Moftal. Le professionnel est payé quand le client confirme par une courte vidéo, ou après 3 jours sans problème signalé.": ["The customer's money is kept by Moftal. The professional is paid when the customer confirms with a short video, or after 3 days with no problem reported.", "تحتفظ Moftal بأموال الزبون. يُدفع للمهني عندما يؤكد الزبون بفيديو قصير، أو بعد 3 أيام دون الإبلاغ عن مشكلة.", "", ""],
  "Moftal garde votre argent. Le vendeur est payé quand vous confirmez, ou 3 jours après la livraison si vous ne signalez aucun problème.": ["Moftal keeps your money. The seller is paid when you confirm, or 3 days after delivery if you report no problem.", "تحتفظ Moftal بأموالك. يُدفع للبائع عندما تؤكد، أو بعد 3 أيام من التوصيل إذا لم تبلّغ عن أي مشكلة.", "", ""],
};
export default lot;
