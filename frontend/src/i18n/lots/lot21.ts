import type { Lot } from "./type";
// Zakat : messages
// « texte français » → [anglais, arabe, mandingue, pular]
const lot: Lot = {
  "Erreur lors du chargement des formations": ["Could not load the training courses", "تعذر تحميل الدورات", "Karannu ma se ka na", "Janndeeji ɗin waawaali ardude"],
  "Erreur lors du chargement des stages": ["Could not load the internships", "تعذر تحميل التدريبات", "Sitazilu ma se ka na", "Sitaasuuji ɗin waawaali ardude"],
  "Erreur lors du chargement des cours": ["Could not load the courses", "تعذر تحميل الدروس", "Karannu ma se ka na", "Janndeeji ɗin waawaali ardude"],
  "Erreur lors du chargement des inscriptions": ["Could not load the registrations", "تعذر تحميل التسجيلات", "Tɔɔsɛbɛlu ma se ka na", "Winnditagol ngol waawaali ardude"],
  "Erreur lors du chargement des demandes de stage": ["Could not load the internship requests", "تعذر تحميل طلبات التدريب", "Sitazi ɲininilu ma se ka na", "Ɗaɓɓaaɗe sitaas waawaali ardude"],
  "Erreur lors du chargement du progrès": ["Could not load your progress", "تعذر تحميل التقدم", "I ka ɲɛtaa ma se ka na", "Yahugol maa yeeso waawaali ardude"],
  "Erreur lors du chargement des certificats": ["Could not load the certificates", "تعذر تحميل الشهادات", "Seereyasɛbɛlu ma se ka na", "Seedanteeji ɗin waawaali ardude"],
  "Vous avez rejoint la communauté !": ["You have joined the community!", "لقد انضممت إلى المجتمع!", "I donna jama la !", "A naatii e jamaa on !"],
  "Erreur lors de l'adhésion": ["Could not join", "فشل الانضمام", "Donni ma se ka kɛ", "Naatugol ngol gasaali"],
  "Inscription envoyée avec succès !": ["Registration sent!", "أُرسل التسجيل بنجاح!", "Tɔɔsɛbɛ cira !", "Winnditagol ngol neldaama !"],
  "Demande envoyée avec succès !": ["Request sent!", "أُرسل الطلب بنجاح!", "Ɲinini cira !", "Ɗaɓɓaande nden neldaama !"],
  "Erreur lors de l'envoi de la demande": ["Could not send the request", "تعذر إرسال الطلب", "Ɲinini ma se ka ci", "Ɗaɓɓaande nden waawaali neldeede"],
  "Erreur lors du calcul": ["Calculation failed", "فشل الحساب", "Jate ma se ka kɛ", "Hiisa kan gasaali"],
  "Gérer la liste": ["Manage the list", "إدارة القائمة", "Lisi ɲɛminɛ", "Ardo lisi on"],
  "Islam": ["Islam", "الإسلام", "Silamɛya", "Lislaamu"],
  "Communauté créée !": ["Community created!", "تم إنشاء المجتمع!", "Jama dilanna !", "Jamaa on sosaama !"],
};
export default lot;
