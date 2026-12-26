// Message prêt à envoyer avec le lien de l'application d'un établissement
export function messageLienApplication(etablissement: string, lien: string, proprietaire = false) {
  return proprietaire
    ? `Bonjour ! Votre application « ${etablissement} » est prête sur Moftal. Ouvrez ce lien, connectez-vous avec votre téléphone ou votre e-mail (la première fois, vous choisissez votre mot de passe) puis installez-la : ${lien}`
    : `Bonjour ! Voici l'application de ${etablissement} sur Moftal. Ouvrez ce lien, connectez-vous avec votre téléphone ou votre e-mail (la première fois, vous choisissez votre mot de passe) puis installez-la : ${lien}`;
}
