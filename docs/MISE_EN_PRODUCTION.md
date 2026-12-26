# Mise en production — les 12 points et quoi faire en cas de problème

## Le site est cassé après une mise en ligne

| Partie | Comment revenir en arrière |
|---|---|
| **Site** (pages) | GitHub → **Actions** → « Revenir à la version précédente » → *Run workflow* |
| **Serveur** | Render → le service → **Events** → la dernière version qui marchait → *Rollback* |
| **Base** | Dernier changement numéroté seulement : `npm run migrations annuler` (dossier `backend`), après une sauvegarde. Données perdues : `docs/SAUVEGARDE_ET_RESTAURATION.md` |

Ensuite, corriger dans le code : la prochaine mise en ligne remettrait sinon la version cassée.

## Un ticket « 🚨 Moftal : problème détecté en ligne »

Ouvert par la surveillance (`scripts/surveillance.mjs`), fermé tout seul quand tout remarche.

| Ligne du ticket | Regarder |
|---|---|
| Site | état de l'hébergeur du site, dernière mise en ligne |
| Serveur | Render → *Logs* |
| Base de données | console Neon : base suspendue, quota atteint |
| Certificat HTTPS | hébergeur du domaine → SSL/TLS |
| Sauvegarde de la base | GitHub → Actions → « Sauvegarde de la base » |

## Changer la base de données

Créer `backend/migrations/versions/NNNN_nom.js` (numéro suivant) avec `appliquer(q)` et `annuler(q)`.
Le serveur l'applique au démarrage, une seule fois, en entier ou pas du tout.
Voir l'état : `npm run migrations`.

## Vérifier avant de mettre en ligne

GitHub le fait à chaque envoi, et bloque la mise en ligne du site en cas d'échec : clés oubliées, tests du
serveur, qualité du code, parcours dans un vrai navigateur (`tests/parcours`).
Test de charge, sur un serveur de test : `node tests/charge.mjs http://localhost:5002 100 30`.

## À régler une seule fois, dans les comptes (impossible depuis le code)

1. **Changer les anciennes clés** publiées dans l'historique : liste dans `docs/SUIVI_AMELIORATIONS.md`.
2. **Render → Settings → Auto-Deploy → « After CI Checks Pass »** : sans cela, le serveur se met en ligne même si les tests échouent.
3. **GitHub → Settings → Branches** : règle sur `main` exigeant les vérifications avant la fusion.
4. **Serveur et base de test séparés** (préproduction) : un 2ᵉ service Render et une branche Neon.
5. **Moteurs de recherche** : déclarer moftal.com et envoyer `https://moftal.com/sitemap.xml`.
6. **Mentions légales** : ajouter le nom de l'éditeur, le numéro RCCM et l'adresse.
