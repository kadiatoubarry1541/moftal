import type { Lot } from "./type";
// Défi éducatif : démarrage. Réseau des imams : chercher une mosquée.
// « texte français » → [anglais, arabe, mandingue, pular] (vide : le français s'affiche)
const lot: Lot = {
  "Démarrer le défi": ["Start the challenge", "ابدأ التحدي", "Ɲɔɔndan damina", "Fuɗɗo kawgel ngel"],
  "Donnez l'ID du défi à un autre joueur. Dès qu'il vous rejoint, vous pouvez démarrer.": ["Give the challenge ID to another player. As soon as they join, you can start.", "أعطِ معرّف التحدي للاعب آخر. عندما ينضم إليك يمكنك البدء.", "Ɲɔɔndan ID di tulonkɛla wɛrɛ ma. Ni a donna, i di se k'a damina.", "Okku ID kawgel ngel fijoowo goɗɗo. Si o naatii, hiɗa waawi fuɗɗaade."],
  "Tout est prêt : vous pouvez démarrer.": ["Everything is ready: you can start.", "كل شيء جاهز: يمكنك البدء.", "A bɛɛ labɛnna : i di se k'a damina.", "Fow heblaama : hiɗa waawi fuɗɗaade."],
  "Le créateur du défi va bientôt démarrer.": ["The challenge creator will start soon.", "سيبدأ منشئ التحدي قريبًا.", "Ɲɔɔndan dilanbaga di a damina sɔɔni.", "Sosuɗo kawgel ngel on fuɗɗoto ko neeɓaa."],
  "Pas encore commencé": ["Not started yet", "لم يبدأ بعد", "A ma damina fɔlɔ", "Fuɗɗaaka taho"],
  "Ce défi a déjà commencé.": ["This challenge has already started.", "لقد بدأ هذا التحدي بالفعل.", "Nin ɲɔɔndan daminara kaban.", "Ngal kawgel fuɗɗaama kisan."],
  "Vous ne pouvez pas répondre à votre propre question.": ["You cannot answer your own question.", "لا يمكنك الإجابة عن سؤالك.", "I tɛ se k'i yɛrɛ ka ɲininkali jabi.", "A waawataa jaabaade lamndal maa hoore-maa."],
  "Invitation envoyée. Cette personne apparaîtra ici dès qu'elle aura rejoint le défi.": ["Invitation sent. This person will appear here once they have joined the challenge.", "أُرسلت الدعوة. سيظهر هذا الشخص هنا بعد انضمامه إلى التحدي.", "Weleli cira. Nin mɔɔ bɛna ye yan ni a donna ɲɔɔndan na.", "Noddaandu nduu neldaama. Oo neɗɗo feeɲay ɗoo si o naatii e kawgel ngel."],
  "🏆 Vous êtes invité au défi n° {n}. Appuyez sur « {bouton} ».": ["🏆 You are invited to challenge no. {n}. Press “{bouton}”.", "🏆 أنت مدعو إلى التحدي رقم {n}. اضغط على «{bouton}».", "🏆 I welera ɲɔɔndan n° {n} na. « {bouton} » digi.", "🏆 A noddaama e kawgel n° {n}. Ɲoƴƴu « {bouton} »."],
  "Ce défi est terminé.": ["This challenge is over.", "انتهى هذا التحدي.", "Nin ɲɔɔndan banna.", "Ngal kawgel gaynii."],
  "Cette personne est déjà dans le défi.": ["This person is already in the challenge.", "هذا الشخص موجود بالفعل في التحدي.", "Nin mɔɔ ye ɲɔɔndan na kaban.", "Oo neɗɗo no e kawgel ngel kisan."],
  "Cette personne a déjà reçu votre invitation.": ["This person has already received your invitation.", "تلقى هذا الشخص دعوتك بالفعل.", "Nin mɔɔ y'i ka weleli sɔrɔn kaban.", "Oo neɗɗo heɓii noddaandu maa nduu kisan."],
  "L'invitation n'a pas été envoyée. Réessayez.": ["The invitation was not sent. Try again.", "لم تُرسل الدعوة. حاول مرة أخرى.", "Weleli ma ci. A lasegin.", "Noddaandu nduu neldaaka. Fuɗɗito."],
  "Trouver": ["Find", "بحث", "Ɲini", "Ɗaɓɓu"],
  "Mosquée, quartier ou ville": ["Mosque, district or town", "مسجد أو حي أو مدينة", "Misiri, kartiye wala dugu", "Juulirde, leegal maa saare"],
  "La liste n'a pas pu être chargée. Réessayez.": ["The list could not be loaded. Try again.", "تعذر تحميل القائمة. حاول مرة أخرى.", "Lisi ma se ka na. A lasegin.", "Doggol ngol waawaali arude. Fuɗɗito."],
  "Aucune mosquée trouvée.": ["No mosque found.", "لم يُعثر على أي مسجد.", "Misiri si ma sɔrɔn.", "Alaa juulirde yiitaande."],
  "C'est votre mosquée": ["This is your mosque", "هذا مسجدك", "I ka misiri don", "Ko juulirde maa"],
  "Quitter cette communauté ?": ["Leave this community?", "هل تريد مغادرة هذا المجتمع؟", "Ka bɔ nin jama la ba?", "Yaltaa e oo jamaa?"],
  "✓ Membre · Quitter": ["✓ Member · Leave", "✓ عضو · مغادرة", "✓ Tɔnden · Ka bɔ", "✓ Tergal · Yaltu"],
  "Rejoindre la communauté": ["Join the community", "انضم إلى المجتمع", "Don jama la", "Naatu e jamaa on"],
  "🤝 Connectés": ["🤝 Connected", "🤝 متصلان", "🤝 Alu jɛnɛn don", "🤝 On seŋondirii"],
  "Accepter sa demande": ["Accept their request", "قبول طلبه", "Sɔn a ka ɲinini ma", "Jaɓu ɗaɓɓaande makko"],
  "⏳ Demande envoyée": ["⏳ Request sent", "⏳ أُرسل الطلب", "⏳ Ɲinini cira", "⏳ Ɗaɓɓaande nden neldaama"],
  "Demander une connexion": ["Request a connection", "طلب اتصال", "Jɛɲɔɔnya ɲini", "Ɗaɓɓu seŋondiral"],
};

export default lot;
