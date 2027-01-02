import express from 'express';
import { authenticate, requireAdmin } from '../middleware/auth.js';
import { isInspirAdmin, hasLivresAccess } from '../services/inspirAccess.js';
import Payment from '../models/Payment.js';
import ProfessionalAccount from '../models/ProfessionalAccount.js';
import Professor from '../models/Professor.js';
import User from '../models/User.js';
import { FamilyTree } from '../models/additional.js';
import DeveloppementDon from '../models/DeveloppementDon.js';
import FamilyFund from '../models/FamilyFund.js';
import FamilyFundTransaction from '../models/FamilyFundTransaction.js';
import QuartierFund from '../models/QuartierFund.js';
import ProfessionalWallet from '../models/ProfessionalWallet.js';
import { sequelize } from '../../config/database.js';
import { Op } from 'sequelize';
import {
  sendSubscriptionReceipt,
  sendSubscriptionRenewedEmail,
} from '../services/emailService.js';
import { getGestionInterneAccess } from '../middleware/gestionAccessGuard.js';
import { fondsDe } from '../utils/fondsFamille.js';
import { compteMoftalPayPro } from '../utils/compteMoftalPayPro.js';
import { finAbonnementPaye, DUREES_IA, DUREES_INFO, DUREES_GALERIE, DUREES_RECI } from '../utils/finAbonnement.js';
import { assurerGestion } from '../utils/creerGestion.js';
import { toutOuRien, apresEnregistrement } from '../utils/transactionCommune.js';
import { noterEncaissement, preparerEncaissements } from '../utils/encaissements.js';
import { montantPaiementPro, encaisserPaiementPro, annoncerPaiement } from '../utils/paiementsPro.js';
import { PLAFOND_COMPTE, MESSAGE_PLAFOND, resteAvantPlafond } from '../utils/reglesMoftalPay.js';
import { enregistrerErreur } from '../services/journalErreurs.js';
import { elevesLiesEcole } from './school-management.js';
import { elevesLiesMadrasa } from './madrasa-management.js';

// ─── RÈGLE GÉNÉRALE : hors Afrique = toujours le DOUBLE du tarif Afrique ──────

// ─── Activation arbre familial ────────────────────────────────────────────────
export const PRIX_ACTIVATION_AFRIQUE      = 100000; // GNF
export const PRIX_ACTIVATION_HORS_AFRIQUE = 200000; // GNF (double)

// ─── Accès Reci (annuel) ──────────────────────────────────────────────────────
export const PRIX_RECI_AFRIQUE      = 10000;  // GNF/an
export const PRIX_RECI_HORS_AFRIQUE = 20000;  // GNF/an (double)

// ─── Pass Info Moftal — Activité ─────────────────────────────────────────────
export const PRIX_INFO_MOFTAL_AFRIQUE_MOIS      =  5000; // GNF/mois
export const PRIX_INFO_MOFTAL_AFRIQUE_AN        = 50000; // GNF/an
export const PRIX_INFO_MOFTAL_HORS_AFRIQUE_MOIS = 10000; // GNF/mois (double)
export const PRIX_INFO_MOFTAL_HORS_AFRIQUE_AN   = 100000; // GNF/an  (double)

// ─── Abonnement Professeur IA (Éducation) ────────────────────────────────────
export const PRIX_IA_AFRIQUE_MOIS      =  5000; // GNF/mois
export const PRIX_IA_AFRIQUE_AN        = 50000; // GNF/an
export const PRIX_IA_HORS_AFRIQUE_MOIS = 10000; // GNF/mois (double)
export const PRIX_IA_HORS_AFRIQUE_AN   = 100000; // GNF/an  (double)

// ─── Publication d'annonce de formation (Éducation) ──────────────────────────
// Le prof paie pour publier son appel de formation (1 semaine à 1 mois)
// Les apprenants contactent le prof directement — aucun paiement sur la plateforme
export const PRIX_PUBLICATION_FORMATION_AFRIQUE      = 10000; // GNF
export const PRIX_PUBLICATION_FORMATION_HORS_AFRIQUE = 20000; // GNF (double)

// ─── Publicité (bandeau qui défile — page Famille) ───────────────────────────
// 30 jours de visibilité par paiement, approuvée par un admin avant paiement
export const PRIX_PUBLICITE_AFRIQUE      = 10000; // GNF/mois
export const PRIX_PUBLICITE_HORS_AFRIQUE = 20000; // GNF/mois (double)

// ─── Pass Galerie Familiale ───────────────────────────────────────────────────
export const PRIX_GALERIE_AFRIQUE_MOIS      =  5000; // GNF/mois
export const PRIX_GALERIE_AFRIQUE_AN        = 50000; // GNF/an
export const PRIX_GALERIE_HORS_AFRIQUE_MOIS = 10000; // GNF/mois (double)
export const PRIX_GALERIE_HORS_AFRIQUE_AN   = 100000; // GNF/an  (double)

// Anciens alias (compatibilité)
export const PRIX_OUTILS_AFRIQUE      = PRIX_INFO_MOFTAL_AFRIQUE_AN;
export const PRIX_OUTILS_HORS_AFRIQUE = PRIX_INFO_MOFTAL_HORS_AFRIQUE_AN;

// ─── Abonnement des professionnels (page Services) — après 3 mois gratuits ────
// Prix par mois (GNF), fixés par la propriétaire :
//  - Visibilité + Gestion Interne : écoles 15 000, tous les autres (santé comprise) 20 000 ;
//  - Visibilité + Rendez-vous : tarifs d'origine (10 000 ; 20 000 pour les grands
//    établissements ; 1 000 pour les ONG), jamais plus que la formule complète.
export const PRIX_PRO_MOIS = { ecole: 15000, autre: 20000 };
export const PRIX_VISIBILITE_MOIS = { ngo: 1000, clinic: 20000, supplier: 20000, enterprise: 20000, school: 15000, madrasa: 15000, autre: 10000 };
// Professeur et médecin indépendants : Visibilité seulement, 10 000 (prix « autre »)
const PERIODE_PROFESSEUR = { professeur_mois: 'mois', professeur_3mois: 'troisMois', professeur_an: 'an' };
const TYPES_ECOLE = ['school', 'madrasa'];

// ─── Vendeurs Échange (moftal_vendor) — prix par mois et par secteur ─────────
// (3 mois gratuits et mêmes règles que les autres professionnels, voir utils/lancement.js)
export const PRIX_VENDEUR_ECHANGE = {
  primaire:    20000,
  nourriture:  20000, // rattaché au secteur primaire
  secondaire:  50000,
  tertiaire:   50000,
  quaternaire: 50000,
};

// ─── Abonnement Bibliothèque (lire les livres publiés sur Inspir) ─────────────
export const PRIX_LIVRES_AFRIQUE_AN      = 5000;  // GNF/an
export const PRIX_LIVRES_HORS_AFRIQUE_AN = 10000; // GNF/an (double)

// ─── Packs de points Galerie Familiale ───────────────────────────────────────
// Clé = nombre de points. Prix Afrique / prix hors Afrique (double).
// Les points sont valables 1 MOIS à partir de l'achat.
export const PACKS_POINTS_GALERIE = {
  10:  { points: 10,  afrique: 5000,   horsAfrique: 10000  },
  20:  { points: 20,  afrique: 10000,  horsAfrique: 20000  },
  100: { points: 100, afrique: 50000,  horsAfrique: 100000 },
  210: { points: 210, afrique: 100000, horsAfrique: 200000 },
};

function getPrixReci(pays) {
  return estAfricain(pays) ? PRIX_RECI_AFRIQUE : PRIX_RECI_HORS_AFRIQUE;
}

function getPrixInfoMoftal(pays, periode) {
  // periode = 'mois' ou 'an'
  if (periode === 'mois') {
    return estAfricain(pays) ? PRIX_INFO_MOFTAL_AFRIQUE_MOIS : PRIX_INFO_MOFTAL_HORS_AFRIQUE_MOIS;
  }
  return estAfricain(pays) ? PRIX_INFO_MOFTAL_AFRIQUE_AN : PRIX_INFO_MOFTAL_HORS_AFRIQUE_AN;
}

function getPrixGalerie(pays, periode) {
  if (periode === 'mois') {
    return estAfricain(pays) ? PRIX_GALERIE_AFRIQUE_MOIS : PRIX_GALERIE_HORS_AFRIQUE_MOIS;
  }
  return estAfricain(pays) ? PRIX_GALERIE_AFRIQUE_AN : PRIX_GALERIE_HORS_AFRIQUE_AN;
}

function getPrixOutils(pays) {
  return getPrixInfoMoftal(pays, 'an');
}

function getPrixIA(pays, periode) {
  if (periode === 'mois') {
    return estAfricain(pays) ? PRIX_IA_AFRIQUE_MOIS : PRIX_IA_HORS_AFRIQUE_MOIS;
  }
  return estAfricain(pays) ? PRIX_IA_AFRIQUE_AN : PRIX_IA_HORS_AFRIQUE_AN;
}

function getSecteur(type) {
  return TYPES_ECOLE.includes(type) ? 'ecole' : 'autre';
}

