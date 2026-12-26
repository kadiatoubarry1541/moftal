import type { Lot } from "./type";
// « texte français » → [anglais, arabe, mandingue, pular]
// Vie privée et mentions légales. Mandingue et pular vides = le français s'affiche,
// en attendant une traduction relue (textes juridiques).
const lot: Lot = {
  "Votre vie privée": ["Your privacy", "خصوصيتك", "", ""],
  "Refuser": ["Decline", "رفض", "", ""],
  "Accepter": ["Accept", "قبول", "", ""],
  "En savoir plus": ["Learn more", "معرفة المزيد", "", ""],
  "Pouvons-nous enregistrer les pages ouvertes et les clics, sans vos textes ni vos photos, pour corriger les problèmes du site ?": ["May we record the pages opened and clicks, without your texts or photos, to fix problems on the site?", "هل يمكننا تسجيل الصفحات المفتوحة والنقرات، دون نصوصك أو صورك، لإصلاح مشاكل الموقع؟", "", ""],
  "Votre choix : accepté": ["Your choice: accepted", "اختيارك: مقبول", "", ""],
  "Votre choix : refusé": ["Your choice: declined", "اختيارك: مرفوض", "", ""],
  "Vous n'avez pas encore choisi": ["You have not chosen yet", "لم تختر بعد", "", ""],
  "Mentions légales": ["Legal notice", "إشعار قانوني", "", ""],
  "Éditeur du site": ["Site publisher", "ناشر الموقع", "", ""],
  "Hébergement": ["Hosting", "الاستضافة", "", ""],
  "Contenus et propriété": ["Content and ownership", "المحتوى والملكية", "", ""],
  "Moftal est exploité par son fondateur, entrepreneur individuel enregistré en République de Guinée (RCCM Conakry), également responsable de la publication.": ["Moftal is operated by its founder, a sole trader registered in the Republic of Guinea (RCCM Conakry), who is also responsible for publication.", "يدير Moftal مؤسسه، وهو تاجر فردي مسجل في جمهورية غينيا (RCCM كوناكري)، وهو أيضًا المسؤول عن النشر.", "", ""],
  "E-mail :": ["Email:", "البريد الإلكتروني:", "", ""],
  "Téléphone :": ["Phone:", "الهاتف:", "", ""],
  "Le site, le serveur et la base de données sont hébergés hors de Guinée, par des hébergeurs professionnels. Leur nom et leur adresse sont donnés sur simple demande à support@moftal.com.": ["The site, the server and the database are hosted outside Guinea by professional hosting providers. Their names and addresses are given on request at support@moftal.com.", "يُستضاف الموقع والخادم وقاعدة البيانات خارج غينيا لدى مزودي استضافة محترفين. تُعطى أسماؤهم وعناوينهم عند الطلب عبر support@moftal.com.", "", ""],
  "Le nom, le logo et les pages de Moftal appartiennent à leur éditeur. Les textes, photos et vidéos publiés par les membres restent leur propriété.": ["The Moftal name, logo and pages belong to their publisher. Texts, photos and videos published by members remain their property.", "اسم Moftal وشعاره وصفحاته ملك لناشره. أما النصوص والصور ومقاطع الفيديو التي ينشرها الأعضاء فتبقى ملكًا لهم.", "", ""],
  "Pour signaler un contenu illégal ou qui vous porte atteinte, écrivez-nous : nous l'examinons et le retirons si nécessaire.": ["To report illegal or harmful content, write to us: we review it and remove it if necessary.", "للإبلاغ عن محتوى غير قانوني أو يضر بك، اكتب إلينا: سنراجعه ونحذفه عند الضرورة.", "", ""],
  "Vos droits et la façon dont vos données sont utilisées sont expliqués dans nos pages :": ["Your rights and how your data is used are explained on our pages:", "حقوقك وكيفية استخدام بياناتك موضحة في صفحاتنا:", "", ""],
  "Votre appareil garde votre session de connexion et vos préférences (langue, choix ci-dessous) : c'est nécessaire au fonctionnement. Aucune publicité ne vous suit.": ["Your device keeps your login session and your preferences (language, choice below): this is needed for the site to work. No advertising follows you.", "يحتفظ جهازك بجلسة الدخول وتفضيلاتك (اللغة والاختيار أدناه): هذا ضروري لعمل الموقع. لا توجد إعلانات تتتبعك.", "", ""],
  "Nous comptons les pages vues par jour, en totaux anonymes : aucun compte, aucune adresse et aucun appareil n'est enregistré. Notre hébergeur mesure aussi la vitesse des pages, sans cookie.": ["We count page views per day as anonymous totals: no account, address or device is recorded. Our host also measures page speed, without cookies.", "نحسب عدد الصفحات المعروضة يوميًا كمجاميع مجهولة: لا يُسجَّل أي حساب أو عنوان أو جهاز. كما يقيس مضيفنا سرعة الصفحات دون ملفات تعريف الارتباط.", "", ""],
  "Seulement si vous l'acceptez, un prestataire technique extérieur enregistre les pages ouvertes, les clics et les erreurs, pour corriger les problèmes du site. Les textes, les photos et tout ce que vous tapez sont masqués avant l'envoi.": ["Only if you accept, an outside technical provider records the pages opened, clicks and errors, to fix problems on the site. Texts, photos and everything you type are hidden before sending.", "فقط إذا وافقت، يسجل مزود تقني خارجي الصفحات المفتوحة والنقرات والأخطاء لإصلاح مشاكل الموقع. تُخفى النصوص والصور وكل ما تكتبه قبل الإرسال.", "", ""],
  " : vous pouvez voir vos données et les télécharger depuis la page « Identité »": [": you can see your data and download it from the “Identité” page", ": يمكنك رؤية بياناتك وتنزيلها من صفحة «Identité»", "", ""],
  "Moftal · Décembre 2026": ["Moftal · December 2026", "Moftal · ديسمبر 2026", "", ""],
  "Données personnelles": ["Personal data", "البيانات الشخصية", "", ""],
};
export default lot;
