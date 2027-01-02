# Moftal — règles du projet

Règles fixées par la propriétaire du projet. Elles s'appliquent à toute modification.

## 1. Toujours respecter les modèles

Chaque espace professionnel suit exactement son modèle — design et contenu.
On montre uniquement ce que le modèle montre, rien de plus.

- **Le secteur fixe le design** : couleurs, dégradé, icônes (`TYPE_TO_SERVICE` /
  `SERVICE_CONFIG` dans `frontend/src/pages/EspacePro.tsx`). Jamais de design propre à un compte.
- **La formule fixe le contenu** (`planType`) :
  - `visibility` — **Visibilité + Rendez-vous** : pages publiques + rendez-vous.
    Onglets : Demandes · Historique · Paramètres. Pas de gestion interne, pas de
    Moftal Pay / Retrait, pas de Membres / Cours / Mon Menu en onglet, pas d'app installable ni de lien de partage.
  - `full` — **Visibilité + Gestion Interne** : tout, plus site vitrine, tableau de bord,
    gestion, app installée, Moftal Pay.
- Modèles de référence : page admin « Interfaces des dashboards professionnels »
  (section `services` de `frontend/src/pages/AdminDashboard.tsx`) et le choix de formule
  dans `frontend/src/pages/InscriptionPro.tsx`.
- Même secteur + même formule = même page, pour tous les comptes.
- **Gestion Interne = l'application propre du professionnel** : son logo partout
  (`TenantLogo` dans `frontend/src/components/GestionBrand.tsx`), jamais le logo Moftal,
  sauf sur le bouton « Retour sur Moftal » (`MoftalMark` + `goToMoftal`), seul chemin vers le site.
  Le code identifiant de l'établissement n'apparaît que dans Paramètres (`TenantCodeCard`).
- **Logo obligatoire** : choisi à l'inscription, enregistré en base (`professional_accounts.photo`
  = `management_tenants.logo_url`) et affiché partout où il y a une place de logo — gestion,
  site vitrine, listes, rendez-vous — en entier (`LogoEtablissement`,
  `frontend/src/components/LogoEtablissement.tsx`). Jamais d'emoji ou d'avatar à sa place ;
  une valeur vide n'efface jamais un logo enregistré.

## 2. Toujours enregistrer les données dans la base de données

- Toute donnée de l'utilisateur (comptes, profils, documents, invitations, rendez-vous…)
  est enregistrée côté serveur, dans la base. Jamais seulement dans `localStorage`.
- `localStorage` sert uniquement à la session (token, utilisateur connecté), aux préférences
  (thème, langue) et aux brouillons d'un formulaire en cours.
- Si le serveur échoue, on affiche une erreur : jamais de « faux » succès gardé dans le téléphone.
- Jamais de mot de passe en clair dans `localStorage`.
- Un compte créé avec seulement téléphone + mot de passe est un vrai compte en base
  (NuméroH provisoire `TMP-…`) et apparaît dans l'espace admin.
- Un pro dont l'établissement est **approuvé par l'admin** utilise 100 % de son espace pro
  (gestion interne, profil public, logo, abonnement…) même si son profil personnel n'est pas
  complété : jamais de blocage « Encore une petite étape » dans sa gestion
  (`PROVISIONAL_PRO_SPACE_ROUTES` dans `backend/src/middleware/auth.js`).

## 3. Jamais de nom d'un autre logiciel

- Aucun texte du projet (écrans, messages, notifications, commentaires) ne cite ni ne se
  compare à une autre application ou marque (messagerie, réseau social…) : on dit
  « par message », « Nous écrire », jamais « comme … » ni « via … ».
- Seuls restent, invisibles pour l'utilisateur, les noms techniques indispensables
  (détection du navigateur, adresse d'un lien, configuration d'un service d'envoi).
- Un nom de métier reste tel quel (ex. « Youtubeur/Youtubeuse » dans la liste des
  activités) : la règle vise les phrases qui renvoient ou se comparent à une autre application.
- Exception validée par la propriétaire : on garde les noms **nécessaires pour guider**
  l'utilisateur, quand il doit choisir le bon outil — le navigateur à utiliser pour installer
  l'application (Safari, Chrome, Edge…) et son moyen de paiement (Orange Money, MTN MoMo,
  carte Visa / Mastercard). Jamais pour comparer Moftal ni renvoyer vers une autre application.

## 4. Notifications de l'application d'un établissement

- Chaque notification est enregistrée en base pour sa personne (cloche + téléphone) et dans
  le journal de l'établissement (`notifierMembreEtablissement`,
  `backend/src/utils/notificationsEtablissement.js`).
- Le responsable (propriétaire, co-responsable « tous les droits ») voit tout le journal ;
  chaque autre personne (parent, enseignant, employé) ne voit que les siennes.

## 5. Contacts des professionnels : tout passe par Moftal

- Le public ne voit ni le téléphone ni l'e-mail d'un professionnel (listes, fiches,
  sites vitrines, Échanges) : on demande un rendez-vous ou on passe commande dans Moftal.
  Le serveur ne les envoie pas (`sansContacts`, `backend/src/utils/contactsPro.js`).
- Exception : les urgences (`TYPES_URGENCE` : clinique, agent de santé, sécurité) gardent
  leur numéro visible.
- Un pro ne peut pas écrire de numéro ni d'e-mail dans ses textes publics (profil, vitrine,
  publications, produits Échanges) : refusé par le serveur (`refusContact`,
  `backend/src/utils/filtreContacts.js`). Un prix (« 600 000 FG ») n'est pas un numéro.