/** Prix d'une période selon la formule : 3 mois = 3 × le mois ; un an = 10 mois (2 mois offerts). */
export function getPrixPro(type, periode, pays, formule = 'full') {
  const nbMois = { mois: 1, troisMois: 3, an: 10 }[periode] || 1;
  const mois = formule === 'visibility'
    ? PRIX_VISIBILITE_MOIS[type] ?? PRIX_VISIBILITE_MOIS.autre
    : PRIX_PRO_MOIS[getSecteur(type)];
  return mois * nbMois * (estAfricain(pays) ? 1 : 2);
}

/** Formule facturée à un compte : la sienne, ou la complète s'il l'a payée à part. */
const formuleDe = (compte) => {
  const { gestionInterneValidUntil: gi, subscriptionValidUntil: vis } = compte;
  return compte.planType === 'visibility' && !(gi && vis && new Date(gi) >= new Date(vis)) ? 'visibility' : 'full';
};

/** Prix du mois d'un compte (un vendeur Échange paie le prix de son secteur). */
const prixMoisCompte = (compte, pays) => compte.type === 'moftal_vendor'
  ? getPrixVendeurEchange(compte.subSector, pays)
  : getPrixPro(compte.type, 'mois', pays, formuleDe(compte));

function getPrixVendeurEchange(subSector, pays) {
  const base = PRIX_VENDEUR_ECHANGE[subSector] || PRIX_VENDEUR_ECHANGE.secondaire;
  return estAfricain(pays) ? base : base * 2;
}

function getPrixLivres(pays) {
  return estAfricain(pays) ? PRIX_LIVRES_AFRIQUE_AN : PRIX_LIVRES_HORS_AFRIQUE_AN;
}

// Calcule la date d'expiration selon la période payée
// depuis : fin actuelle de l'abonnement — un renouvellement anticipé s'ajoute
// au temps restant au lieu de le faire perdre.
function calculerExpiration(periode, depuis = null) {
  const fin = depuis ? new Date(depuis) : null;
  const d = fin && !isNaN(fin) && fin > new Date() ? fin : new Date();
  if (periode === 'mois')      { d.setMonth(d.getMonth() + 1); }
  if (periode === 'troisMois') { d.setMonth(d.getMonth() + 3); }
  if (periode === 'an')        { d.setFullYear(d.getFullYear() + 1); }
  return d;
}

// ── Régularisation (compte bloqué pour impayé, Visibilité/Gestion Interne) ──
// Seulement pour un compte bloqué par l'admin. L'essai gratuit de 3 mois n'est
// jamais dû ; au-delà, TOUS les mois impayés doivent être réglés avant de débloquer le compte — pas de
// nouvel abonnement "propre" tant que la dette n'est pas payée.
// aLaDate : date de l'ouverture du paiement — les mois crédités sont ceux qui
// ont été facturés, même si la confirmation arrive plus tard.
function calculerMoisDus(proAccount, aLaDate = new Date()) {
  const maintenant = new Date(aLaDate);
  const depart = proAccount.subscriptionValidUntil ? new Date(proAccount.subscriptionValidUntil) : maintenant;
  if (depart > maintenant) return 0; // suspendu par l'admin pendant une période gratuite ou payée
  let mois = (maintenant.getFullYear() - depart.getFullYear()) * 12 + (maintenant.getMonth() - depart.getMonth());
  if (maintenant.getDate() > depart.getDate()) mois += 1;
  return Math.max(1, mois);
}

// Tous les pays africains (nom complet et codes ISO courants)
const PAYS_AFRICAINS = new Set([
  // Afrique de l'Ouest
  'guinée','guinea','guinee','GN','SN','sénégal','senegal','mali','ML','burkina faso','BF',
  'côte d\'ivoire','cote d\'ivoire','ivory coast','CI','ghana','GH','nigeria','NG',
  'niger','NE','togo','TG','bénin','benin','BJ','liberia','LR','sierra leone','SL',
  'gambie','gambia','GM','guinée-bissau','guinea-bissau','GW','cap-vert','cape verde','CV',
  'mauritanie','mauritania','MR',
  // Afrique Centrale
  'cameroun','cameroon','CM','congo','CG','rdc','rd congo','congo-kinshasa',
  'république démocratique du congo','democratic republic of the congo','CD',
  'gabon','GA','guinée équatoriale','equatorial guinea','GQ','centrafrique',
  'central african republic','CF','tchad','chad','TD','sao tome','ST',
  // Afrique de l'Est
  'éthiopie','ethiopia','ET','kenya','KE','tanzanie','tanzania','TZ',
  'ouganda','uganda','UG','rwanda','RW','burundi','BI','somalie','somalia','SO',
  'djibouti','DJ','érythrée','eritrea','ER','soudan','sudan','SD','soudan du sud',
  'south sudan','SS','madagascar','MG','comores','comoros','KM',
  'seychelles','SC','maurice','mauritius','MU','mozambique','MZ','malawi','MW',
  'zambie','zambia','ZM','zimbabwe','ZW',
  // Afrique du Nord
  'algérie','algeria','DZ','maroc','morocco','MA','tunisie','tunisia','TN',
  'libye','libya','LY','égypte','egypt','EG','soudan','sudan',
  // Afrique Australe
  'afrique du sud','south africa','ZA','namibie','namibia','NA','botswana','BW',
  'lesotho','LS','eswatini','swaziland','SZ','angola','AO',
]);

function estAfricain(pays) {
  if (!pays) return true; // si pas de pays renseigné → prix africain par défaut
  // Comparaison exacte (sans accents ni majuscules). Avant, une simple
  // ressemblance suffisait : « Canada » contient « na », « Espagne » contient
  // « gn »… et presque tous les pays payaient le tarif africain.
  const simple = (x) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const p = simple(pays);
  for (const a of PAYS_AFRICAINS) {
    if (p === simple(a)) return true;
  }
  return false;
}

function getPrixActivation(pays) {
  return estAfricain(pays) ? PRIX_ACTIVATION_AFRIQUE : PRIX_ACTIVATION_HORS_AFRIQUE;
}

const router = express.Router();

/**
 * GET /api/payment/acces-outils
 * Vérifie si l'utilisateur a un pass Info Moftal actif (mensuel ou annuel)
 */
