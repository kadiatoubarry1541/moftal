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
};
export default lot;
