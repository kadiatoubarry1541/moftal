import type { Lot } from "./type";
// « texte français » → [anglais, arabe, mandingue, pular]
// Phrases entières : un « s » français ajouté derrière un mot traduit donnait des mots faux
const lot: Lot = {
  "⚠️ Le code est envoyé à l'e-mail du compte : sans e-mail, le compte ne peut pas être récupéré.": ["⚠️ The code is sent to the account's e-mail: without an e-mail, the account cannot be recovered.", "⚠️ يُرسل الرمز إلى البريد الإلكتروني الخاص بالحساب: بدون بريد إلكتروني لا يمكن استعادة الحساب.", "⚠️ Kode di ci konti ka e-mail la : ni e-mail tɛ, konti tɛ se ka sɔrɔn kokura.", "⚠️ Kode on neldete to e-mail konte on : si e-mail alaa, konte on heɓitotaako."],
  "{n} mission en cours": ["{n} mission in progress", "{n} مهمة جارية", "ciden baara {n} di kɛ la", "nulal {n} no waɗee"],
  "{n} missions en cours": ["{n} missions in progress", "{n} مهام جارية", "ciden baara {n} di kɛ la", "nule {n} no waɗee"],
  "analysée": ["checked", "تم فحصها", "lajɛnɛn", "ƴeewaande"],
  "analysées": ["checked", "تم فحصها", "lajɛnɛn", "ƴeewaaɗe"],
  "inappropriée détectée": ["inappropriate, detected", "غير لائقة تم اكتشافها", "juguman yera", "nde haanaa yi'aama"],
  "inappropriées détectées": ["inappropriate, detected", "غير لائقة تم اكتشافها", "juguman yera", "ɗe haanaa yi'aama"],
  "établissement inscrit": ["registered establishment", "مؤسسة مسجلة", "baarakɛyɔrɔ tɔɔsɛbɛnnɛn", "golleere winndaande"],
  "établissements inscrits": ["registered establishments", "مؤسسات مسجلة", "baarakɛyɔrɔ tɔɔsɛbɛnnɛnnu", "golleeje winndaaɗe"],
  "Rien pour le moment.": ["Nothing for now.", "لا شيء حاليًا.", "Foyi tɛ yen fɔlɔ.", "Hay huunde alaa taho."],
  "Nom à ajouter": ["Name to add", "الاسم المراد إضافته", "Tɔɔ mɛn di fara a kan", "Innde ɓeydeteende"],
  "{n} minute": ["{n} minute", "{n} دقيقة", "miniti {n}", "hojomaare {n}"],
  "{n} secondes": ["{n} seconds", "{n} ثانية", "segɔni {n}", "leƴƴannde {n}"],
  "Enregistrée toute seule dans votre gestion.": ["Recorded automatically in your management.", "سُجّل تلقائيًا في إدارتك.", "A sɛbɛra a yɛrɛ ma i ka ɲɛnabɔli kɔnɔ.", "Winndii hoore-mun ka jiiloondiral maa."],
  "Commande Moftal {n} · voir": ["Moftal order {n} · view", "طلب Moftal رقم {n} · عرض", "Moftal komandi {n} · a filɛ", "Yamiroore Moftal {n} · yi'u"],
  "Paiements reçus sur Moftal": ["Payments received on Moftal", "مدفوعات مستلمة عبر Moftal", "Wodi sɔrɔnɛnnu Moftal kan", "Njoɓdi heɓaaɗi ka Moftal"],
  "Cette vente vient d'une commande payée sur Moftal : elle se met à jour toute seule. Ouvrez « Paiements et commandes reçus » pour la traiter.": ["This sale comes from an order paid on Moftal: it updates by itself. Open “Payments and orders received” to handle it.", "هذا البيع من طلب مدفوع عبر Moftal: يتحدّث تلقائيًا. افتح «المدفوعات والطلبات المستلمة» لمعالجته.", "Nin fereli bɔra komandi dɔ la mɛn sarala Moftal kan : a ye kuraya a yɛrɛ ma. « Sarali ni komandi sɔrɔnɛnnu » dayɛlɛ kosa k'a ɲɛnabɔ.", "Yeeyugol ngol iwri ko e yamiroore yoɓaande ka Moftal : ngol hesɗitinoto hoore-mun. Udditee « Yoɓuuji e yamirooje heɓaaɗe » fii jiiloodegol nde."],
};
export default lot;