router.get('/acces-outils', authenticate, async (req, res) => {
  try {
    // Chaque paiement prolonge le précédent (renouveler en avance ne fait rien perdre)
    const { fin, dernier } = await finAbonnementPaye(req.user.numeroH, DUREES_INFO);
    const aAcces = !!fin && fin > new Date();
    res.json({ success: true, aAcces, expireAt: aAcces ? fin : null, type: !aAcces ? null : dernier.purpose === 'publication_outil_mois' ? 'mensuel' : 'annuel' });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

/**
 * GET /api/payment/prix-compte-pro?proId=...
 * Retourne tous les prix (visibilité + gestion interne) pour un compte pro donné
 */
router.get('/prix-compte-pro', authenticate, async (req, res) => {
  try {
    const { proId } = req.query;
    if (!proId) return res.status(400).json({ success: false, message: 'proId requis.' });

    const proAcc = await ProfessionalAccount.findByPk(proId);
    if (!proAcc) return res.status(404).json({ success: false, message: 'Compte introuvable.' });

    const pays = req.user?.pays || '';
    const secteur = getSecteur(proAcc.type);
    const afrique = estAfricain(pays);

    res.json({
      success: true,
      secteur,
      zone: afrique ? 'afrique' : 'hors_afrique',
      type: proAcc.type,
      visibilite: {
        mois:      getPrixPro(proAcc.type, 'mois', pays, 'visibility'),
        troisMois: getPrixPro(proAcc.type, 'troisMois', pays, 'visibility'),
        an:        getPrixPro(proAcc.type, 'an', pays, 'visibility'),
      },
      gestionInterne: {
        mois:      getPrixPro(proAcc.type, 'mois', pays),
        troisMois: getPrixPro(proAcc.type, 'troisMois', pays),
        an:        getPrixPro(proAcc.type, 'an', pays),
      },
    });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

/**
 * GET /api/payment/prix-regularisation?proId=...
 * Retourne le montant à payer pour débloquer un compte (tous les mois
 * consommés impayés, hors essai gratuit — voir calculerMoisDus).
 */
router.get('/prix-regularisation', authenticate, async (req, res) => {
  try {
    const { proId } = req.query;
    if (!proId) return res.status(400).json({ success: false, message: 'proId requis.' });

    const proAcc = await ProfessionalAccount.findByPk(proId);
    if (!proAcc) return res.status(404).json({ success: false, message: 'Compte introuvable.' });
    if (proAcc.subscriptionStatus !== 'blocked') {
      return res.json({ success: true, bloque: false, moisDus: 0, montant: 0 });
    }

    const pays = req.user?.pays || '';
    const moisDus = calculerMoisDus(proAcc);
    const tarifMensuel = prixMoisCompte(proAcc, pays);

    res.json({ success: true, bloque: true, moisDus, tarifMensuel, montant: tarifMensuel * moisDus });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

/**
 * GET /api/payment/prix-vendeur-echange?proId=...
 * Retourne le prix mensuel d'abonnement pour un compte vendeur Échange donné
 */
router.get('/prix-vendeur-echange', authenticate, async (req, res) => {
  try {
    const { proId } = req.query;
    if (!proId) return res.status(400).json({ success: false, message: 'proId requis.' });

    const vendorAcc = await ProfessionalAccount.findByPk(proId);
    if (!vendorAcc || vendorAcc.type !== 'moftal_vendor') {
      return res.status(404).json({ success: false, message: 'Compte vendeur Échange introuvable.' });
    }

    const pays = req.user?.pays || '';
    const estAf = estAfricain(pays);
    res.json({
      success: true,
      mois: getPrixVendeurEchange(vendorAcc.subSector, pays),
      subSector: vendorAcc.subSector,
      zone: estAf ? 'afrique' : 'hors_afrique',
      label: estAf ? 'Tarif Afrique' : 'Tarif international',
    });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

/**
 * GET /api/payment/acces-gestion-interne
 * Vérifie si l'utilisateur a accès à la Gestion Interne :
 * - soit dans la période d'essai gratuite (3 mois après approbation du compte)
 * - soit a payé à vie (gestion_interne_vie)
 */
router.get('/acces-gestion-interne', authenticate, async (req, res) => {
  try {
    // ?tenantCode= : l'accès de CET établissement (un propriétaire peut en avoir plusieurs)
    const tenantCode = typeof req.query.tenantCode === 'string' && /^[\w-]{2,60}$/.test(req.query.tenantCode) ? req.query.tenantCode : null;
    const access = await getGestionInterneAccess(req.user.numeroH, tenantCode);
    const proAccount = access.proAccount;

    if (!proAccount) {
      return res.json({ success: true, aAcces: false, mode: 'aucun_compte', message: 'Aucun compte professionnel approuvé.' });
    }

    const maintenant = new Date();
    const joursRestants = access.aAcces && access.validUntil
      ? Math.max(0, Math.ceil((access.validUntil.getTime() - maintenant.getTime()) / (1000 * 60 * 60 * 24)))
      : access.aAcces && access.giValidUntil
      ? Math.max(0, Math.ceil((access.giValidUntil.getTime() - maintenant.getTime()) / (1000 * 60 * 60 * 24)))
      : 0;


    res.json({
      success: true,
      aAcces: access.aAcces,
      mode: access.mode,
      joursRestants,
      finEssai: proAccount.isTrial ? access.validUntil : null,
      finGestionInterne: access.giValidUntil,
      prixVie: 3000000,
      // Exactement le prix qui sera encaissé (selon le métier, double hors Afrique)
      prixMois: getPrixPro(proAccount.type, 'mois', req.user?.pays),
      prixTroisMois: getPrixPro(proAccount.type, 'troisMois', req.user?.pays),
      prixAn: getPrixPro(proAccount.type, 'an', req.user?.pays),
      proId: proAccount.id,
    });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

/**
 * GET /api/payment/acces-galerie
 * Vérifie si l'utilisateur a un pass Galerie Familiale actif (mensuel ou annuel)
 */
router.get('/acces-galerie', authenticate, async (req, res) => {
  try {
    // Chaque paiement prolonge le précédent (renouveler en avance ne fait rien perdre)
    const { fin, dernier } = await finAbonnementPaye(req.user.numeroH, DUREES_GALERIE);
    const aAcces = !!fin && fin > new Date();
    res.json({ success: true, aAcces, expireAt: aAcces ? fin : null, type: !aAcces ? null : dernier.purpose === 'galerie_pass_mois' ? 'mensuel' : 'annuel' });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

/**
 * GET /api/payment/prix-reci
 * Retourne le prix d'accès annuel à Reci selon le pays de l'utilisateur
 */
router.get('/prix-reci', authenticate, (req, res) => {
  const pays = req.user?.pays || '';
  const prix = getPrixReci(pays);
  const estAf = estAfricain(pays);
  res.json({
    success: true,
    prix,
    zone: estAf ? 'afrique' : 'hors_afrique',
    label: estAf ? 'Tarif Afrique' : 'Tarif international',
  });
});

/**
 * GET /api/payment/acces-reci
 * Vérifie si l'utilisateur a un accès Reci actif (paiement < 1 an)
 */
router.get('/acces-reci', authenticate, async (req, res) => {
  try {
    // Chaque paiement prolonge le précédent (renouveler en avance ne fait rien perdre)
    const { fin } = await finAbonnementPaye(req.user.numeroH, DUREES_RECI);
    const aAcces = !!fin && fin > new Date();
    res.json({ success: true, aAcces, expireAt: aAcces ? fin : null });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

/**
 * GET /api/payment/prix-outils
 * Retourne les prix du pass Info Moftal (mensuel + annuel) selon le pays
 */
router.get('/prix-outils', authenticate, (req, res) => {
  const pays = req.user?.pays || '';
  const estAf = estAfricain(pays);
  res.json({
    success: true,
    mois: getPrixInfoMoftal(pays, 'mois'),
    an:   getPrixInfoMoftal(pays, 'an'),
    zone:  estAf ? 'afrique' : 'hors_afrique',
    label: estAf ? 'Tarif Afrique' : 'Tarif international',
  });
});

/**
 * GET /api/payment/acces-ia
 * Vérifie si l'utilisateur a un abonnement Professeur IA actif
 */
router.get('/acces-ia', authenticate, async (req, res) => {
  try {
    // Chaque pass prolonge le précédent (mensuel ou annuel)
    const { fin, dernier } = await finAbonnementPaye(req.user.numeroH, DUREES_IA);
    const aAcces = !!fin && fin > new Date();
    const type = aAcces && dernier ? (dernier.purpose === 'subscription_ia_mois' ? 'mensuel' : 'annuel') : null;
    res.json({ success: true, aAcces, expireAt: aAcces ? fin : null, type });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

/**
 * GET /api/payment/prix-ia
 * Retourne les prix de l'abonnement Professeur IA selon le pays
 */
router.get('/prix-ia', authenticate, (req, res) => {
  const pays = req.user?.pays || '';
  const estAf = estAfricain(pays);
  res.json({
    success: true,
    mois: getPrixIA(pays, 'mois'),
    an:   getPrixIA(pays, 'an'),
    zone:  estAf ? 'afrique' : 'hors_afrique',
    label: estAf ? 'Tarif Afrique' : 'Tarif international',
  });
});

/**
 * GET /api/payment/prix-galerie-points
 * Retourne tous les packs de points galerie avec le prix selon le pays
 */
router.get('/prix-galerie-points', authenticate, (req, res) => {
  const pays = req.user?.pays || '';
  const estAf = estAfricain(pays);
  const packs = Object.values(PACKS_POINTS_GALERIE).map(p => ({
    points: p.points,
    prix:   estAf ? p.afrique : p.horsAfrique,
  }));
  res.json({
    success: true,
    packs,
    zone:  estAf ? 'afrique' : 'hors_afrique',
    label: estAf ? 'Tarif Afrique' : 'Tarif international',
    duree: '1 mois à partir de l\'achat',
  });
});

/**
 * GET /api/payment/prix-activation
 * Retourne le prix d'activation de l'arbre selon le pays de l'utilisateur
 */
router.get('/prix-activation', authenticate, (req, res) => {
  const pays = req.user?.pays || '';
  const prix = getPrixActivation(pays);
  const estAf = estAfricain(pays);
  res.json({
    success: true,
    prix,
    zone: estAf ? 'afrique' : 'hors_afrique',
    label: estAf ? 'Tarif Afrique' : 'Tarif international',
  });
});

/**
 * Calcule le montant réel côté serveur pour un objet de paiement donné —
 * ne JAMAIS faire confiance au montant envoyé par le frontend.
 * Retourne { amount } ou { error: message }.
 */
// Dépôt pro : relatedId = « montant » ou « montant:idDuCompte » (propriétaire de
// plusieurs établissements : le dépôt va sur celui qui est affiché).
const compteDuDepot = (relatedId) => String(relatedId || '').split(':')[1] || null;

export async function computeAmountForPurpose(purpose, relatedId, user) {
  const pays = user?.pays || '';
  let amount = null;

  if (purpose === 'activation_famille') amount = getPrixActivation(pays);
  if (purpose === 'acces_reci') amount = getPrixReci(pays);
  // Pass Info Moftal mensuel ou annuel
  if (purpose === 'publication_outil_mois') amount = getPrixInfoMoftal(pays, 'mois');
  if (purpose === 'publication_outil_an' || purpose === 'publication_outil_pass') amount = getPrixInfoMoftal(pays, 'an');
  if (purpose === 'subscription_ia_mois') amount = getPrixIA(pays, 'mois');
  if (purpose === 'subscription_ia_an') amount = getPrixIA(pays, 'an');
  // Abonnement Bibliothèque Inspir (lire les livres)
  if (purpose === 'subscription_livres_an') amount = getPrixLivres(pays);
  // Achat de points Galerie Familiale (relatedId = nombre de points ex: '10', '20', '100', '210')
  if (purpose === 'galerie_points') {
    const nbPoints = parseInt(relatedId);
    const pack = PACKS_POINTS_GALERIE[nbPoints];
    if (!pack) return { error: 'Pack de points invalide. Choisir : 10, 20, 100 ou 210 points.' };
    amount = estAfricain(pays) ? pack.afrique : pack.horsAfrique;
  }
  // Abonnements d'un compte pro : seulement par son propriétaire (ou un admin),
  // et un compte bloqué doit d'abord régler sa dette (régularisation).
  const PAIEMENTS_COMPTE_PRO = ['subscription_pro', 'visibilite_mois', 'visibilite_3mois', 'visibilite_an', 'gestion_mois', 'gestion_3mois', 'gestion_an', 'regularisation'];
  if (PAIEMENTS_COMPTE_PRO.includes(purpose) && relatedId) {
    const compte = await ProfessionalAccount.findByPk(relatedId);
    if (!compte) return { error: 'Compte professionnel requis.' };
    const role = String(user?.role || '').toLowerCase();
    const estAdmin = user?.isMasterAdmin || role === 'admin' || role === 'super-admin';
    if (!estAdmin && compte.ownerNumeroH !== user?.numeroH) return { error: 'Ce compte professionnel ne vous appartient pas.' };
    if (compte.subscriptionStatus === 'blocked' && purpose !== 'regularisation') {
      return { error: 'Ce compte est bloqué pour impayé : réglez d\'abord les mois dus (régularisation).' };
    }
  }

  // Ancien abonnement mensuel simple (compatibilité)
  if (purpose === 'subscription_pro') {
    const proAcc = relatedId ? await ProfessionalAccount.findByPk(relatedId) : null;
    if (!proAcc) return { error: 'Compte professionnel requis.' };
    amount = prixMoisCompte(proAcc, pays);
  }

  // ── Visibilité seulement (profil public) — relatedId = ID du compte pro ──
  if (['visibilite_mois', 'visibilite_3mois', 'visibilite_an'].includes(purpose)) {
    const proAcc = relatedId ? await ProfessionalAccount.findByPk(relatedId) : null;
    if (!proAcc) return { error: 'Compte professionnel requis.' };
    const periode = purpose === 'visibilite_mois' ? 'mois' : purpose === 'visibilite_3mois' ? 'troisMois' : 'an';
    amount = getPrixPro(proAcc.type, periode, pays, 'visibility');
  }

  // ── Gestion Interne (inclut visibilité) ───────────────────────────────────
  if (['gestion_mois', 'gestion_3mois', 'gestion_an'].includes(purpose)) {
    const proAcc = relatedId ? await ProfessionalAccount.findByPk(relatedId) : null;
    if (!proAcc) return { error: 'Compte professionnel requis.' };
    const periode = purpose === 'gestion_mois' ? 'mois' : purpose === 'gestion_3mois' ? 'troisMois' : 'an';
    amount = getPrixPro(proAcc.type, periode, pays);
  }

  // ── Régularisation d'un compte bloqué (Visibilité/Gestion Interne) ────────
  // Tous les mois consommés impayés doivent être payés — pas de nouvel
  // abonnement tant que cette dette n'est pas réglée.
  if (purpose === 'regularisation') {
    const proAcc = relatedId ? await ProfessionalAccount.findByPk(relatedId) : null;
    if (!proAcc) return { error: 'Compte professionnel requis.' };
    if (proAcc.subscriptionStatus !== 'blocked') return { error: 'Ce compte n\'est pas bloqué.' };
    const moisDus = calculerMoisDus(proAcc);
    if (!moisDus) return { error: "Ce compte a été suspendu par l'administrateur : il n'y a rien à payer, contactez-le." };
    const tarifMensuel = prixMoisCompte(proAcc, pays);
    amount = tarifMensuel * moisDus;
  }

  // ── Abonnement d'un professeur indépendant (Visibilité) — relatedId = sa fiche ──
  if (PERIODE_PROFESSEUR[purpose]) {
    const fiche = await Professor.findOne({ where: { numeroH: user?.numeroH || '', isActive: true } });
    if (!fiche || fiche.id !== relatedId) return { error: 'Votre inscription de professeur doit être validée avant de payer.' };
    amount = getPrixPro('professor', PERIODE_PROFESSEUR[purpose], pays, 'visibility');
  }

  // ── Abonnement vendeur Échange (mensuel) ──────────────────────────────────
  if (purpose === 'vendeur_mois') {
    const vendorAcc = relatedId ? await ProfessionalAccount.findByPk(relatedId) : null;
    if (!vendorAcc || vendorAcc.type !== 'moftal_vendor') return { error: 'Compte vendeur Échange requis.' };
    amount = getPrixVendeurEchange(vendorAcc.subSector, pays);
  }

  // Gestion Interne à vie (ancienne formule — compatibilité)
  if (purpose === 'gestion_interne_vie') amount = 3000000;

  // Publication d'annonce de formation — relatedId = durée choisie en jours
  if (purpose === 'publication_formation') {
    amount = estAfricain(pays) ? PRIX_PUBLICATION_FORMATION_AFRIQUE : PRIX_PUBLICATION_FORMATION_HORS_AFRIQUE;
  }

  // Publicité (bandeau Famille) — relatedId = id de la publicité, doit être approuvée par un admin
  if (purpose === 'publication_pub') {
    if (!relatedId) return { error: 'Publicité requise.' };
    const [pub] = await sequelize.query(
      `SELECT id, numero_h, statut FROM publicites WHERE id = :id LIMIT 1`,
      { replacements: { id: relatedId }, type: sequelize.QueryTypes.SELECT }
    ).catch(() => [null]);
    if (!pub) return { error: 'Publicité introuvable.' };
    if (pub.numero_h !== user?.numeroH) return { error: 'Cette publicité ne vous appartient pas.' };
    if (pub.statut !== 'approuve') return { error: 'Cette publicité doit être approuvée par un administrateur avant paiement.' };
    amount = estAfricain(pays) ? PRIX_PUBLICITE_AFRIQUE : PRIX_PUBLICITE_HORS_AFRIQUE;
  }

  // Dépôt Moftal Pay (compte famille, wallet pro ou compte Zakat) — montant choisi
  // par l'utilisateur lui-même pour recharger son propre compte. relatedId = montant
  // demandé (en GNF).
  if (purpose === 'wallet_depot_famille' || purpose === 'wallet_depot_pro' || purpose === 'wallet_depot_zakat') {
    const montantDepot = parseInt(relatedId, 10);
    if (!montantDepot || montantDepot < 1000) {
      return { error: 'Montant minimum de dépôt : 1 000 GNF.' };
    }
    // Jamais d'encaissement sans compte pour recevoir l'argent
    if (purpose === 'wallet_depot_famille') {
      const { fund } = await fondsDe(user);
      if (!fund) return { error: 'Aucun compte famille actif : créez d\'abord le compte de votre famille.' };
    }
    if (purpose === 'wallet_depot_pro') {
      const pro = await compteMoftalPayPro(user?.numeroH, compteDuDepot(relatedId));
      if (!pro) return { error: 'Aucun compte Moftal Pay Pro (formule Visibilité + Gestion Interne) pour recevoir ce dépôt.' };
      if (montantDepot > await resteAvantPlafond(pro.id)) return { error: `Votre compte Moftal Pay est limité à ${PLAFOND_COMPTE.toLocaleString('fr-FR')} GNF.` };
    }
    amount = montantDepot;
  }

  // La Zakat ne se paie plus par Moftal : le donateur la remet lui-même à la
  // personne choisie (routes/zakat.js). Un paiement déjà ouvert est encore crédité.
  if (purpose === 'zakat_don_pauvre') return { error: 'Choisissez la personne dans la liste et donnez-lui directement.' };

  // Dépôt Compte Solidarité (quartier/sous-préfecture) — relatedId encodé
  // "scope:location:montant" car ce dépôt ne concerne pas l'auteur du paiement
  // lui-même (pas de compte perso) mais un lieu. La répartition (50% santé /
  // 20% orphelins / 30% développement bloqué) est automatique, le donateur
  // ne choisit plus de catégorie.
  if (purpose === 'wallet_depot_quartier_fund') {
    const parts = String(relatedId || '').split(':');
    const montantDepot = parseInt(parts[2], 10);
    if (!montantDepot || montantDepot < 1000) {
      return { error: 'Montant minimum de dépôt : 1 000 GNF.' };
    }
    const fundQuartier = (parts[0] && parts[1])
      ? await QuartierFund.findOne({ where: { scope: parts[0], location: parts[1].toLowerCase(), isActive: true } })
      : null;
    if (!fundQuartier) return { error: 'Ce Compte Solidarité n\'existe pas (ou plus).' };
    amount = montantDepot;
  }

  // Paiement en ligne d'un frais scolaire — relatedId = id du frais.
  // 'school_fee' : frais d'une école (school_fees) ; 'madrasa_fee' : frais d'une
  // madrasa (madrasa_fees). Le montant vient toujours du frais enregistré côté
  // gestion interne, jamais du frontend, et seul un membre actif relié à l'élève
  // concerné (dans le même établissement) peut payer.
  if (purpose === 'school_fee' || purpose === 'madrasa_fee') {
    const estMadrasa = purpose === 'madrasa_fee';
    const feeId = parseInt(relatedId, 10);
    if (!feeId) return { error: 'Frais introuvable.' };
    const [fee] = await sequelize.query(
      `SELECT * FROM ${estMadrasa ? 'madrasa_fees' : 'school_fees'} WHERE id=:id LIMIT 1`,
      { replacements: { id: feeId }, type: sequelize.QueryTypes.SELECT }
    );
    if (!fee) return { error: 'Frais introuvable.' };
    if (fee.est_paye) return { error: 'Ce frais est déjà payé.' };
    const lies = estMadrasa
      ? await elevesLiesMadrasa(fee.tenant_code, user?.numeroH)
      : await elevesLiesEcole(fee.tenant_code, user?.numeroH);
    if (!lies.some(e => e.id === fee.student_id)) return { error: 'Vous n\'êtes pas autorisé à payer ce frais.' };
    // Déjà réglé en partie au guichet : seul le reste est demandé au parent
    amount = Math.round(+fee.montant - (+fee.montant_paye || 0));
    if (amount <= 0) return { error: 'Ce frais est déjà payé.' };
    // Vérifié AVANT de payer : l'argent doit pouvoir arriver chez l'établissement
    const etablissement = await compteEtablissement(fee.tenant_code);
    if (!etablissement) return { error: 'Cet établissement ne peut pas encore recevoir de paiement en ligne.' };
    if (amount > await resteAvantPlafond(etablissement.id)) return { error: MESSAGE_PLAFOND };
  }

  // Don « Développement » préparé par /api/developpement/donate — relatedId = id
  // du don en attente ; le montant vient toujours du don enregistré.
  if (purpose === 'don_developpement') {
    const don = relatedId ? await DeveloppementDon.findByPk(relatedId).catch(() => null) : null;
    if (!don) return { error: 'Don introuvable.' };
    if (don.numeroH !== user?.numeroH) return { error: 'Ce don ne vous appartient pas.' };
    if (don.statut === 'paye') return { error: 'Ce don est déjà payé.' };
    amount = Math.round(Number(don.amount));
  }

  // Client → établissement : paiement préparé par /api/paiement-pro (montant enregistré)
  if (purpose === 'paiement_pro') return montantPaiementPro(relatedId, user?.numeroH);

  if (!amount || !purpose) return { error: 'Montant et objet requis' };
  return { amount };
}

async function commandeRestaurantPayee(p) {
  const { preparerColonnesCommandeSite } = await import('./pro-public.js');
  await preparerColonnesCommandeSite();
  await sequelize.query(
    `INSERT INTO resto_orders (tenant_code, items, total, type_service, type_paiement, notes, statut, client_nom, client_telephone, adresse_livraison, source)
     VALUES (:code, CAST(:items AS JSONB), :total, :service, 'moftal_pay', :notes, 'nouvelle', :nom, :tel, :adresse, 'site')`,
    { replacements: {
      code: p.tenant_code, items: JSON.stringify(p.articles.map(({ nom, prix, quantite }) => ({ nom, prix, quantite }))), total: p.montant,
      service: p.mode_service || 'emporter', notes: ['Déjà payé (Moftal Pay)', p.mode_service === 'livraison' && 'Moftal vient chercher', p.motif].filter(Boolean).join(' — '),
      nom: `Commande Moftal ${p.id.slice(0, 6).toUpperCase()}`, tel: null, adresse: null,
    } });
}

/** Marque posée en même temps que l'encaissement, effacée en même temps que le déblocage. */
export const DEBLOCAGE_EN_COURS = 'Déblocage en cours';

/**
 * Débloque ce qui a été payé, une seule fois : le crédit et la marque « débloqué »
 * sont enregistrés ensemble. Un arrêt du serveur au milieu ne laisse donc rien à
 * moitié fait, et relancer est toujours sans danger.
 * Renvoie true (débloqué), 'deja' (l'était déjà) ou false (échec : « à traiter »).
 */
export async function debloquerPaiement(payment) {
  try {
    // Table créée avant l'opération commune (une annulation l'effacerait)
    if (payment.purpose === 'school_fee') await preparerEncaissements();
    return await toutOuRien(sequelize, async () => {
      const [ligne] = await sequelize.query(
        `SELECT deblocage_erreur FROM payments WHERE id = :id AND status = 'completed' FOR UPDATE`,
        { replacements: { id: payment.id }, type: sequelize.QueryTypes.SELECT }
      );
      if (!ligne?.deblocage_erreur) return 'deja';
      await handlePostPayment(payment);
      await sequelize.query(`UPDATE payments SET deblocage_erreur = NULL WHERE id = :id`, { replacements: { id: payment.id } });
      return true;
    });
  } catch (err) {
    const raison = String(err.message || err).slice(0, 1000);
    console.error(`🚨 PAIEMENT ENCAISSÉ NON DÉBLOQUÉ — ${payment.txRef} (${payment.purpose}) : ${raison}`);
    await sequelize.query(
      `UPDATE payments SET deblocage_erreur = :e WHERE id = :id AND deblocage_erreur IS NOT NULL`,
      { replacements: { e: raison, id: payment.id } }
    ).catch(() => {});
    // L'admin est prévenu (journal des erreurs + notification)
    enregistrerErreur({ origine: 'serveur', message: `Paiement encaissé à traiter (${payment.purpose}) : ${raison}`, adresse: '/admin/diagnostic' })?.catch?.(() => {});
    return false;
  }
}

/** Déblocages coupés par un arrêt du serveur : repris tout seuls (rien n'avait été crédité). */
export async function reprendreDeblocages() {
  const lignes = await sequelize.query(
    `SELECT id FROM payments WHERE status = 'completed' AND deblocage_erreur = :e
        AND updated_at < NOW() - INTERVAL '5 minutes' ORDER BY updated_at LIMIT 50`,
    { replacements: { e: DEBLOCAGE_EN_COURS }, type: sequelize.QueryTypes.SELECT }
  );
  for (const { id } of lignes) await debloquerPaiement(await Payment.findByPk(id));
  return lignes.length;
}

// GET /api/payment/admin/a-traiter — paiements encaissés dont le déblocage a échoué
router.get('/admin/a-traiter', authenticate, requireAdmin, async (req, res) => {
  try {
    const paiements = await sequelize.query(
      `SELECT id, tx_ref, payer_numero_h, amount, purpose, related_id, created_at, deblocage_erreur
         FROM payments WHERE status = 'completed' AND deblocage_erreur IS NOT NULL ORDER BY created_at DESC LIMIT 200`,
      { type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, paiements });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// POST /api/payment/admin/relancer/:id — refaire le déblocage (après correction)
router.post('/admin/relancer/:id', authenticate, requireAdmin, async (req, res) => {
  try {
    const payment = await Payment.findByPk(req.params.id);
    if (!payment || payment.status !== 'completed') return res.status(404).json({ success: false, message: 'Paiement encaissé introuvable.' });
    const ok = await debloquerPaiement(payment);
    if (ok === 'deja') return res.status(409).json({ success: false, message: 'Ce paiement est déjà débloqué.' });
    res.status(ok ? 200 : 500).json({ success: ok, message: ok ? 'Déblocage effectué.' : 'Le déblocage a encore échoué (voir le message enregistré).' });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// POST /api/payment/admin/regle/:id — réglé autrement (remboursé, activé à la
// main…) : sort de la liste, avec le nom de l'admin et sa note gardés en base
router.post('/admin/regle/:id', authenticate, requireAdmin, async (req, res) => {
  try {
    const note = String(req.body?.note || '').trim().slice(0, 500);
    if (!note) return res.status(400).json({ success: false, message: 'Écrivez comment ce paiement a été réglé.' });
    const [lignes] = await sequelize.query(
      `UPDATE payments SET deblocage_regle = CONCAT(NOW()::date, ' — ', CAST(:qui AS TEXT), ' : ', CAST(:note AS TEXT), ' (', deblocage_erreur, ')'), deblocage_erreur = NULL
        WHERE id = :id AND status = 'completed' AND deblocage_erreur IS NOT NULL AND deblocage_erreur <> :encours RETURNING id`,
      { replacements: { qui: req.user.numeroH, note, id: req.params.id, encours: DEBLOCAGE_EN_COURS } }
    );
    if (!lignes?.length) return res.status(409).json({ success: false, message: 'Ce paiement n\'est plus à traiter.' });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

/**
 * GET /api/payment/verify/:txRef
 * Vérifie le statut d'un paiement
 */
router.get('/verify/:txRef', authenticate, async (req, res) => {
  try {
    const payment = await Payment.findOne({
      where: { txRef: req.params.txRef, payerNumeroH: req.user.numeroH },
    });

    if (!payment) {
      return res.status(404).json({ success: false, message: 'Transaction introuvable' });
    }

    return res.json({ success: true, payment });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * GET /api/payment/history
 * Historique des paiements de l'utilisateur connecté
 */
router.get('/history', authenticate, async (req, res) => {
  try {
    const payments = await Payment.findAll({
      where: { payerNumeroH: req.user.numeroH },
      order: [['createdAt', 'DESC']],
      limit: 20,
    });
    return res.json({ success: true, payments });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * Actions déclenchées automatiquement après un paiement réussi
 */
// Commission plateforme (1%) prélevée sur chaque dépôt externe Moftal Pay
const TAUX_COMMISSION_PLATEFORME = 0.01;

function calculerCommissionPlateforme(montant) {
  const montantBrut = Number(montant);
  const commission = Math.round(montantBrut * TAUX_COMMISSION_PLATEFORME);
  return { commission, montantNet: montantBrut - commission };
}

// Le montant arrive de la base écrit « 1000.00 » : sans arrondi, la ligne était
// refusée et aucune commission de dépôt n'était enregistrée.
async function enregistrerCommissionPlateforme(sourceType, sourceRef, montantBrut, commission, payeurNumeroH) {
  await sequelize.query(
    `INSERT INTO platform_commissions (source_type, source_ref, montant_brut, taux, commission, payeur_numero_h)
     VALUES (:sourceType, :sourceRef, :brut, :taux, :commission, :payeur)`,
    { replacements: { sourceType, sourceRef, brut: Math.round(Number(montantBrut)), taux: TAUX_COMMISSION_PLATEFORME * 100, commission, payeur: payeurNumeroH } }
  );
}

// Argent payé en ligne par un client → Moftal Pay de l'établissement, en entier :
// la commission de 1 % est prise une seule fois, au moment du retrait.
const compteEtablissement = (tenantCode, transaction) =>
  ProfessionalAccount.findOne({ where: { tenant_code: tenantCode }, order: [['created_at', 'ASC']], transaction });
async function crediterEtablissement(tenantCode, montant, transaction) {
  const compte = await compteEtablissement(tenantCode, transaction);
  // Jamais d'argent perdu : sans compte, le paiement reste « à traiter » par l'admin
  if (!compte) throw new Error(`Aucun compte professionnel pour l'établissement ${tenantCode}`);
  await ProfessionalWallet.findOrCreate({
    where: { proAccountId: compte.id },
    defaults: { ownerNumeroH: compte.ownerNumeroH, nomPro: compte.name, typePro: compte.type },
    transaction,
  });
  const somme = Math.round(Number(montant));
  await ProfessionalWallet.increment({ solde: somme, totalRecu: somme }, { where: { proAccountId: compte.id }, transaction });
}

// Appelée dans l'opération « tout ou rien » de debloquerPaiement
export async function handlePostPayment(payment) {
  try {
    if (payment.purpose === 'subscription_pro' && payment.relatedId) {
      const proAccount = await ProfessionalAccount.findByPk(payment.relatedId);
      // Encaissé sans compte à activer : à traiter par l'admin (jamais oublié)
      if (!proAccount) throw new Error(`Compte pro ${payment.relatedId} introuvable`);
      const wasAlreadyActive = proAccount.subscriptionStatus === 'active';
      // Payer en avance s'ajoute au temps restant (essai compris)
      const expiresAt = calculerExpiration('mois', proAccount.subscriptionValidUntil);

      // Payer n'approuve jamais un compte : seule la validation de l'admin le fait
      await proAccount.update({ subscriptionStatus: 'active', subscriptionValidUntil: expiresAt, isTrial: false });
      const tenantCode = await assurerGestion(proAccount);
      console.log(`✅ Abonnement pro activé — ${proAccount.name} | tenant: ${tenantCode || 'aucun'}`);

      let proEmail = proAccount?.email || '';
      let proName  = proAccount?.name  || '';

      if (!proEmail && proAccount?.ownerNumeroH) {
        const owner = await User.findOne({ where: { numeroH: proAccount.ownerNumeroH } });
        proEmail = owner?.email || '';
        if (!proName) proName = `${owner?.prenom || ''} ${owner?.nomFamille || ''}`.trim();
      }

      if (proEmail) {
        if (wasAlreadyActive) {
          apresEnregistrement(() => sendSubscriptionRenewedEmail({
            proEmail,
            proName,
            expiresAt,
            txRef: payment.txRef,
          }));
        } else {
          apresEnregistrement(() => sendSubscriptionReceipt({
            proEmail,
            proName,
            amount:    payment.amount,
            currency:  payment.currency || 'GNF',
            txRef:     payment.txRef,
            expiresAt,
          }));
        }
      }
    }
    // ── Visibilité seulement ──────────────────────────────────────────
    if (['visibilite_mois','visibilite_3mois','visibilite_an'].includes(payment.purpose) && payment.relatedId) {
      const periode = payment.purpose === 'visibilite_mois' ? 'mois' : payment.purpose === 'visibilite_3mois' ? 'troisMois' : 'an';
      const actuel = await ProfessionalAccount.findByPk(payment.relatedId);
      if (!actuel) throw new Error(`Compte pro ${payment.relatedId} introuvable`);
      const expiration = calculerExpiration(periode, actuel?.subscriptionValidUntil);
      // Payer la Visibilité = formule Visibilité + Rendez-vous : un compte en
      // formule complète passe en Visibilité (avant, il gardait sa Gestion
      // Interne pour le prix, plus bas, de la Visibilité). Une Gestion Interne
      // déjà payée à part reste valable jusqu'à sa date.
      await ProfessionalAccount.update(
        { subscriptionStatus: 'active', subscriptionValidUntil: expiration, isTrial: false, planType: 'visibility' },
        { where: { id: payment.relatedId } }
      );
      console.log(`✅ Visibilité activée (${periode}) — compte ${payment.relatedId} | expire: ${expiration.toLocaleDateString()}`);
    }

    // ── Gestion Interne (inclut visibilité) ──────────────────────────
    if (['gestion_mois','gestion_3mois','gestion_an'].includes(payment.purpose) && payment.relatedId) {
      const periode = payment.purpose === 'gestion_mois' ? 'mois' : payment.purpose === 'gestion_3mois' ? 'troisMois' : 'an';
      const actuel = await ProfessionalAccount.findByPk(payment.relatedId);
      if (!actuel) throw new Error(`Compte pro ${payment.relatedId} introuvable`);
      const expiration = calculerExpiration(periode, actuel?.subscriptionValidUntil);
      // Active le compte pro ET la Gestion Interne jusqu'à la même date
      await ProfessionalAccount.update(
        {
          subscriptionStatus: 'active',
          subscriptionValidUntil: expiration,
          gestionInterneValidUntil: expiration,
          isTrial: false,
          // Formule complète : même page, mêmes outils (Moftal Pay compris)
          planType: 'full',
        },
        { where: { id: payment.relatedId } }
      );
      console.log(`✅ Gestion Interne activée (${periode}) — compte ${payment.relatedId} | expire: ${expiration.toLocaleDateString()}`);
    }

    // ── Régularisation d'un compte bloqué (paie tous les mois consommés) ──
    if (payment.purpose === 'regularisation' && payment.relatedId) {
      const proAcc = await ProfessionalAccount.findByPk(payment.relatedId);
      if (!proAcc) throw new Error(`Compte pro ${payment.relatedId} introuvable`);
      {
        const moisDus = calculerMoisDus(proAcc, payment.createdAt || new Date());
        const nouvelleDate = proAcc.subscriptionValidUntil ? new Date(proAcc.subscriptionValidUntil) : new Date();
        nouvelleDate.setMonth(nouvelleDate.getMonth() + moisDus);
        const maj = { subscriptionStatus: 'active', subscriptionValidUntil: nouvelleDate, isTrial: false };
        if (proAcc.gestionInterneValidUntil) maj.gestionInterneValidUntil = nouvelleDate;
        await proAcc.update(maj);
        console.log(`✅ Régularisation payée (${moisDus} mois) — compte ${payment.relatedId} | à jour jusqu'au ${nouvelleDate.toLocaleDateString()}`);
      }
    }

    // ── Professeur indépendant : les jours gratuits restants sont gardés ──
    if (PERIODE_PROFESSEUR[payment.purpose]) {
      const fiche = await Professor.findByPk(payment.relatedId);
      if (!fiche) throw new Error(`Professeur ${payment.relatedId} introuvable`);
      await fiche.update({ subscriptionValidUntil: calculerExpiration(PERIODE_PROFESSEUR[payment.purpose], fiche.finAbonnement) });
    }

    // ── Abonnement vendeur Échange (mensuel) : les jours gratuits restants sont gardés ──
    if (payment.purpose === 'vendeur_mois' && payment.relatedId) {
      const vendeur = await ProfessionalAccount.findByPk(payment.relatedId);
      if (!vendeur) throw new Error(`Compte pro ${payment.relatedId} introuvable`);
      const expiration = calculerExpiration('mois', vendeur.subscriptionValidUntil);
      await ProfessionalAccount.update(
        { subscriptionStatus: 'active', subscriptionValidUntil: expiration, isTrial: false },
        { where: { id: payment.relatedId } }
      );
      console.log(`✅ Abonnement vendeur Échange activé (1 mois) — compte ${payment.relatedId} | expire: ${expiration.toLocaleDateString()}`);
    }

    // ── Frais scolaire payé en ligne (école/madrasa) ──────────────────
    // Montant encaissé et date renseignés : le frais compte dans « Frais collectés
    // (mois) » et dans le rapport du mois, comme un encaissement au guichet.
    // L'argent est crédité sur le Moftal Pay de l'établissement, qui peut le retirer
    // (avant, le frais était marqué payé mais l'établissement ne recevait rien).
    if (payment.purpose === 'school_fee' && payment.relatedId) {
      await toutOuRien(sequelize, async (transaction) => {
        const [frais] = await sequelize.query(
          `SELECT * FROM school_fees WHERE id=:id FOR UPDATE`,
          { replacements: { id: payment.relatedId }, type: sequelize.QueryTypes.SELECT, transaction }
        );
        if (!frais) throw new Error(`Frais scolaire ${payment.relatedId} introuvable`);
        // Deux parents peuvent payer en même temps : visible dans « Paiements à traiter »
        if (frais.est_paye) throw new Error(`DOUBLE PAIEMENT à rembourser : frais scolaire ${payment.relatedId} déjà payé`);
        const avant = +frais.montant_paye || 0;
        const apres = Math.min(+frais.montant, avant + Number(payment.amount));
        await sequelize.query(
          `UPDATE school_fees SET montant_paye=:apres, est_paye=(:apres >= montant), date_paiement=CURRENT_DATE WHERE id=:id`,
          { replacements: { id: frais.id, apres }, transaction }
        );
        await noterEncaissement(transaction, { code: frais.tenant_code, source: 'school_fees', id: frais.id, avant, dateAvant: frais.date_paiement, apres });
        await crediterEtablissement(frais.tenant_code, payment.amount, transaction);
      });
      console.log(`✅ Frais scolaire payé en ligne — frais ${payment.relatedId}`);
    }
    if (payment.purpose === 'madrasa_fee' && payment.relatedId) {
      await toutOuRien(sequelize, async (transaction) => {
        const [lignes] = await sequelize.query(
          `UPDATE madrasa_fees SET est_paye=true, date_paiement=NOW() WHERE id=:id AND est_paye IS NOT TRUE RETURNING tenant_code`,
          { replacements: { id: payment.relatedId }, transaction }
        );
        // Visible par l'admin dans « Paiements à traiter »
        if (!lignes?.length) throw new Error(`DOUBLE PAIEMENT à rembourser : frais madrasa ${payment.relatedId} déjà payé`);
        await crediterEtablissement(lignes[0].tenant_code, payment.amount, transaction);
      });
      console.log(`✅ Frais madrasa payé en ligne — frais ${payment.relatedId}`);
    }

    // ── Publication formation — activer l'annonce après paiement ─────
    if (payment.purpose === 'publication_formation' && payment.relatedId) {
      // relatedId = id de la formation_annonce (créée en statut 'en_attente')
      await sequelize.query(
        // La durée choisie compte à partir du paiement (pas de la préparation de l'annonce)
        `UPDATE formation_annonces SET is_active = true, fedapay_ref = :ref,
                expire_le = NOW() + (COALESCE(duree_jours, 7) || ' days')::interval
          WHERE id = :id`,
        { replacements: { ref: payment.txRef, id: payment.relatedId } }
      );
      console.log(`✅ Annonce formation activée — id: ${payment.relatedId} | txRef: ${payment.txRef}`);
    }

    // ── Publicité (bandeau Famille) — active 30 jours à partir du paiement ──
    if (payment.purpose === 'publication_pub' && payment.relatedId) {
      const expireLe = new Date();
      expireLe.setDate(expireLe.getDate() + 30);
      await sequelize.query(
        `UPDATE publicites SET is_active = true, expire_le = :expireLe, payment_ref = :ref
         WHERE id = :id AND numero_h = :numeroH`,
        { replacements: { expireLe, ref: payment.txRef, id: payment.relatedId, numeroH: payment.payerNumeroH } }
      );
      console.log(`✅ Publicité activée — id: ${payment.relatedId} | expire: ${expireLe.toLocaleDateString()}`);
    }

    // ── Pass Info Moftal (mensuel ou annuel) ─────────────────────────
    if (['publication_outil_pass','publication_outil_mois','publication_outil_an'].includes(payment.purpose)) {
      const periode = payment.purpose === 'publication_outil_mois' ? 'mensuel' : 'annuel';
      console.log(`✅ Pass Info Moftal ${periode} activé — ${payment.payerNumeroH} | txRef: ${payment.txRef}`);
    }

    // ── Abonnement Professeur IA ──────────────────────────────────────
    if (['subscription_ia_mois', 'subscription_ia_an'].includes(payment.purpose)) {
      const periode = payment.purpose === 'subscription_ia_mois' ? 'mensuel' : 'annuel';
      console.log(`✅ Abonnement Professeur IA ${periode} activé — ${payment.payerNumeroH} | txRef: ${payment.txRef}`);
    }

    // ── Abonnement Bibliothèque Inspir (livres) ───────────────────────
    if (payment.purpose === 'subscription_livres_an') {
      console.log(`✅ Abonnement Bibliothèque Inspir (1 an) activé — ${payment.payerNumeroH} | txRef: ${payment.txRef}`);
    }

    // ── Gestion Interne à vie ────────────────────────────────────────
    if (payment.purpose === 'gestion_interne_vie') {
      if (payment.relatedId) await ProfessionalAccount.update({ planType: 'full' }, { where: { id: payment.relatedId, ownerNumeroH: payment.payerNumeroH } });
      console.log(`✅ Gestion Interne à vie activée — ${payment.payerNumeroH} | txRef: ${payment.txRef} | 3 000 000 GNF payés une seule fois`);
    }

    // ── Achat de points Galerie Familiale ────────────────────────────
    if (payment.purpose === 'galerie_points') {
      const nbPoints = parseInt(payment.relatedId);
      if (nbPoints > 0) {
        // UPSERT : ajouter les points avec expiration 1 mois
        await sequelize.query(`
          INSERT INTO gallery_points (id, numero_h, points_disponibles, total_achete, expires_at, created_at, updated_at)
          VALUES (gen_random_uuid(), :numeroH, :pts, :pts, NOW() + INTERVAL '1 month', NOW(), NOW())
          ON CONFLICT (numero_h) DO UPDATE
            SET points_disponibles =
                  CASE
                    WHEN gallery_points.expires_at IS NOT NULL AND gallery_points.expires_at < NOW()
                    THEN :pts
                    ELSE gallery_points.points_disponibles + :pts
                  END,
                total_achete = gallery_points.total_achete + :pts,
                expires_at   = NOW() + INTERVAL '1 month',
                updated_at   = NOW()
        `, { replacements: { numeroH: payment.payerNumeroH, pts: nbPoints } });
        console.log(`✅ ${nbPoints} points galerie achetés — ${payment.payerNumeroH} | expire dans 1 mois | txRef: ${payment.txRef}`);
      }
    }

    // ── Accès Reci ────────────────────────────────────────────────────
    if (payment.purpose === 'acces_reci') {
      console.log(`✅ Accès Reci activé — ${payment.payerNumeroH} | txRef: ${payment.txRef}`);
    }

    // ── Activation arbre familial ──────────────────────────────────────
    if (payment.purpose === 'activation_famille' && payment.relatedId) {
      const tree = await FamilyTree.findByPk(payment.relatedId);
      if (tree && !tree.arbreActive) {
        await tree.update({
          arbreActive: true,
          activationPaiementRef: payment.txRef,
        });
        console.log(`✅ Arbre familial activé — famille "${tree.familyName}" | txRef: ${payment.txRef}`);
      }
    }

    // ── Dépôt Moftal Pay — compte famille (rien à l'entrée : la commission est
    // prise quand le professionnel payé retire son argent) ────
    if (payment.purpose === 'wallet_depot_famille') {
      const montantNet = Math.round(Number(payment.amount));
      const user = await User.findOne({ where: { numeroH: payment.payerNumeroH } });
      // Compte de l'arbre familial du payeur, verrouillé pendant le crédit
      const credite = await toutOuRien(sequelize, async (transaction) => {
        const { fund } = await fondsDe(user, { transaction, lock: true });
        if (!fund) return false;
        const repartition = FamilyFund.repartir(montantNet);
        await fund.update({
          solde_reserve:    Number(fund.solde_reserve)    + repartition.reserve,
          solde_sante:      Number(fund.solde_sante)      + repartition.sante,
          solde_nourriture: Number(fund.solde_nourriture) + repartition.nourriture,
          solde_urgence:    Number(fund.solde_urgence)    + repartition.urgence,
          solde_projet:     Number(fund.solde_projet)     + repartition.projet,
          total_depose:     Number(fund.total_depose)     + montantNet,
        }, { transaction });
        await FamilyFundTransaction.create({
          fundId: fund.id, acteurNumeroH: payment.payerNumeroH,
          acteurNom: `${user?.prenom || ''} ${user?.nomFamille || ''}`.trim(),
          type: 'depot', montant: montantNet, repartition, fedapayRef: payment.txRef, statut: 'confirme',
          description: `Dépôt Moftal Pay — ${montantNet.toLocaleString()} GNF — réf: ${payment.txRef}`
        }, { transaction });
        return true;
      });
      if (credite) {
        console.log(`✅ Dépôt compte famille — ${montantNet.toLocaleString()} GNF crédités | ${payment.payerNumeroH} | txRef: ${payment.txRef}`);
      } else {
        // Encaissé sans compte à créditer : à traiter par l'admin (jamais oublié)
        throw new Error(`Dépôt wallet_depot_famille sans compte famille pour ${payment.payerNumeroH}`);
      }
    }

    // ── Dépôt Moftal Pay — Compte Solidarité quartier/sous-préfecture ──────
    if (payment.purpose === 'wallet_depot_quartier_fund') {
      const [scope, location] = String(payment.relatedId || '').split(':');
      const { commission, montantNet } = calculerCommissionPlateforme(payment.amount);
      // Compte verrouillé : deux dépôts en même temps s'ajoutent toujours
      const credite = (scope && location) && await toutOuRien(sequelize, async (transaction) => {
        const fund = await QuartierFund.findOne({
          where: { scope, location: location.toLowerCase(), isActive: true }, transaction, lock: transaction.LOCK.UPDATE
        });
        if (!fund) return false;
        const repartition = QuartierFund.repartir(montantNet);
        await fund.update({
          solde_sante:         Number(fund.solde_sante)         + repartition.sante,
          solde_orphelins:     Number(fund.solde_orphelins)     + repartition.orphelins,
          solde_developpement: Number(fund.solde_developpement) + repartition.developpement,
          total_depose:        Number(fund.total_depose)        + montantNet,
        }, { transaction });
        return true;
      });
      if (credite) {
        await enregistrerCommissionPlateforme('depot_quartier_fund', payment.txRef, payment.amount, commission, payment.payerNumeroH);
        console.log(`✅ Dépôt Compte Solidarité — ${montantNet.toLocaleString()} GNF crédités (50/20/30) | ${scope}/${location} | txRef: ${payment.txRef}`);
      } else {
        throw new Error(`Dépôt wallet_depot_quartier_fund sans compte pour relatedId=${payment.relatedId}`);
      }
    }

    // ── Dépôt Moftal Pay — wallet professionnel (rien à l'entrée : la commission est prise au retrait) ──
    if (payment.purpose === 'wallet_depot_pro') {
      const montantNet = Math.round(Number(payment.amount));
      // Même compte que celui affiché dans Moftal Pay Pro ; crédit verrouillé
      // (un retrait validé en même temps ne fait plus perdre de dépôt)
      const proAccount = await compteMoftalPayPro(payment.payerNumeroH, compteDuDepot(payment.relatedId));
      if (proAccount) {
        await toutOuRien(sequelize, async (transaction) => {
          let wallet = await ProfessionalWallet.findOne({ where: { proAccountId: proAccount.id }, transaction, lock: transaction.LOCK.UPDATE });
          if (!wallet) {
            wallet = await ProfessionalWallet.create({
              proAccountId: proAccount.id, ownerNumeroH: payment.payerNumeroH,
              nomPro: proAccount.name, typePro: proAccount.type,
            }, { transaction });
          }
          await wallet.update({
            solde:     Number(wallet.solde)     + montantNet,
            totalRecu: Number(wallet.totalRecu) + montantNet,
          }, { transaction });
        });
        console.log(`✅ Dépôt wallet pro — ${montantNet.toLocaleString()} GNF crédités | ${payment.payerNumeroH} | txRef: ${payment.txRef}`);
      } else {
        // Encaissé sans compte à créditer : à traiter par l'admin (jamais oublié)
        throw new Error(`Dépôt wallet_depot_pro sans compte Moftal Pay Pro pour ${payment.payerNumeroH}`);
      }
    }

    // ── Client → établissement (site vitrine). Service : versé tout de suite au pro.
    // Commande : Moftal garde l'argent jusqu'à la livraison ─────────────────
    if (payment.purpose === 'paiement_pro') {
      const { paiement: p, compte } = await encaisserPaiementPro(payment);
      if (compte.type === 'restaurant') await commandeRestaurantPayee(p);
      apresEnregistrement(() => annoncerPaiement(p, compte, payment.txRef));
    }

    // ── Don « Développement » payé : il compte désormais dans les totaux ──
    if (payment.purpose === 'don_developpement' && payment.relatedId) {
      await DeveloppementDon.update(
        { statut: 'paye', payeLe: new Date() },
        { where: { id: payment.relatedId, statut: { [Op.ne]: 'paye' } } }
      );
      console.log(`✅ Don développement payé — ${payment.relatedId} | txRef: ${payment.txRef}`);
    }

    // ── Zakat versée directement à la personne choisie — pas de commission ──
    if (payment.purpose === 'zakat_don_pauvre') {
      const idPauvre = String(payment.relatedId || '').split(':')[0];
      const user = await User.findOne({ where: { numeroH: payment.payerNumeroH } });
      const nom = `${user?.prenom || ''} ${user?.nomFamille || ''}`.trim();
      await sequelize.transaction(async (transaction) => {
        const [[p]] = await sequelize.query(`
          UPDATE zakat_poor_people SET solde_recu = solde_recu + :m, total_recu = total_recu + :m, updated_at = NOW()
          WHERE CAST(id AS TEXT) = :idPauvre RETURNING prenom, nom_famille
        `, { replacements: { m: payment.amount, idPauvre }, transaction });
        if (!p) throw new Error('Bénéficiaire de la Zakat introuvable');
        const vers = `${p.prenom} ${p.nom_famille}`;
        await sequelize.query(`
          INSERT INTO zakat_operations (type, de_numero_h, de_nom, vers_id, vers_nom, montant, currency, description, statut, created_at)
          VALUES ('don_au_pauvre', :numeroH, :nom, :idPauvre, :vers, :m, 'GNF', :desc, 'confirme', NOW())
        `, { replacements: { numeroH: payment.payerNumeroH, nom, idPauvre, vers, m: payment.amount, desc: `Zakat de ${nom} → ${vers}` }, transaction });
      });
    }

    // ── Dépôt compte Zakat — pas de commission plateforme (argent religieux) ──
    if (payment.purpose === 'wallet_depot_zakat') {
      const user = await User.findOne({ where: { numeroH: payment.payerNumeroH } });
      const nom = `${user?.prenom || ''} ${user?.nomFamille || ''}`.trim();
      // Solde et historique : tout ou rien
      await toutOuRien(sequelize, async (transaction) => {
        await sequelize.query(`
        INSERT INTO zakat_comptes_donateurs (numero_h, nom_donateur, created_at, updated_at)
        VALUES (:numeroH, :nom, NOW(), NOW())
        ON CONFLICT (numero_h) DO NOTHING
      `, { replacements: { numeroH: payment.payerNumeroH, nom }, transaction });
        await sequelize.query(`
        UPDATE zakat_comptes_donateurs
        SET solde = solde + :m, total_depose = total_depose + :m, updated_at = NOW()
        WHERE numero_h = :numeroH
      `, { replacements: { m: payment.amount, numeroH: payment.payerNumeroH }, transaction });
        await sequelize.query(`
        INSERT INTO zakat_operations (type, de_numero_h, de_nom, montant, currency, description, statut, created_at)
        VALUES ('depot', :numeroH, :nom, :m, 'GNF', :desc, 'confirme', NOW())
      `, { replacements: { numeroH: payment.payerNumeroH, nom, m: payment.amount, desc: `Dépôt Zakat de ${Number(payment.amount).toLocaleString()} GNF — réf: ${payment.txRef}` }, transaction });
      });
      console.log(`✅ Dépôt Zakat — ${Number(payment.amount).toLocaleString()} GNF crédités | ${payment.payerNumeroH} | txRef: ${payment.txRef}`);
    }
  } catch (err) {
    console.error('Erreur handlePostPayment:', err);
    // L'appelant doit savoir que rien n'a été débloqué (jamais un échec silencieux)
    throw err;
  }
}

/**
 * GET /api/payment/acces-livres
 * Vérifie si l'utilisateur a un abonnement Bibliothèque Inspir actif (annuel)
 */
router.get('/acces-livres', authenticate, async (req, res) => {
  try {
    // Les administrateurs voient la bibliothèque sans abonnement
    if (isInspirAdmin(req.user)) {
      return res.json({ success: true, aAcces: true, expireAt: null, admin: true });
    }

    const fin = await hasLivresAccess(req.user);
    res.json({ success: true, aAcces: !!fin, expireAt: fin instanceof Date ? fin : null });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

/**
 * GET /api/payment/prix-livres
 * Retourne le prix de l'abonnement Bibliothèque selon le pays
 */
router.get('/prix-livres', authenticate, (req, res) => {
  const pays = req.user?.pays || '';
  const estAf = estAfricain(pays);
  res.json({
    success: true,
    an: getPrixLivres(pays),
    zone: estAf ? 'afrique' : 'hors_afrique',
    label: estAf ? 'Tarif Afrique' : 'Tarif international',
  });
});

export default router;
