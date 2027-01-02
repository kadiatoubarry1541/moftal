import type { Lot } from "./type";

// Suivi des visites, page introuvable, politique de confidentialité (décembre 2026).
// Mandingue et pular laissés vides : le français s'affiche en attendant une traduction
// relue (texte sur la vie privée : une erreur de sens y serait grave).
const lot: Lot = {
  "Suivi des visites": ["Visit tracking", "تتبّع الزيارات", "", ""],
  "Acceptez-vous le suivi des visites ?": ["Do you accept visit tracking?", "هل تقبل تتبّع الزيارات؟", "", ""],
  "Il nous aide à corriger les erreurs. Vos textes et vos photos ne sont jamais enregistrés.": ["It helps us fix errors. Your texts and photos are never recorded.", "يساعدنا على إصلاح الأخطاء. لا تُسجَّل نصوصك ولا صورك أبدًا.", "", ""],
  "En savoir plus": ["Learn more", "معرفة المزيد", "", ""],
  "Suivi des visites : accepté": ["Visit tracking: accepted", "تتبّع الزيارات: مقبول", "", ""],
  "Suivi des visites : refusé": ["Visit tracking: declined", "تتبّع الزيارات: مرفوض", "", ""],
  "Refuser le suivi": ["Decline tracking", "رفض التتبّع", "", ""],
  "Accepter le suivi": ["Accept tracking", "قبول التتبّع", "", ""],
  "Page introuvable": ["Page not found", "الصفحة غير موجودة", "", ""],
  "Cette page n'existe pas ou n'existe plus. Vérifiez l'adresse, ou repartez de l'accueil.": ["This page does not exist or no longer exists. Check the address, or start again from the home page.", "هذه الصفحة غير موجودة أو لم تعد موجودة. تحقّق من العنوان أو ابدأ من الصفحة الرئيسية.", "", ""],
  "Voir les services": ["See the services", "عرض الخدمات", "", ""],
  "Numéro de téléphone invalide.": ["Invalid phone number.", "رقم الهاتف غير صالح.", "", ""],
  "Date invalide.": ["Invalid date.", "تاريخ غير صالح.", "", ""],
  "Date de naissance invalide.": ["Invalid date of birth.", "تاريخ الميلاد غير صالح.", "", ""],
  "Trop d'envois en peu de temps. Réessayez dans quelques minutes.": ["Too many submissions in a short time. Try again in a few minutes.", "عمليات إرسال كثيرة في وقت قصير. أعد المحاولة بعد بضع دقائق.", "", ""],
  "Moftal · Janvier 2027": ["Moftal · January 2027", "Moftal · يناير 2027", "", ""],
  "Contact : téléphone et adresse email (pour la connexion et les notifications)": ["Contact: phone and email address (for sign-in and notifications)", "التواصل: الهاتف والبريد الإلكتروني (لتسجيل الدخول والإشعارات)", "", ""],
  "Localisation : ville et pays ; position du téléphone seulement si vous l'autorisez (professionnels proches, itinéraire)": ["Location: city and country; phone position only if you allow it (nearby professionals, directions)", "الموقع: المدينة والبلد؛ وموقع الهاتف فقط إذا سمحت بذلك (المهنيون القريبون، المسار)", "", ""],
  "Santé : vos rendez-vous et le dossier tenu par la clinique où vous êtes suivi": ["Health: your appointments and the file kept by the clinic that treats you", "الصحة: مواعيدك والملف الذي تحتفظ به العيادة التي تتابعك", "", ""],
  "Établissements : ce que votre école, clinique ou commerce enregistre sur vous dans sa gestion": ["Establishments: what your school, clinic or shop records about you in its management", "المؤسسات: ما تسجّله مدرستك أو عيادتك أو متجرك عنك في إدارته", "", ""],
  "Paiements : montant, date et numéro utilisé ; jamais votre code secret": ["Payments: amount, date and number used; never your secret code", "المدفوعات: المبلغ والتاريخ والرقم المستخدم؛ وليس رمزك السري أبدًا", "", ""],
  "Messages : vos discussions et vos questions au Professeur IA (gardées 3 mois)": ["Messages: your conversations and your questions to the AI Teacher (kept 3 months)", "الرسائل: محادثاتك وأسئلتك للأستاذ الذكي (تُحفظ 3 أشهر)", "", ""],
  "Appareils : les téléphones et ordinateurs connectés à votre compte, et les erreurs techniques rencontrées": ["Devices: the phones and computers signed in to your account, and technical errors encountered", "الأجهزة: الهواتف والحواسيب المتصلة بحسابك، والأخطاء التقنية التي واجهتها", "", ""],
  "Ces données viennent de ce que vous écrivez, de l'utilisation du site, ou d'un établissement ou d'un parent qui vous a ajouté.": ["This data comes from what you write, from using the site, or from an establishment or relative who added you.", "تأتي هذه البيانات مما تكتبه، أو من استخدام الموقع، أو من مؤسسة أو قريب أضافك.", "", ""],
  "Des prestataires techniques (hébergement, stockage des fichiers, envoi des emails, paiement, cartes) traitent seulement ce qui est nécessaire au service": ["Technical providers (hosting, file storage, email, payment, maps) process only what the service needs", "يعالج مزوّدون تقنيون (الاستضافة، تخزين الملفات، البريد، الدفع، الخرائط) ما هو ضروري للخدمة فقط", "", ""],
  "Accès réservé aux administrateurs de Moftal pour la gestion du site": ["Access restricted to Moftal administrators for running the site", "الوصول مخصّص لمسؤولي Moftal لإدارة الموقع", "", ""],
  "Sauvegarde chiffrée chaque nuit : gardée 35 jours, et une par mois pendant un an": ["Encrypted backup every night: kept 35 days, and one per month for a year", "نسخة احتياطية مشفّرة كل ليلة: تُحفظ 35 يومًا، ونسخة شهرية لمدة سنة", "", ""],
  " : vous pouvez supprimer votre compte et vos données personnelles depuis votre page Identité. Elles disparaissent des sauvegardes au bout d'un an au plus. Un établissement garde les dossiers qu'il tient lui-même": [": you can delete your account and personal data from your Identity page. They leave the backups within a year at most. An establishment keeps the files it maintains itself", ": يمكنك حذف حسابك وبياناتك الشخصية من صفحة الهوية. تختفي من النسخ الاحتياطية خلال سنة على الأكثر. وتحتفظ المؤسسة بالملفات التي تديرها بنفسها", "", ""],
  "Notre hébergeur mesure aussi les visites du site, sans cookie et sans demander votre accord : l'adresse de la page ouverte, le site d'où vous venez, le type de navigateur et d'appareil, le pays et la vitesse d'affichage. Ces mesures servent à des statistiques générales, jamais à la publicité. Le choix ci-dessous ne les arrête pas.": ["Our hosting provider also measures visits to the site, without cookies and without asking for your consent: the address of the page opened, the site you came from, the type of browser and device, the country and the loading speed. These measurements are used for general statistics, never for advertising. The choice below does not stop them.", "يقيس مزوّد الاستضافة لدينا أيضًا زيارات الموقع، دون ملفات تعريف الارتباط ودون طلب موافقتك: عنوان الصفحة المفتوحة، والموقع الذي أتيت منه، ونوع المتصفح والجهاز، والبلد، وسرعة العرض. تُستخدم هذه القياسات لإحصاءات عامة، ولا تُستخدم أبدًا للإعلانات. الاختيار أدناه لا يوقفها.", "", ""],
  "Les données de votre compte sont celles que vous choisissez de nous confier.": ["The data in your account is what you choose to share with us.", "بيانات حسابك هي ما تختار أن تشاركه معنا.", "", ""],
  "Votre appareil garde ce qui est nécessaire au fonctionnement : votre connexion, votre langue et vos brouillons. Nous n'utilisons aucun traceur publicitaire.": ["Your device keeps what the site needs to work: your sign-in, your language and your drafts. We use no advertising trackers.", "يحتفظ جهازك بما يلزم لعمل الموقع: تسجيل دخولك ولغتك ومسوداتك. لا نستخدم أي أداة تتبّع إعلانية.", "", ""],
  "Avec votre accord seulement, un service de suivi externe enregistre les pages ouvertes, les clics et les erreurs, pour corriger le site. Vos textes, vos photos, vos montants et vos mots de passe ne lui sont jamais envoyés.": ["Only with your consent, an external tracking service records pages opened, clicks and errors, to fix the site. Your texts, photos, amounts and passwords are never sent to it.", "بموافقتك فقط، تسجّل خدمة تتبّع خارجية الصفحات المفتوحة والنقرات والأخطاء لإصلاح الموقع. لا تُرسَل إليها نصوصك ولا صورك ولا مبالغك ولا كلمات مرورك أبدًا.", "", ""],
};
export default lot;
