import type { Lot } from "./type";
// « texte français » → [anglais, arabe, mandingue, pular]
// Hors connexion et coordonnées du site
const lot: Lot = {
  "Enregistré sur l'appareil — sera envoyé dès le retour de la connexion": ["Saved on the device — will be sent as soon as the connection is back", "حُفظ على الجهاز — سيُرسل فور عودة الاتصال", "A marala minɛn kan — a bɛna ci ni siri seginna", "Danndaama e kaɓirgal — maa neldee nde jokkorgol artii"],
  "Pas de connexion — ces données n'ont pas encore été ouvertes sur cet appareil.": ["No connection — this data has not been opened on this device yet.", "لا يوجد اتصال — لم تُفتح هذه البيانات على هذا الجهاز بعد.", "Siri tɛ — nin kibaroyalu ma da nin minɛn kan fɔlɔ.", "Alaa jokkorgol — ɗee kabaaruuji udditaaka e ngal kaɓirgal tawo."],
  "Cette action a besoin d'une connexion internet.": ["This action needs an internet connection.", "يحتاج هذا الإجراء إلى اتصال بالإنترنت.", "Nin baara mago ye ɛntɛrinɛti siri la.", "Ndee golle no sokli jokkorgol internet."],
  "Fichier trop lourd pour être gardé sans connexion (30 Mo max.). Réessayez avec internet.": ["File too large to keep offline (30 MB max.). Try again with the internet.", "الملف كبير جداً لحفظه دون اتصال (30 ميغابايت كحد أقصى). أعد المحاولة مع الإنترنت.", "Fisiye ka girin kojugu ka mara siri tɛ tuma (30 Mo dan). A kɛ tuun ni ɛntɛrinɛti ye.", "Fiise no teddi no feewi fii danndeede tawa alaa jokkorgol (30 Mo ɓuri). Fuɗɗito e internet."],
  "Impossible de charger vos coordonnées.": ["Your contact details could not be loaded.", "تعذّر تحميل بيانات الاتصال الخاصة بك.", "Alu ka kibaro sirinɛnnu ma se ka doni.", "Kabaaruuji jokkorgol mon waawaa loowede."],
  "Rien n'a été publié. Réessayez.": ["Nothing was published. Try again.", "لم يُنشر أي شيء. أعد المحاولة.", "Foyi ma bɔ. A kɛ tuun.", "Alaa ko yaltinaa. Fuɗɗito."],
  "Pas de connexion : rien n'a été publié. Réessayez.": ["No connection: nothing was published. Try again.", "لا يوجد اتصال: لم يُنشر أي شيء. أعد المحاولة.", "Siri tɛ : foyi ma bɔ. A kɛ tuun.", "Alaa jokkorgol : alaa ko yaltinaa. Fuɗɗito."],
  "Retour à la gestion": ["Back to management", "العودة إلى الإدارة", "Segin ɲɛnabɔli la", "Rutto e jiiloondiral"],
  "Langue d'affichage sur cet appareil": ["Display language on this device", "لغة العرض على هذا الجهاز", "Kan mɛn di yira nin minɛn kan", "Ɗemngal hollirteengal e ngal kaɓirgal"],
  "⚙️ Paramètres": ["⚙️ Settings", "⚙️ الإعدادات", "⚙️ Paramɛtirilu", "⚙️ Teelte"],
};
export default lot;
