# Analyse complète de Moftal — 1er janvier 2027

## 1. Ce que j'ai contrôlé

- 20 gestions internes ouvertes sur un écran de téléphone, avec des comptes de test. Chaque onglet ouvert, formulaires d'ajout essayés.
- 74 pages en visiteur, 74 en client, 17 en admin : aucune page vide, aucun plantage, rien qui dépasse de l'écran.
- 110 contrôles automatiques du serveur : tous réussis.
- Le parcours client → professionnel : message, rendez-vous, acceptation, contacts envoyés au client.

Non vérifié : vrais paiements, vrais envois de notifications et d'e-mails, appels audio / vidéo, mode hors connexion, et votre vraie base de données. Les gestions Imam et Madrasa n'ont pas été ouvertes avec un compte de test. Tout a été testé sur une copie vide, jamais sur le site en ligne.

## 2. Bugs trouvés et corrigés

| Problème | Conséquence | Correction |
|---|---|---|
| Un pro **approuvé** au profil personnel incomplet ne pouvait pas répondre à ses clients | Il lisait le message, sa réponse était refusée | Il répond, suit ses commandes, publie ses produits et reçoit ses notifications |
| Limite de 500 demandes par 15 minutes, partagée entre les visiteurs d'une même connexion | Après un moment d'utilisation, les pages devenaient vides | 3000 par membre, 1500 par connexion de visiteur, et un message clair si la limite est atteinte |
| Suppression immédiate, sans question : Entreprise, Fournisseur, Sécurité, annonces de Transport | Un doigt mal placé effaçait une fiche | Une question avant chaque suppression |
| Transport : les erreurs s'affichaient en vert | Le pro croyait avoir enregistré | Les erreurs sont en rouge |
| Transport : toute la page disparaissait après chaque action | Impression de lenteur | La liste se met à jour sans disparaître |
| Transport : dates illisibles (« 2027-01-03 à 07:00:00 ») | Confusion | « 03/01/2027 à 07:00 » |
| Scientifique : impossible de modifier une annonce | Il fallait la supprimer et la refaire | Bouton « Modifier » |
| Sites publics : « 0 clients », « 0 services » | Mauvaise image pour un nouveau pro | Un compteur à zéro n'est plus montré |
| Clinique sur téléphone : un seul chiffre par ligne | Page très longue | Deux par ligne |
| 11 gestions affichaient « Dashboard » | Mot anglais | « Tableau de bord » |
| Carte « Adresse » des sites qui ressemblait à un lien | On touchait, rien ne se passait | Simple carte |

## 3. Liens perdus

**Corrigés**
- `/ia-education` : adresse de paiement du Professeur IA qui n'existait pas → `/professeur-ia`.
- `/mairie` : deux pages pour la même adresse, la seconde jamais affichée → une seule.

**Pages qui existaient sans bouton : ce qui a été fait**

| Page | Mon avis |
|---|---|
| `/guinee`, `/basse-guinee`, `/haute-guinee`, `/fouta-djallon`, `/guinee-forestiere` | ✅ Reliées : Récit → « Découvrir la Guinée », puis les quatre régions |
| `/guide-entrepreneur` | ✅ Relié dans « Mes comptes professionnels » |
| `/publier-formation`, `/inscription-formation` | ✅ Reliées dans Éducation → Cours & Inscription |
| `/echange/nourriture` | ✅ Relié : les restaurants ont leur partie dans Échanges |
| `/activite/primaire`, `/activite/secondaire`, `/activite/tertiaire` | ✅ Retirées ; l'ancien lien ouvre `/activite` |
| `/liste-professionnels` | ✅ L'ancien lien ouvre `/professionnels` |
| `/ia-sc` | ✅ L'ancien lien ouvre `/professeur-ia` |
| `/reseau-imam` | ✅ Relié dans Services → Réseau (une gestion n'a qu'un seul chemin vers Moftal) |
| `/famille/femmes`, `/famille/mari` | Rien à faire : même contenu déjà ouvert dans « Mon Noyau » |
| `/famille/parents`, `/famille/enfants`, `/developpement` | Ouvertes seulement par une notification : normal, mais un bouton serait mieux |

Les pages `/restaurants`, `/beaute`, `/artisans`, `/commerce`, etc. ne sont pas perdues : leur contenu s'affiche dans **Services**.

## 4. Code qui n'apparaissait jamais à l'écran