- Rendez-vous accepté → le client reçoit téléphone + e-mail du pro (notification, e-mail,
  page « Mes rendez-vous »). Commande Échanges : jamais de contacts entre vendeur et acheteur,
  seule l'administration les a (règle 8).
- Jamais de lien qui envoie le client vers une autre application de cartes : le guidage
  jusqu'au lieu du rendez-vous se fait dans Moftal.

- Écrire ou appeler un établissement : bouton « Écrire » (`BoutonEcrirePro`), dans la messagerie
  Moftal (`backend/src/routes/conversationsPro.js`). Le client voit le nom et le logo de
  l'établissement, jamais le nom de la personne derrière. Abonnement non payé : règle 6.
- Rappels et messages d'un établissement à ses clients : toujours dans la messagerie Moftal
  (`envoyerRappel`, `frontend/src/utils/rappelMessage.ts` → `backend/src/routes/messageClient.js`),
  jamais par une autre application. Les appels se font dans la discussion Moftal (📞 / 📹).

## 6. Abonnement non payé : accès limité, jamais bloqué par le code

- Un compte pro non payé (Visibilité, Gestion Interne, vendeur Échange) **reste visible** et
  continue de recevoir des rendez-vous, commandes et messages, enregistrés en base.
- Tant qu'il n'a pas payé, le pro ne voit pas ces demandes, n'y répond pas et n'accède pas à
  ses données : le serveur refuse (`abonnementAJour`,
  `backend/src/middleware/gestionAccessGuard.js`) et lui dit seulement que des demandes
  l'attendent. Tout se rouvre dès le paiement.
- **Le code ne bloque jamais un compte.** Après 3 mois d'impayé, l'admin est prévenu ;
  lui seul bloque ou débloque, à la main.
- Le prix dû suit la formule choisie à l'inscription (`planType`).

## 7. Zakat et Solidarité : les personnes à aider

- La liste est alimentée par ceux qui connaissent les gens : chefs de famille (Patriarche,
  Porte-parole, Délégué, seulement pour leur famille), imams validés par l'admin, chefs de
  quartier (`groupesDuResponsable`, `backend/src/utils/responsablesAide.js`). L'admin peut aussi
  ajouter, et retirer une fiche.
- Le donateur choisit lui-même une personne et lui donne **directement** : l'argent ne passe ni
  par l'admin ni par Moftal.

## 8. Commandes payées et argent des professionnels

- Une commande payée (site d'un pro ou Échange) **passe par Moftal** : l'argent est gardé, puis versé
  au pro quand le client confirme par une vidéo de 3 secondes au plus (reçu et satisfait), ou quand
  l'admin débloque lui-même avec une raison, ou 3 jours après la livraison si le client ne dit rien ;
  un problème signalé garde toujours l'argent (`backend/src/utils/paiementsPro.js`). Le pro voit quoi
  préparer, jamais les contacts ni l'adresse du client ; l'admin suit tout (`/admin/commandes`).
- Un rendez-vous ne se paie pas. Un service (soin, cours…) se paie après, par un client déjà connu.
- Livraison : 10 000 GNF dans tout Conakry, payés par l'acheteur et gardés par Moftal ; gratuite
  dès 3 produits, pareils ou différents, et à partir du montant minimum écrit par l'admin dans
  `/admin/commandes` (vide = pas de minimum).
- Rien n'est pris à l'entrée. Au retrait : frais du service de paiement (écrits par l'admin) + 1 %.
- Retrait : chaque pro qui reçoit de l'argent peut le retirer, vendeurs de l'Échange compris, même en
  formule Visibilité (`avecAccesMoftalPay`, `backend/src/utils/compteMoftalPayPro.js`). Après 1 mois, minimum 100 000 GNF, un par semaine. Un compte pro ne dépasse pas
  20 000 000 GNF. Ces chiffres sont dans `backend/src/utils/reglesMoftalPay.js`.
- Annonces de Moftal aux pros : chaque pro peut répondre, en privé, à l'administration seulement.

## 9. Mes confrères : les professionnels entre eux

- Chaque pro approuvé, **toutes formules**, a « 🤝 Mes confrères » (`/confreres/:id`,
  `frontend/src/pages/Confreres.tsx` → `backend/src/routes/confreres.js`) : un bouton, jamais un onglet
  de plus dans son espace. Il y cherche un autre établissement, lui envoie une demande, puis lui écrit.
- **Protection des données** : un confrère ne voit que nom, logo, métier et ville. Jamais de
  téléphone, e-mail, adresse, nom de la personne ni donnée de gestion (patients, clients, ventes…).
- On ne s'écrit et on ne s'appelle qu'après l'accord des deux, au nom des établissements. Chacun peut
  refuser, retirer, bloquer, signaler à l'admin, ou ne plus apparaître dans la recherche.
- Abonnement non payé : règle 6 (les demandes sont gardées, leur contenu est caché).
- **Commandes entre confrères** (`backend/src/services/commandesConfreres.js`) : le vendeur (Gestion Interne)
  choisit d'ouvrir son catalogue ; seuls ses confrères voient ses produits et ses prix de gros, jamais son stock.
  À l'accord, la vente s'écrit dans sa gestion ; à la réception, l'acheteur range les articles dans son stock.
  L'argent se règle directement entre les deux (souvent plus tard) : Moftal ne le touche pas, il note ce qui est
  reçu et ce qui reste. La règle 8 (argent gardé par Moftal) concerne les clients, pas ces commandes.
