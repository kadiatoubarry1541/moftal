import type { Lot } from "./type";
// « texte français » → [anglais, arabe, mandingue, pular]
// Rappels aux clients, envoyés dans la messagerie Moftal
const lot: Lot = {
  "Envoyer ce message dans Moftal ?": ["Send this message in Moftal?", "إرسال هذه الرسالة في Moftal؟", "Nin bataki ci Moftal kɔnɔ wa ?", "Neldude ɓatakuru nduu ka Moftal ?"],
  "✅ Message envoyé dans Moftal. La réponse arrivera dans votre bouton Message.": ["✅ Message sent in Moftal. The reply will arrive in your Message button.", "✅ أُرسلت الرسالة في Moftal. سيصل الرد في زر الرسائل.", "✅ Bataki cira Moftal kɔnɔ. Jaabi bɛ na i ka Bataki butɔni na.", "✅ Ɓatakuru nduu neldaama ka Moftal. Jaabawol ngol aray ka buton Ɓatakuru maaɗa."],
  "Le message n'a pas été envoyé. Réessayez.": ["The message was not sent. Try again.", "لم تُرسل الرسالة. حاول مرة أخرى.", "Bataki ma ci. Segin a kan.", "Ɓatakuru nduu neldaaka. Fuɗɗito."],
  "Connexion coupée : le message n'a pas été envoyé. Réessayez.": ["Connection lost: the message was not sent. Try again.", "انقطع الاتصال: لم تُرسل الرسالة. حاول مرة أخرى.", "Rezo tigɛra : bataki ma ci. Segin a kan.", "Rezo on taƴii : ɓatakuru nduu neldaaka. Fuɗɗito."],
  "Cette personne n'utilise pas encore Moftal avec ce numéro : le message n'a pas été envoyé. Invitez-la à créer son compte.": ["This person does not use Moftal with this number yet: the message was not sent. Invite them to create an account.", "هذا الشخص لا يستخدم Moftal بهذا الرقم بعد: لم تُرسل الرسالة. ادعه إلى إنشاء حساب.", "Nin mɔgɔ tɛ baara kɛ ni Moftal ye fɔlɔ ni nin nimɔrɔ ye : bataki ma ci. A wele a ka a ka kɔnti dayɛlɛ.", "Oo neɗɗo huutoraaki Moftal taho e ndee limoore : ɓatakuru nduu neldaaka. Noddu mo o udditana konte makko."],
  "Appel vidéo": ["Video call", "مكالمة فيديو", "Wideo wele", "Noddaandu wideyoo"],
  "⏳ Votre inscription attend la validation de l'administrateur de Moftal. Vous serez prévenu ici, et personne ne vous voit avant.": ["⏳ Your registration is waiting for approval by the Moftal administrator. You will be notified here, and nobody sees you before that.", "⏳ تسجيلك ينتظر موافقة مدير Moftal. سيتم إشعارك هنا، ولن يراك أحد قبل ذلك.", "⏳ I ka tɔgɔsɛbɛn bɛ Moftal ɲɛmɔgɔ ka jaabi makɔnɔ. I bɛna ladɔnniya yan.", "⏳ Winndagol maa no habbii jaɓugol hooreejo Moftal. A humpitinte ɗoo."],
  "Votre inscription n'a pas été validée. Corrigez-la puis enregistrez pour refaire la demande.": ["Your registration was not approved. Correct it, then save to apply again.", "لم تتم الموافقة على تسجيلك. صححه ثم احفظ لإعادة الطلب.", "I ka tɔgɔsɛbɛn ma jaabi. A latilen ka a mara walasa ka a ɲini kokura.", "Winndagol maa jaɓaaka. Feewnu ngol, mooftaa fii torondugol kadi."],
  "Motif :": ["Reason:", "السبب:", "Kun :", "Sabu :"],
  "Indiquez la mosquée, le quartier, la ville et le pays.": ["Enter the mosque, the neighbourhood, the city and the country.", "أدخل المسجد والحي والمدينة والبلد.", "Misiri, kin, dugu ani jamana fɔ.", "Hollu misiide, leegal, saare e leydi."],
  "Indiquez le nom et la ville.": ["Enter the name and the city.", "أدخل الاسم والمدينة.", "Tɔgɔ ni dugu fɔ.", "Hollu innde e saare."],
  "Le message n'a pas été enregistré. Réessayez.": ["The message was not saved. Try again.", "لم تُحفظ الرسالة. حاول مرة أخرى.", "Bataki ma mara. Segin a kan.", "Ɓatakuru nduu mooftaaka. Eto kadi."],
  "Le message est enregistré, mais il n'a pas pu être envoyé.": ["The message is saved, but it could not be sent.", "تم حفظ الرسالة، لكن تعذر إرسالها.", "Bataki marala, nka a ma se ka ci.", "Ɓatakuru nduu mooftaama, kono nde neldaaka."],
  "Connexion coupée : le message n'a peut-être pas été envoyé. Vérifiez la liste avant de réessayer.": ["Connection lost: the message may not have been sent. Check the list before trying again.", "انقطع الاتصال: ربما لم تُرسل الرسالة. تحقق من القائمة قبل المحاولة.", "Jɛɲɔgɔnya tigɛra : a bɛ se ka kɛ bataki ma ci. Lisi lajɛ fɔlɔ.", "Jokkondiral taƴii : no gasa ɓatakuru nduu neldaaka. Ƴeewu limo ngoo taho."],
};
export default lot;
