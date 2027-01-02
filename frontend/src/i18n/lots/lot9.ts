import type { Lot } from "./type";
// « texte français » → [anglais, arabe, mandingue, pular]
// École : parents reliés par le matricule, classes à plusieurs enseignants
const lot: Lot = {
  "Parents": ["Parents", "أولياء الأمور", "Bangebagalu", "Jibinɓe"],
  "Parent": ["Parent", "وليّ الأمر", "Bangebaga", "Jibinɗo"],
  "Ajouter un parent": ["Add a parent", "إضافة وليّ أمر", "Bangebaga dɔ fara a kan", "Ɓeydu jibinɗo"],
  "Indiquez le téléphone (ou le NuméroH) du parent": ["Enter the parent's phone number (or NuméroH)", "أدخل هاتف وليّ الأمر (أو NuméroH)", "Bangebaga ka telefɔni nimɔrɔ sɛbɛ (wala a ka NuméroH)", "Winndu talifon jibinɗo (maa NuméroH makko)"],
  "Indiquez le matricule d'au moins un enfant": ["Enter the registration number of at least one child", "أدخل الرقم التسلسلي لطفل واحد على الأقل", "Den kelen ka matirikili sɛbɛ dɔrɔn", "Winndu limoore binnditagol hay ɓiɗɗo gooto"],
  "Téléphone du parent": ["Parent's phone", "هاتف وليّ الأمر", "Bangebaga ka telefɔni", "Talifon jibinɗo"],
  "Ex : 620 00 00 00 (ou son NuméroH)": ["E.g. 620 00 00 00 (or their NuméroH)", "مثال: 620 00 00 00 (أو NuméroH)", "Misali : 620 00 00 00 (wala a ka NuméroH)", "Misal : 620 00 00 00 (maa NuméroH makko)"],
  "Matricule de ses enfants": ["Registration number of their children", "الرقم التسلسلي لأطفاله", "A dennu ka matirikili", "Limoore binnditagol ɓiɓɓe makko"],
  "Ex : ELV-0001, ELV-0002": ["E.g. ELV-0001, ELV-0002", "مثال: ELV-0001, ELV-0002", "Misali : ELV-0001, ELV-0002", "Misal : ELV-0001, ELV-0002"],
  "Matricule introuvable : {m}": ["Registration number not found: {m}", "رقم تسلسلي غير موجود: {m}", "Matirikili ma sɔrɔn : {m}", "Limoore binnditagol yiitaaka : {m}"],
  "Un numéro = un seul parent : s'il est déjà enregistré, l'enfant s'ajoute simplement à sa fiche. Le parent suit ses enfants dans l'application de l'école.": ["One number = one parent: if already registered, the child is simply added to their record. The parent follows their children in the school app.", "رقم واحد = وليّ أمر واحد: إن كان مسجلًا يُضاف الطفل إلى ملفه فقط. يتابع وليّ الأمر أطفاله في تطبيق المدرسة.", "Nimɔrɔ kelen = bangebaga kelen : n'a sɛbɛnɛn ne kaban, den di fara a ka sɛbɛ kan dɔrɔn. Bangebaga d'a dennu kɔlɔsi lakɔliso porogaramu kɔnɔ.", "Limoore wootere = jibinɗo gooto : si o winndaama ko adii, ɓiɗɗo on ɓeydetee e fiše makko tun. Jibinɗo no jokka ɓiɓɓe makko e jaaɓnirgal duɗal ngal."],
  "Aucun parent pour l'instant. Touchez « + Ajouter un parent » : son téléphone et le matricule de ses enfants suffisent.": ["No parents yet. Tap “+ Add a parent”: their phone and their children's registration numbers are enough.", "لا يوجد أولياء أمور بعد. المس «+ إضافة وليّ أمر»: يكفي هاتفه والأرقام التسلسلية لأطفاله.", "Bangebaga si tɛ yen fɔlɔ. « + Bangebaga dɔ fara a kan » digi : a ka telefɔni ni a dennu ka matirikili di se.", "Alaa jibinɗo tawo. Meemu « + Ɓeydu jibinɗo » : talifon makko e limooje binnditagol ɓiɓɓe makko no yonata."],
  "Retirer ce parent de l'établissement ?": ["Remove this parent from the school?", "إزالة وليّ الأمر هذا من المؤسسة؟", "Nin bangebaga bɔ lakɔliso la ba ?", "Itto ɗo jibinɗo e duɗal ngal ?"],
  "Enfant": ["Child", "طفل", "Den", "Ɓiɗɗo"],
  "Classe": ["Class", "الصف", "Karanso", "Suudu jannde"],
  "— Aucune —": ["— None —", "— لا شيء —", "— Foyi —", "— Alaa —"],
  "Matricule": ["Registration no.", "الرقم التسلسلي", "Matirikili", "Limoore binnditagol"],
  "Automatique si vide": ["Automatic if empty", "تلقائي إن كان فارغًا", "A ye dilan a yɛrɛ ma n'a lankolon don", "Hino waɗa hoore mun si ɗun woni meho"],
  "Le matricule sert à relier l'élève à ses parents : donnez-le au parent ou tapez-le en ajoutant le parent.": ["The registration number links the pupil to their parents: give it to the parent or type it when adding the parent.", "يربط الرقم التسلسلي التلميذ بوالديه: أعطه لوليّ الأمر أو اكتبه عند إضافته.", "Matirikili di karanden ni a bangebagalu ɲɔɔn sɔrɔn : a di bangebaga ma wala a sɛbɛ ka bangebaga fara a kan.", "Limoore binnditagol no humpita taalibo e jibinɓe makko : hokku jibinɗo maa winndu ɗun nde ɓeydaa jibinɗo."],
  "Un numéro de téléphone = une seule personne : il n'est jamais enregistré deux fois.": ["One phone number = one person: it is never registered twice.", "رقم هاتف واحد = شخص واحد: لا يُسجَّل مرتين أبدًا.", "Telefɔni nimɔrɔ kelen = mɔɔ kelen : a tɛ sɛbɛ siɲɛ fila abada.", "Limoore talifon wootere = neɗɗo gooto : ɗun winndetaake laabi ɗiɗi abada."],
  "Enseignants de la classe (plusieurs possibles)": ["Class teachers (several possible)", "معلمو الصف (يمكن أكثر من واحد)", "Karanso karamɔɔlu (caman di se)", "Jannooɓe suudu jannde (no waawi ɗuuɗude)"],
  "Ajoutez d'abord vos professeurs dans Personnel.": ["First add your teachers in Staff.", "أضف معلميك أولًا في قسم الموظفين.", "I ka karamɔɔlu fara Baarakɛlalu la fɔlɔ.", "Ɓeydu jannooɓe maa e Gollooɓe adii."],
  "Nom du parent (facultatif)": ["Parent's name (optional)", "اسم وليّ الأمر (اختياري)", "Bangebaga tɔɔ (n'i y'a fɛ)", "Innde jibinɗo (si a yiɗii)"],
  "Ex : Mariama Diallo": ["E.g. Mariama Diallo", "مثال: Mariama Diallo", "Misali : Mariama Diallo", "Misal : Mariama Diallo"],
  "⏳ Compte en attente d'approbation": ["⏳ Account awaiting approval", "⏳ الحساب في انتظار الموافقة", "⏳ Jatɔ ye makɔnɔni na", "⏳ Konte no habba jaɓeede"],
  "Votre compte commerçant est en attente d'approbation : dès qu'il est approuvé, le bouton Publier apparaît ici.": ["Your merchant account is awaiting approval: as soon as it is approved, the Publish button appears here.", "حساب التاجر الخاص بك في انتظار الموافقة: بمجرد الموافقة يظهر زر النشر هنا.", "I ka jagokɛla jatɔ ye makɔnɔni na : n'a sɔnna, « A yira » butɔn di bɔ yan.", "Konte njulaagu maa no habba jaɓeede : si jaɓaama, butoŋ « Bayyin » no feeɲa ɗoo."],
  "🔄 Renouveler mon abonnement pour publier": ["🔄 Renew my subscription to publish", "🔄 تجديد اشتراكي للنشر", "🔄 N ka abonɛmannu kura kosa ka yira", "🔄 Hesɗitin abonnemaa am fii bayyingol"],
};
export default lot;
