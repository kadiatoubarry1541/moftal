# Moftal — Business plan et chiffre d'affaires (version revue, décembre 2026)

> Tous les prix ci-dessous sont **ceux réellement appliqués par la plateforme**
> (`backend/src/routes/payment.js`, `backend/src/routes/MoftalPay.js`), tarif Afrique, en GNF.
> Hors Afrique = toujours le double. Les volumes (nombre de clients) sont des **hypothèses**
> à ajuster selon les chiffres réels de l'espace admin.

---

## 1. Ce que Moftal vend (sources de revenus)

### 1.1 Professionnels — abonnements (après 3 mois d'essai gratuit)

| Formule | Petit secteur | Grand secteur* |
|---|---|---|
| **Visibilité + Rendez-vous** (`visibility`) | 10 000 GNF / mois | 20 000 GNF / mois |
| **Visibilité + Gestion Interne** (`full`) | 15 000 GNF / mois | 30 000 GNF / mois |
| ONG (tarif humanitaire) | 1 000 GNF / mois · 10 000 GNF / an | idem |

\* Grand secteur : clinique, école, fournisseur, entreprise.

### 1.2 Vendeurs Échanges (pas d'essai gratuit)

| Secteur | Prix |
|---|---|
| Primaire / nourriture | 20 000 GNF / mois |
| Secondaire, tertiaire, quaternaire | 50 000 GNF / mois |

### 1.3 Particuliers

| Service | Prix |
|---|---|
| Activation de l'arbre familial | 100 000 GNF (une fois) |
| Professeur IA | 5 000 GNF / mois · 50 000 GNF / an |
| Pass Info Moftal | 5 000 GNF / mois · 50 000 GNF / an |
| Pass Galerie familiale | 5 000 GNF / mois · 50 000 GNF / an (+ packs de points) |
| Accès Reci | 10 000 GNF / an |
| Bibliothèque | 5 000 GNF / an |
| Publicité (bandeau, 30 jours) | 10 000 GNF |
| Publication d'une formation | 10 000 GNF |

### 1.4 Commission sur les paiements

- **Moftal Pay** (paiements reçus par les établissements) : **1 %** prélevé au retrait.

---

## 2. Hypothèses de volume (clients payants en moyenne sur l'année)

| | Année 1 | Année 2 | Année 3 |
|---|---|---|---|
| Pros Visibilité — petit secteur | 80 | 300 | 800 |
| Pros Visibilité — grand secteur | 15 | 60 | 150 |
| Pros Gestion Interne — petit secteur | 20 | 90 | 250 |
| Pros Gestion Interne — grand secteur | 8 | 35 | 90 |
| Vendeurs Échanges (prix moyen 35 000 GNF) | 30 | 120 | 350 |
| Abonnés Professeur IA | 100 | 400 | 1 000 |
| Abonnés Info Moftal | 60 | 250 | 600 |
| Abonnés Galerie | 60 | 250 | 600 |
| Publicités actives par mois | 8 | 25 | 60 |
| Arbres familiaux activés (sur l'année) | 250 | 900 | 2 500 |
| Accès Reci vendus | 400 | 1 500 | 4 000 |
| Abonnements Bibliothèque | 200 | 800 | 2 000 |
| Formations publiées | 80 | 300 | 800 |
| Volume Moftal Pay par mois | 150 M GNF | 600 M GNF | 1,5 Md GNF |

---

## 3. Chiffre d'affaires prévisionnel (millions de GNF)

| Source | Année 1 | Année 2 | Année 3 |
|---|---|---|---|
| Abonnements professionnels | 19,7 | 79,2 | 209,4 |
| Vendeurs Échanges | 12,6 | 50,4 | 147,0 |
| Services aux particuliers | 45,0 | 169,0 | 447,2 |
| Commission Moftal Pay (1 %) | 18,0 | 72,0 | 180,0 |
| **Chiffre d'affaires total** | **95,2** | **370,6** | **983,6** |

Repère : environ 9,5 M, 37 M et 98 M GNF ≈ 9 500 €, 37 000 € et 98 000 € (1 € ≈ 10 000 GNF).

**Trois scénarios (année 3)** : prudent (−50 % de clients) ≈ 490 M GNF ·
central ≈ 980 M GNF · ambitieux (+50 %) ≈ 1,5 Md GNF.

---

## 4. Charges prévisionnelles (millions de GNF)

| Poste | Année 1 | Année 2 | Année 3 |
|---|---|---|---|
| Équipe (agents commerciaux terrain, support) | 48 | 120 | 240 |
| Technique (serveurs, base de données, domaine, e-mails/SMS, IA) | 18 | 36 | 70 |
| Marketing (cartes, affiches, démarchage, publicité) | 20 | 50 | 100 |
| Frais des opérateurs de paiement (~2 % des encaissements) | 2 | 7 | 20 |
| Administratif, juridique, comptabilité | 8 | 15 | 30 |
| **Total charges** | **96** | **228** | **460** |
| **Résultat** | **≈ 0** | **+143** | **+524** |

La rémunération de la fondatrice n'est pas incluse : à ajouter dès l'année 2.
Point mort : environ **120 pros payants + 30 vendeurs** suffisent à couvrir la technique
et le marketing de base de l'année 1.

---

## 5. Besoin de financement

- **Lancement (12 mois)** : ≈ 100 M GNF (≈ 10 000 €) pour couvrir l'année 1 le temps que
  les essais gratuits de 3 mois se transforment en abonnements payants.
- Usage : 50 % équipe terrain, 20 % technique, 20 % marketing, 10 % administratif.
- Pistes : concours et fonds listés dans `docs/EMAILS_CONCOURS_ET_FINANCEMENTS.md`
  et `docs/PARTENAIRES_ET_APPUIS_GUINEE.md`.

---

## 6. Points à corriger avant de présenter ces chiffres

1. **Les prix annuels coûtent plus cher que 12 mois** : Visibilité petit secteur
   240 000 GNF/an contre 10 000 × 12 = 120 000 GNF ; Gestion Interne petit secteur
   490 000 GNF/an contre 180 000 GNF ; Gestion Interne grand secteur 740 000 GNF/an contre 360 000 GNF.
   Un jury le remarquera. Proposition : l'an = 10 mois payés (ex. 100 000 / 200 000 /
   150 000 / 300 000 GNF).
2. **Commission Échanges** : le modèle des commandes indique 5 %, la plateforme prélève 1 %.
   Choisir un seul taux et l'écrire partout.
3. **Gestion Interne « à vie »** à 3 000 000 GNF : à garder ou supprimer (elle réduit les revenus récurrents).
4. **Nom du projet** : certains anciens documents parlent encore des « Enfants d'Adam » ;
   tout présenter sous le nom **Moftal**.
5. Remplacer les hypothèses de la section 2 par les **vrais chiffres** de l'espace admin
   (comptes, pros approuvés, paiements) dès qu'ils existent.