**Retiré (jamais utilisé, retrouvable dans l'historique)**
- Site : `Banner`, `IconeApp`, `InspirButton`, `SkeletonLoader`, `ui/index`, `colors.ts`, `activities.ts`, cinq feuilles de style (`Activite`, `Education`, `EncoreMange`, `LieuxResidence`, `Marcher`), le module `react-query`.
- Serveur : sept fichiers d'anciennes bases de données, `helpers/` (`db`, `email`, `r2`), `b2Storage`, `cloudinaryStorage`, `health.js`, `checkDatabase.js`, `HistorySection.js` (double), `start-server-safe.js` (ancien démarrage), le module `cloudinary`.

**Gardé, car c'est une vraie fonction jamais branchée : à vous de décider**
- `Dons.tsx` : page de dons (586 lignes).
- `MediaReactions.tsx` : réactions et commentaires sur une photo.
- `FamilleQuickNav.tsx` : menu rapide Famille.
- `FamilyTreeNode.tsx`, `Foi.tsx`, `Pays.tsx`, `Inscription.tsx` : anciennes versions, à retirer selon moi.
- Dossiers `IA Diangou` (1,1 Mo) et `ia` : anciennes applications à part, non reliées au site. `IA Diangou` contient aussi vos documents (posters, traduction) : je n'y ai pas touché. `IA SC` est le service du Professeur IA, à garder.
- Environ 60 petites fonctions inutilisées, dans des fichiers utiles. Aucun effet pour l'utilisateur.

## 5. Gestion par gestion

Dans chacune : ouverture en moins de 0,3 seconde sur ma machine de test (plus long sur un vrai réseau mobile), ajout qui fonctionne, accès employés et rapport du mois. « Manque » = très important selon moi. « Idée » = pour aller plus loin.

| Gestion | Déjà là et fonctionne | Manque | Idée |
|---|---|---|---|
| **Clinique** | Patients, rendez-vous, ordonnances, dossiers, labo, vaccins (rappels dus en orange), lits, pharmacie, factures, avis, rappels | Agenda par médecin | Message automatique au patient pour son prochain vaccin |
| **École** | Classes, notes, bulletins, présences, frais (payables en plusieurs fois), bibliothèque, sauvegarde | Alerte aux parents le jour d'une absence | Rappel automatique des frais en retard |
| **Commerce** | Stock, ventes, dépenses, fournisseurs, reçus, avis, export | Commandes Échanges reçues dans la gestion | Carte de fidélité |
| **Entreprise** | Employés, clients, contrats, annonces | **Devis, factures et paiements** | Congés et présences |
| **Fournisseur** | Produits, revendeurs, commandes | **Reçu / facture, paiements et dettes des revendeurs** | Catalogue de gros visible par les commerces |
| **Vendeur** | Produits, ventes, clients, dépenses, reçus, stock bas | Commandes Échanges dans la gestion | Lien direct vers un produit |
| **Producteur** | Produits, lots, commandes, personnel, reçus | Dépenses (semences, transport) | Calendrier des récoltes, précommande |
| **Immobilier** | Biens, demandes, locataires, loyers, maintenance, rappels, reçus | Liste automatique des loyers en retard | Espace du locataire avec ses quittances |
| **Restaurant** | Menu, tables, commandes (y compris celles passées sur son site), équipe, reçus ; un plat demande une photo | **Réservation de table en ligne** | Écran pour la cuisine |
| **Transport** | Véhicules, chauffeurs, trajets, réservations, livraisons, billets, rappels | **Réservation de place en ligne par le voyageur** | Suivi du colis, alerte visite technique et assurance |
| **Beauté** | Services, rendez-vous, créneaux libres, personnel, clients, rappels, reçus | — | Fidélité, photos avant / après |
| **Artisan** | Interventions, services, clients, reçus | **Devis accepté en ligne**, rappels aux clients | Photos du chantier partagées avec le client |
| **Juridique** | Dossiers, rendez-vous, clients, prestations, équipe, échéances de la semaine, rappels, reçus | Notification envoyée avant chaque échéance | Coffre de documents partagé avec le client |
| **Sécurité** | Agents, missions, clients | **Factures, planning des gardes** | Pointage de l'agent sur place |
| **Journaliste** | Journalistes, articles, abonnés | Suivi des abonnements payés | Statistiques de lecture |
| **Scientifique** | Chercheurs, publications, projets | Document joint à une publication | Appel à collaboration |
| **ONG** | Bénévoles, projets, collectes | **Reçu de don** | Suivi du projet visible par les donateurs |
| **Mosquée** | Imams, fidèles, prédications, dons, Coran | **Reçu de don** | Horaires de prière envoyés aux fidèles |
| **Imam** | Imams, prédications, mosquées, annonces (code lu, non testé avec un compte) | Agenda (mariages, baptêmes, visites) | Questions des fidèles |
| **Mairie** | Mariages, naissances, décès, résidences, chefs de quartier, agents | **Impression des actes avec le logo** | Demande d'acte en ligne avec suivi |
| **Réseau** | Membres, projets, cotisations | Relance des cotisations en retard, reçu | Votes et réunions |

## 6. Points qui restent, sans danger aujourd'hui

- Très gros établissements : les longues listes (ventes, rendez-vous, commandes…) s'arrêtent aux 2000 plus récentes, et les dossiers juridiques à 500. Il faudra des pages avant d'atteindre ces nombres.
- À chaque nouvelle version, le téléphone télécharge environ 6,5 Mo. C'est lourd avec une petite connexion.
- Transport sur téléphone : les tableaux défilent vers le côté, mais rien ne l'indique.

## 7. Propositions pour relier les pros et leurs clients (1, 2 et 5 ajoutées)

**Constat.** Les demandes faites sur le site d'une clinique, d'une école, d'un restaurant ou d'une agence immobilière arrivent déjà dans leur gestion. Mais un rendez-vous pris dans **Services** ou une commande passée dans **Échanges** reste dans l'Espace Pro : il n'entre **pas dans la gestion interne**, et le pro doit le recopier à la main.

| N° | Proposition | Pour le pro | Pour le client | Effort |
|---|---|---|---|---|
| 1 | **Tout arrive dans la gestion** : les rendez-vous de Services et les commandes d'Échanges vont dans le bon onglet | Plus rien à recopier, aucun client oublié | Réponse plus rapide | Moyen |
| 2 | **Fiche client créée toute seule** au premier contact | Un vrai fichier clients, avec historique | N'explique pas tout à chaque fois | Moyen |
| 3 | **« Mes professionnels »** : rendez-vous, reçus, factures et messages au même endroit | Ses clients reviennent | Tout retrouver en un lieu | Moyen |
| 4 | **Créneaux libres** : le client choisit une heure vraiment disponible | Moins de refus | Réservation immédiate | Moyen |
| 5 | **Avis vérifiés**, seulement après un vrai rendez-vous ou achat, pour tous les secteurs (aujourd'hui : clinique, école, commerce) | Confiance | Choisir sans se tromper | Petit |
| 6 | **Devis et factures** dans toutes les gestions, acceptés en ligne | Image professionnelle | Prix clair avant d'accepter | Moyen |
| 7 | **Dettes et retards**, avec rappel dans la messagerie Moftal | Argent récupéré | Sait ce qu'il doit | Petit |
| 8 | **Message à tous ses clients** (promotion, fermeture), avec un nombre limité | Fait revenir | Informé, sans excès | Petit |
| 9 | **Carte de fidélité** | Clients réguliers | Récompense | Petit |
| 10 | **Réseau entre pros** : un commerce commande à un fournisseur, un restaurant à un producteur | Nouveaux acheteurs | Produits mieux suivis | Grand |

**Ajouté après votre accord : 1, 2, 4 et 5.**

- **1 et 2.** Dès que le pro accepte, la fiche se crée dans sa gestion, une seule fois :
  - rendez-vous : clinique, beauté, juridique, artisan (interventions), immobilier (demandes) ; entreprise et sécurité : la fiche du client ;
  - commandes d'Échanges à régler avec Moftal : fournisseur et producteur (à l'acceptation), commerce et vendeur (la vente et le stock quand Moftal confirme la livraison). Elles sont au nom de « Client Moftal » : ni nom, ni téléphone, ni adresse du client (règle 8), donc pas de fiche client ;
  - commandes payées en ligne : elles arrivent déjà dans la gestion, avec les paiements reçus.
- **4.** Le pro règle « Mes heures libres » (dans l'Espace Pro de sa gestion, ou dans Paramètres) : jours et heures, durée d'un rendez-vous, clients en même temps, jours d'absence. Tant qu'il ne l'active pas, rien ne change pour ses clients.
  - Le client choisit une heure libre des 30 prochains jours, au moins une heure à l'avance : le rendez-vous est confirmé tout de suite. Il peut aussi proposer une autre heure ; c'est alors une demande, comme avant.
  - Les rendez-vous déjà écrits dans la gestion (clinique, beauté, juridique, artisan) occupent l'heure. Deux clients ne peuvent pas prendre la même. Un client a au plus 3 rendez-vous à venir chez le même pro.
  - Le client et le pro peuvent annuler : l'autre est prévenu et l'heure redevient libre.
  - Limite : les heures sont celles de l'établissement entier, pas de chaque employé ou médecin.
- **5.** Un client peut noter après un rendez-vous accepté dont le jour est arrivé, une commande livrée, ou un achat payé qu'il a confirmé. Un seul avis à chaque fois. Le pro ne peut pas retirer un avis ; l'admin le peut, sur l'avis lui-même ou dans Admin → Outils → Avis clients. Un patient peut aussi noter sa clinique après une visite, et un élève inscrit (ou son parent) son école. Les anciens avis sans vérification ne s'affichent plus.
- **Limites.** Le rendez-vous ne donne pas le téléphone du client au pro. La clinique retrouve un dossier par le compte Moftal seulement : un patient déjà saisi à la main sans son numéro aura un second dossier. Chez le fournisseur, le stock ne baisse pas tout seul. Les autres métiers (école, transport, restaurant…) ne reçoivent pas encore les rendez-vous de Services dans leur gestion. Une commande dans une autre monnaie que le franc guinéen n'entre pas dans la gestion.

**Mon conseil de départ :** commencer par 1, 2 et 5. Ce sont eux qui créent le lien ; les autres s'appuient dessus.
