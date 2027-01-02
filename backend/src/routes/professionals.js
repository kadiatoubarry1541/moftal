import { commandesNonTerminees } from '../utils/paiementsPro.js';
import { uneSeuleFois } from '../utils/uneSeuleFois.js';
import express from 'express';
import { sansContacts, estUrgence } from '../utils/contactsPro.js';
import { refusContact } from '../utils/filtreContacts.js';
import { sansPosition, quartierCorrespond, coordonneesValides, distanceMetres, distancePublique } from '../utils/positionPro.js';
import { adresseDuPoint } from '../utils/geocodage.js';
import rateLimit from 'express-rate-limit';
import { cleLimite, validationLimite } from '../utils/cleLimite.js';
import { uploadToImageKit } from '../services/imagekitStorage.js';
import { Op } from 'sequelize';
import jwt from 'jsonwebtoken';
import { config } from '../../config.js';
import { authenticate, requireAdmin, isProvisionalNumeroH, estAdminUtilisateur, findUserFollowingAlias, jetonEncoreValide } from '../middleware/auth.js';
import { refusNomReserve } from '../utils/nomsReserves.js';
import { assurerGestion } from '../utils/creerGestion.js';
import { ensureFriendMessagesTable } from './friends.js';
import { ensureConfreres } from '../services/confreres.js';
import ProfessionalAccount, { STATUTS_VISIBLES } from '../models/ProfessionalAccount.js';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import PageAdmin, { preparerPageAdmin } from '../models/PageAdmin.js';
import { abonnementAJour, compteAGestionInterne } from '../middleware/gestionAccessGuard.js';
import { sequelize } from '../config/database.js';
import {
  isGlobalAdmin,
  getManagedSectorsForUser,
  canUserApproveProfessional,
  getProTypesForSectors
} from '../utils/sectorAdmin.js';
import path from 'path';
import { fileURLToPath } from 'url';
import { assurerLiens } from '../utils/liensEtablissement.js';
import { fillTenantsFromAccounts } from '../utils/tenantSync.js';
import { mesAccesEmploye } from '../utils/accesEmployes.js';
import { SECTEURS_ECHANGE, tousLesDroits, enregistrerDroits } from '../utils/droitsEchange.js';
import { PRIX_VENDEUR_ECHANGE } from './payment.js';
import { notifier } from '../utils/notifier.js';
import { COLONNES_LISTE, avecAdresseLogo, empreinteSql, logoReduit } from '../utils/logoPublic.js';
import { finEssaiGratuit } from '../utils/lancement.js';

/** Métiers qui ont une gestion interne, et le début du code de leur établissement. */
const PREFIXES_GESTION = { clinic: 'CLIN', school: 'ECO', enterprise: 'ENT', mosque: 'MSQ', madrasa: 'MDS', commerce: 'COM', ngo: 'NGO', journalist: 'JOUR', scientist: 'SCIEN', supplier: 'FOUR', security_agency: 'SECU', vendor: 'VENT', producer: 'PROD', broker: 'BROK', restaurant: 'REST', transport: 'TRANS', mairie: 'MAIR', beauty: 'BEAU', artisan: 'ARTIS', lawyer: 'AVOC', legal_advisor: 'JURI', immobilier: 'IMMO', reseau: 'RESEAU' };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

preparerPageAdmin(sequelize);

const router = express.Router();

/** Autorise admin global OU admin de secteur (santé, éducation, échanges). */
async function requireAdminOrSectorAdmin(req, res, next) {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Authentification requise' });
    }
    if (isGlobalAdmin(req.user)) {
      req.managedSectors = null;
      return next();
    }
    const sectors = await getManagedSectorsForUser(PageAdmin, req.user.numeroH);
    if (sectors.length === 0) {
      return res.status(403).json({
        success: false,
        message: 'Accès refusé - Privilèges administrateur ou admin de secteur requis'
      });
    }
    req.managedSectors = sectors;
    next();
  } catch (e) {
    console.error('requireAdminOrSectorAdmin:', e);
    return res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
}

const SUPER_ADMIN_7 = 'G7C7P7R7E7F7 7';

function isSuperAdmin7(user) {
  return user?.numeroH === SUPER_ADMIN_7;
}

/** Tout compte admin (pas seulement le compte maître) doit pouvoir tester
 * ses propres créations de comptes pro sans attendre d'approbation. */
function isAnyAdmin(user) {
  return !!(user?.isMasterAdmin || user?.role === 'admin' || user?.role === 'super-admin' || isSuperAdmin7(user));
}

// L'ancien « petit admin » (G0) est redevenu un simple utilisateur : plus de vue admin partielle
function isSubAdmin0() {
  return false;
}

/** Filtre les comptes pro pour le petit admin (G0) : 50% par défaut + ceux accordés explicitement */
function filterProsForSubAdmin(accounts) {
  const granted = accounts.filter(a => a.grantedToSubAdmin);
  const grantedIds = new Set(granted.map(a => a.id));
  const notGranted = accounts.filter(a => !grantedIds.has(a.id));
  const quota = Math.ceil(notGranted.length / 2); // 50% des non-accordés
  return [...notGranted.slice(0, quota), ...granted];
}

/** Retire le justificatif et les données internes (facturation, attribution au
 * petit admin, motif de refus) des réponses publiques : réservés à l'admin / au propriétaire. */
function sanitizeAccountForPublic(account) {
  const a = account?.toJSON ? account.toJSON() : { ...account };
  const { justificatifDocument, billingInfo, grantedToSubAdmin, rejectionReason, ...rest } = a;
  // Ni téléphone ni e-mail pour le public (sauf urgences) : on prend rendez-vous dans Moftal.
  // Le point exact de l'établissement non plus : seulement après un rendez-vous accepté.
  return sansPosition(sansContacts(rest));
}

/** Ligne d'une liste publique : le logo est une adresse, pas l'image entière. */
const lignePublique = (account) => avecAdresseLogo(sanitizeAccountForPublic(account));

/** Vue du propriétaire : garde ses coordonnées de paiement (billingInfo) et le
 * motif de refus, sans le justificatif ni l'attribution interne au petit admin. */
function sanitizeAccountForOwner(account) {
  const a = account?.toJSON ? account.toJSON() : { ...account };
  const { justificatifDocument, grantedToSubAdmin, ...rest } = a;
  return rest;
}

/** Authentification facultative (routes publiques) : renvoie l'utilisateur du
 * jeton Bearer s'il est valide, sinon null — ne bloque jamais la requête. */
async function utilisateurOptionnel(req) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.substring(7).trim();
    if (!token) return null;
    const decoded = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] });
    if (decoded.purpose) return null;
    const user = await findUserFollowingAlias(decoded.numeroH);
    return user && user.isActive && (await jetonEncoreValide(user, decoded)) ? user : null;
  } catch {
    return null;
  }
}

/** Validation d'un compte pro vue par son propriétaire : 60 % tant que le
 * profil du propriétaire n'est pas à jour (NuméroH provisoire), 100 % dès
 * qu'il l'est (la mise à jour du profil rattache le compte pro au vrai NuméroH). */
function withValidation(account) {
  const a = sanitizeAccountForOwner(account);
  const incomplete = isProvisionalNumeroH(a.ownerNumeroH);
  return { ...a, validationPercent: incomplete ? 60 : 100, ownerProfileIncomplete: incomplete };
}

/**
 * Approuve un compte pro : génère le tenant_code si besoin et active l'essai
 * gratuit de 3 mois. Utilisé aussi bien par l'endpoint d'approbation que par
 * l'inscription directe d'un admin global (qui n'a personne pour l'approuver).
 *
 * Les vendeurs Échange (moftal_vendor) ont le même essai gratuit.
 */
export async function finalizeApproval(account, approverUserId) {
  let tenantCode = account.tenant_code || null;
  // Formule « Visibilité + Rendez-vous » : pas de gestion interne ni de site client
  // (sauf Gestion Interne payée à part) → aucun établissement créé.
  if (PREFIXES_GESTION[account.type] && !tenantCode && await compteAGestionInterne(account)) {
    const prefix = PREFIXES_GESTION[account.type] || 'PRO';
    tenantCode = `${prefix}-GN-${String(account.id).padStart(5, '0')}`;
    await sequelize.query(
      `INSERT INTO management_tenants (tenant_code, type, name, owner_numero_h, logo_url) VALUES (:code, :type, :name, :owner, :logo) ON CONFLICT (tenant_code) DO NOTHING`,
      { replacements: { code: tenantCode, type: account.type, name: account.name, owner: account.ownerNumeroH, logo: account.photo || null } }
    );
  }

  // 3 mois gratuits, jamais comptés avant le lancement officiel
  const finEssai = finEssaiGratuit();

  await account.update({
    status: 'approved',
    approvedAt: new Date(),
    approvedBy: approverUserId,
    subscriptionStatus: 'active',
    subscriptionValidUntil: finEssai,
    isTrial: true,
    ...(tenantCode ? { tenant_code: tenantCode } : {})
  });

  // Logo (et contacts) choisis à l'inscription → gestion interne et site client
  if (tenantCode) await fillTenantsFromAccounts(tenantCode).catch(() => {});
  // Ses liens (site, QR code, gestion) sont prêts dès la validation
  if (tenantCode) await assurerLiens(tenantCode).catch((e) => console.error('liens:', e.message));

  return account;
}

// ============ VÉRIFICATION NOM DISPONIBLE ============

// GET /api/professionals/verifier-nom?nom=... — vérifie si un nom est déjà pris
router.get('/verifier-nom', authenticate, async (req, res) => {
  try {
    const { nom } = req.query;
    if (!nom || !nom.trim()) {
      return res.json({ success: true, disponible: false, message: 'Nom vide.' });
    }
    const existant = await ProfessionalAccount.findOne({
      where: { name: { [Op.iLike]: nom.trim() }, status: { [Op.ne]: 'rejected' }, isActive: true }
    });
    if (existant) {
      return res.json({
        success: true,
        disponible: false,
        message: `Ce nom est déjà utilisé. Choisissez un autre nom.`
      });
    }
    res.json({ success: true, disponible: true, message: 'Nom disponible.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ============ INSCRIPTION PROFESSIONNELLE ============

// POST /api/professionals/register - Inscription d'un compte professionnel
router.post('/register', authenticate, async (req, res) => {
  try {
    const { subSector, name, description, address, city, country, phone, email, services, specialties, photo, justificatifDocument, planType } = req.body;
    // Une madrasa s'inscrit comme école (même gestion, plus complète)
    const type = req.body.type === 'madrasa' ? 'school' : req.body.type;
    // Ni numéro ni e-mail dans les textes publics (règle 5 ; sauf urgences)
    const refusInscription = estUrgence(type) ? null : refusContact(name, description, services, specialties);
    if (refusInscription) return res.status(400).json({ success: false, message: refusInscription });

    if (!type || !name) {
      return res.status(400).json({ success: false, message: 'Type et nom requis' });
    }
    // Le logo est obligatoire : c'est lui qui représente l'établissement partout
    // (gestion, site client, listes, icône de l'app installée).
    const logo = typeof photo === 'string' ? photo.trim() : '';
    if (!/^data:image\//.test(logo) && !/^https?:\/\//.test(logo)) {
      return res.status(400).json({ success: false, message: 'Le logo de votre établissement est obligatoire.', champ: 'photo' });
    }

    const validTypes = [
      'clinic', 'health_worker', 'security_agency', 'journalist', 'enterprise', 'school',
      'supplier', 'scientist', 'ngo', 'vendor', 'producer', 'broker', 'restaurant',
      'transport', 'beauty', 'artisan', 'mairie', 'mosque', 'madrasa', 'commerce', 'reseau', 'lawyer', 'legal_advisor'
    ];
    if (!validTypes.includes(type)) {
      return res.status(400).json({ success: false, message: 'Type invalide' });
    }

    // Validation subSector pour les types Échanges
    const echangesTypes = ['vendor', 'supplier', 'producer'];
    if (echangesTypes.includes(type) && !['primaire', 'secondaire', 'tertiaire'].includes(subSector)) {
      return res.status(400).json({ success: false, message: 'Veuillez choisir le niveau d\'échanges (primaire, secondaire ou tertiaire).' });
    }

    // ── Moftal, Moftal Pay, moftal.com… : réservés à l'entreprise (admin) ──────
    const refusReserve = refusNomReserve(name, req.user);
    if (refusReserve) return res.status(409).json({ success: false, message: refusReserve, champ: 'name' });

    // ── Vérification : le nom doit être unique (insensible à la casse) ──────────
    const nomNettoye = name.trim();
    const nomExistant = await ProfessionalAccount.findOne({
      where: { name: { [Op.iLike]: nomNettoye }, status: { [Op.ne]: 'rejected' }, isActive: true }
    });
    if (nomExistant) {
      return res.status(409).json({
        success: false,
        message: `Le nom "${nomNettoye}" est déjà utilisé par une autre entreprise. Veuillez en choisir un autre.`,
        champ: 'name'
      });
    }

    const account = await ProfessionalAccount.create({
      type,
      subSector: echangesTypes.includes(type) ? subSector : (type === 'broker' ? 'tertiaire' : null),
      name,
      description: description || '',
      address: address || '',
      city: city || '',
      country: country || '',
      phone: phone || '',
      email: email || '',
      services: services || [],
      specialties: specialties || [],
      photo: logo,
      justificatifDocument: (justificatifDocument && String(justificatifDocument).trim()) || null,
      // Médecin indépendant : Visibilité + Rendez-vous seulement (10 000 par mois)
      planType: planType === 'full' && type !== 'health_worker' ? 'full' : 'visibility',
      ownerNumeroH: req.userId,
      status: 'pending'
    });

    // Un admin n'a pas à attendre sa propre approbation : ses créations
    // (y compris pour tester ses gestions internes) sont publiées immédiatement.
    if (isAnyAdmin(req.user)) {
      await finalizeApproval(account, req.userId);
    }

    const validated = withValidation(account);
    res.status(201).json({
      success: true,
      message: isAnyAdmin(req.user)
        ? 'Compte créé et publié.'
        : validated.ownerProfileIncomplete
          ? 'Compte créé : il est validé à 60 %. Mettez votre profil à jour pour le passer à 100 %.'
          : 'Inscription enregistrée. Vous recevrez une notification dès que votre espace professionnel sera prêt.',
      validationPercent: validated.validationPercent,
      account: validated
    });
  } catch (error) {
    console.error('Erreur inscription professionnelle:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// ============ CONSULTATION PUBLIQUE ============

// GET /api/professionals/approved?type=clinic - Liste des comptes approuvés par type
router.get('/approved', async (req, res) => {
  try {
    const { type } = req.query;
    let accounts;
    if (type) {
      accounts = await ProfessionalAccount.getApprovedByType(type);
    } else {
      accounts = await ProfessionalAccount.findAll({
        // Visible publiquement si approuvé + actif + abonnement actif ou en attente de paiement
        where: { status: 'approved', isActive: true, subscriptionStatus: { [Op.in]: STATUTS_VISIBLES } },
        order: [['name', 'ASC']],
        attributes: COLONNES_LISTE
      });
    }
    const sanitized = (accounts || []).map(lignePublique);
    res.json({ success: true, accounts: sanitized });
  } catch (error) {
    console.error('Erreur liste approuvés:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// « Autour de moi » limité : on ne peut pas deviner le point d'un établissement
// en multipliant les positions de départ (règle 5).
const limiteAutour = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: { success: false, message: 'Trop de demandes, réessayez plus tard.' },
  keyGenerator: cleLimite,
  validate: validationLimite,
});
// GET /api/professionals/autour?lat=..&lng=..&type=clinic&rayonKm=20 — « Autour de moi »
// Les établissements dont la position est posée (et non en attente de vérification),
// du plus proche au plus loin. La position du visiteur sert au calcul puis est oubliée :
// elle n'est ni enregistrée ni journalisée. Le point exact du pro ne sort pas : seulement
// une distance arrondie (distancePublique).
router.get('/autour', limiteAutour, async (req, res) => {
  try {
    const { lat, lng, type } = req.query;
    if (!coordonneesValides(lat, lng)) {
      return res.status(400).json({ success: false, message: 'Position introuvable. Autorisez la localisation puis réessayez.' });
    }
    const rayonKm = Math.min(Math.max(Number(req.query.rayonKm) || 20, 1), 100);
    const where = {
      status: 'approved', isActive: true, subscriptionStatus: { [Op.in]: STATUTS_VISIBLES },
      latitude: { [Op.ne]: null }, longitude: { [Op.ne]: null }, positionAVerifier: { [Op.not]: true },
    };
    if (type) where.type = String(type);
    const comptes = await ProfessionalAccount.findAll({ where, attributes: COLONNES_LISTE });
    const proches = comptes
      .map((c) => ({ c, m: distanceMetres(Number(lat), Number(lng), c.latitude, c.longitude) }))
      .filter(({ m }) => m <= rayonKm * 1000)
      .sort((a, b) => a.m - b.m)
      .slice(0, 100)
      .map(({ c, m }) => ({ ...lignePublique(c), distanceM: distancePublique(m) }));
    res.json({ success: true, rayonKm, accounts: proches });
  } catch (error) {
    console.error('Erreur autour de moi:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// GET /api/professionals/search?q=xxx&type=clinic - Recherche
router.get('/search', async (req, res) => {
  try {
    const { q, type } = req.query;
    if (!q) return res.json({ success: true, accounts: [] });
    const accounts = await ProfessionalAccount.searchAccounts(q, type || null);
    const sanitized = (accounts || []).map(lignePublique);
    res.json({ success: true, accounts: sanitized });
  } catch (error) {
    console.error('Erreur recherche:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// GET /api/professionals/:id - Détails d'un compte
router.get('/detail/:id', async (req, res) => {
  try {
    // Adresse mal formée (lien coupé, copié de travers) : « non trouvé », pas une erreur serveur
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Compte non trouvé' });
    }
    const account = await ProfessionalAccount.findByPk(req.params.id);
    if (!account || !account.isActive) {
      return res.status(404).json({ success: false, message: 'Compte non trouvé' });
    }
    // Un compte non approuvé n'est visible que par son propriétaire ou un admin
    const user = await utilisateurOptionnel(req);
    const estProprietaire = !!user && account.ownerNumeroH === user.numeroH;
    const estAdmin = !!user && (estAdminUtilisateur(user) || isAnyAdmin(user));
    if (account.status !== 'approved' && !estProprietaire && !estAdmin) {
      return res.status(404).json({ success: false, message: 'Compte non trouvé' });
    }
    const vue = (estProprietaire || estAdmin) ? sanitizeAccountForOwner(account) : sanitizeAccountForPublic(account);
    res.json({
      success: true,
      account: { ...vue, hasGestionInterne: await compteAGestionInterne(account), ...((estProprietaire || estAdmin) ? { abonnementAJour: await abonnementAJour(account) } : {}) },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// Lit une image « data: » : en base64 (photo PNG/JPG) ou en texte (logo SVG de la
// galerie, « data:image/svg+xml;utf8,… »). Avant, tout était lu comme du base64 :
// les logos SVG sortaient cassés.
function decodeDataUrl(dataUrl) {
  const commaIdx = dataUrl.indexOf(',');
  const header = dataUrl.substring(0, commaIdx);
  const body = dataUrl.substring(commaIdx + 1);
  const mime = (header.match(/^data:([^;,]+)/) || [])[1] || 'image/png';
  const buffer = /;base64/i.test(header)
    ? Buffer.from(body, 'base64')
    : Buffer.from(decodeURIComponent(body), 'utf8');
  return { mime, buffer };
}

// Logos des listes : une page en charge beaucoup d'un coup, ils ont leur propre limite
// (hors de la limite générale, voir server.js)
const limiteLogos = rateLimit({
  windowMs: 15 * 60 * 1000, max: 3000, keyGenerator: cleLimite, validate: validationLimite,
  message: { success: false, message: 'Trop de demandes, réessayez plus tard.' },
});

/** Envoie le logo réduit. `table`, `cle` et `visible` sont fixés dans le code, jamais par le visiteur. */
async function envoyerLogo(req, res, { table, colonne, cle, visible, valeur }) {
  try {
    const lire = (champ) => sequelize.query(
      `SELECT ${champ} AS v FROM ${table} WHERE ${cle} = :valeur AND ${visible} LIMIT 1`,
      { replacements: { valeur }, type: sequelize.QueryTypes.SELECT }
    ).then(([ligne]) => ligne?.v);
    const empreinte = await lire(empreinteSql(colonne));
    if (!empreinte) return res.status(404).end();
    const { mime, buffer } = await logoReduit(empreinte, async () => decodeDataUrl(await lire(colonne)));
    if (!/^image\//i.test(mime)) return res.status(404).end();
    res.set('Content-Type', mime);
    // Adresse à jour : gardé un an par le téléphone. Ancienne adresse : une minute.
    res.set('Cache-Control', req.query.v === empreinte ? 'public, max-age=31536000, immutable' : 'public, max-age=60');
    res.set('Access-Control-Allow-Origin', '*');
    // Un logo dessiné (SVG) ouvert seul ne peut rien exécuter
    res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox");
    return res.send(buffer);
  } catch {
    return res.status(500).end();
  }
}

// GET /api/professionals/logo/:id — logo d'un compte des listes publiques
router.get('/logo/:id', limiteLogos, (req, res) => envoyerLogo(req, res, {
  table: 'professional_accounts', colonne: 'photo', cle: 'id::text', visible: "status = 'approved' AND is_active = true", valeur: req.params.id,
}));

// GET /api/professionals/logo-gestion/:tenantCode — logo d'un établissement (listes des sites)
router.get('/logo-gestion/:tenantCode', limiteLogos, (req, res) => envoyerLogo(req, res, {
  table: 'management_tenants', colonne: 'logo_url', cle: 'tenant_code', visible: 'is_active = true', valeur: req.params.tenantCode,
}));

// GET /api/professionals/pwa-icon/:id — sert le logo du pro comme image pour le manifest PWA
router.get('/pwa-icon/:id', async (req, res) => {
  try {
    const account = await ProfessionalAccount.findByPk(req.params.id, {
      attributes: ['photo', 'isActive']
    });
    if (!account?.photo || !account.isActive) {
      return res.status(302).redirect('/logo-moftal.svg');
    }
    const photo = account.photo;
    if (photo.startsWith('data:')) {
      const { mime, buffer } = decodeDataUrl(photo);
      res.set('Content-Type', mime);
      res.set('Cache-Control', 'public, max-age=60'); // un nouveau logo apparaît vite partout
      res.set('Access-Control-Allow-Origin', '*');
      return res.send(buffer);
    }
    res.redirect(302, photo);
  } catch {
    res.status(302).redirect('/logo-moftal.svg');
  }
});

// GET /api/professionals/pro-manifest/:id — manifest PWA pour l'espace de gestion pro
router.get('/pro-manifest/:id', async (req, res) => {
  try {
    const account = await ProfessionalAccount.findByPk(req.params.id, {
      attributes: ['id', 'name', 'type', 'isActive', 'photo', 'planType', 'gestionInterneValidUntil', 'ownerNumeroH']
    });
    if (!account) return res.status(404).json({ error: 'Compte introuvable' });
    // Formule Visibilité + Rendez-vous : pas d'app installable → pas de manifest
    if (!(await compteAGestionInterne(account))) {
      return res.status(404).json({ error: "Formule Visibilité + Rendez-vous : pas d'application installable" });
    }

    const TYPE_COLORS = {
      clinic: '#1a8f1a', health_worker: '#1a8f1a',
      school: '#2563eb', madrasa: '#2563eb',
      mosque: '#f43f5e', ngo: '#f43f5e',
      enterprise: '#f59e0b', restaurant: '#f97316',
      transport: '#3b82f6', beauty: '#d946ef',
      artisan: '#57534e', security_agency: '#334155',
      lawyer: '#7f1d1d', legal_advisor: '#7f1d1d',
      mairie: '#1e40af', scientist: '#4f46e5',
      commerce: '#06b6d4', journalist: '#06b6d4',
      supplier: '#06b6d4', vendor: '#06b6d4', reseau: '#06b6d4',
    };

    const themeColor = TYPE_COLORS[account.type] || '#1a8f1a';
    const relativeStart = `/espace-pro/${account.id}`;
    const pageOrigin = req.query.origin ? decodeURIComponent(req.query.origin) : '';
    const startUrl = pageOrigin ? `${pageOrigin}${relativeStart}` : relativeStart;
    // Scope spécifique à ce compte — évite le conflit avec le scope "/" de l'app Moftal principale
    const scopeUrl = pageOrigin ? `${pageOrigin}${relativeStart}` : relativeStart;

    // Détecter le type MIME réel du logo
    let iconMime = 'image/svg+xml';
    if (account.photo?.startsWith('data:')) {
      const m = account.photo.match(/data:([^;]+);/);
      if (m) iconMime = m[1];
    }

    const iconUrl = `/api/professionals/pwa-icon/${account.id}`;
    const icons = account.photo ? [
      { src: iconUrl, sizes: 'any', type: iconMime, purpose: 'any' },
      { src: iconUrl, sizes: 'any', type: iconMime, purpose: 'maskable' },
      { src: '/logo-moftal.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ] : [
      { src: '/logo-moftal.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: '/logo-moftal.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
    ];

    const manifest = {
      id: startUrl,
      name: account.name,
      short_name: account.name.slice(0, 12),
      description: `Gestion — ${account.name}`,
      start_url: startUrl,
      scope: scopeUrl,
      display: 'standalone',
      orientation: 'portrait',
      lang: 'fr',
      background_color: '#ffffff',
      theme_color: themeColor,
      icons,
    };

    res.set('Content-Type', 'application/manifest+json');
    res.set('Cache-Control', 'public, max-age=3600');
    res.set('Access-Control-Allow-Origin', '*');
    return res.json(manifest);
  } catch {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// GET /api/professionals/tenant-icon/:tenantCode — sert le logo du tenant comme vraie image
router.get('/tenant-icon/:tenantCode', async (req, res) => {
  try {
    const [tenant] = await sequelize.query(
      `SELECT mt.logo_url, pa.photo
       FROM management_tenants mt
       LEFT JOIN professional_accounts pa ON pa.tenant_code = mt.tenant_code
       WHERE mt.tenant_code = :code LIMIT 1`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    const logo = tenant?.logo_url || tenant?.photo;
    // ?fallback=none : pas de logo Moftal à la place (Gestion Interne = logo du pro uniquement)
    if (!logo) {
      if (req.query.fallback === 'none') return res.status(404).end();
      return res.status(302).redirect('/logo-moftal.svg');
    }

    if (logo.startsWith('data:')) {
      const { mime, buffer } = decodeDataUrl(logo);
      res.set('Content-Type', mime);
      res.set('Cache-Control', 'public, max-age=60'); // un nouveau logo apparaît vite partout
      res.set('Access-Control-Allow-Origin', '*');
      return res.send(buffer);
    }
    res.redirect(302, logo);
  } catch {
    if (req.query.fallback === 'none') return res.status(404).end();
    res.status(302).redirect('/logo-moftal.svg');
  }
});

// Couleur de l'icône selon le secteur (quand l'établissement n'a pas encore de logo)
const TENANT_ICON_COLORS = {
  clinic: '#1a8f1a', health_worker: '#1a8f1a', school: '#1a8f1a', madrasa: '#0891b2',
  mosque: '#1a8f1a', ngo: '#e11d48', enterprise: '#4f46e5', restaurant: '#ea580c',
  transport: '#1d4ed8', beauty: '#db2777', artisan: '#d97706', security_agency: '#475569',
  lawyer: '#7f1d1d', legal_advisor: '#7f1d1d',
  mairie: '#1d4ed8', scientist: '#4338ca', commerce: '#d97706', journalist: '#dc2626',
  supplier: '#0e7490', vendor: '#0891b2', reseau: '#2563eb', broker: '#b45309', producer: '#7c3aed',
};

// GET /api/professionals/tenant-icon-badged/:tenantCode — icône de l'app installée
// d'un établissement. C'est son application : uniquement SON logo (aucun logo Moftal).
// Sans logo : l'initiale de l'établissement sur la couleur de son secteur.
router.get('/tenant-icon-badged/:tenantCode', async (req, res) => {
  let tenant;
  try {
    [tenant] = await sequelize.query(
      `SELECT mt.name, mt.type, mt.logo_url, pa.photo FROM management_tenants mt
       LEFT JOIN professional_accounts pa ON pa.tenant_code = mt.tenant_code
       WHERE mt.tenant_code = :code LIMIT 1`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
  } catch { tenant = null; }

  const logo = tenant?.logo_url || tenant?.photo;
  const esc = (v) => String(v).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  let contenu;
  if (logo && (logo.startsWith('data:') || /^https?:\/\//.test(logo))) {
    contenu = `<rect width="100" height="100" rx="18" fill="white"/>
  <image href="${esc(logo)}" x="6" y="6" width="88" height="88" preserveAspectRatio="xMidYMid meet" clip-path="url(#main)"/>`;
  } else {
    const couleur = TENANT_ICON_COLORS[tenant?.type] || '#1a8f1a';
    const initiale = esc(((tenant?.name || '').trim()[0] || '•').toUpperCase());
    contenu = `<rect width="100" height="100" rx="18" fill="${couleur}"/>
  <text x="50" y="67" font-family="Arial, Helvetica, sans-serif" font-size="50" font-weight="700" fill="white" text-anchor="middle">${initiale}</text>`;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100" width="512" height="512">
  <defs><clipPath id="main"><rect width="100" height="100" rx="18"/></clipPath></defs>
  ${contenu}
</svg>`;
  res.set('Content-Type', 'image/svg+xml');
  res.set('Cache-Control', 'public, max-age=60'); // un nouveau logo apparaît vite partout
  res.set('Access-Control-Allow-Origin', '*');
  return res.send(svg);
});

// ─── Icône d'application (PNG) de l'établissement ─────────────────────────────
// Les téléphones (Chrome Android) n'acceptent qu'une image PNG comme icône d'app
// installée : pas de SVG. Le serveur n'a pas d'outil de dessin ; c'est la page de
// gestion qui dessine l'icône (logo, ou initiale sur la couleur du secteur) en PNG
// 512×512 et l'enregistre ici. « source » dit à partir de quoi elle a été dessinée,
// pour la redessiner quand le logo change.
async function ensureTenantIconColumns() {
  return uneSeuleFois('professionals:ensureTenantIconColumns', async () => {
  await sequelize.query(`
    ALTER TABLE management_tenants ADD COLUMN IF NOT EXISTS icon_png TEXT;
    ALTER TABLE management_tenants ADD COLUMN IF NOT EXISTS icon_source VARCHAR(200);
  `);
  });
}

// GET /api/professionals/tenant-icon-png/:tenantCode/source — d'où vient l'icône actuelle
router.get('/tenant-icon-png/:tenantCode/source', async (req, res) => {
  try {
    await ensureTenantIconColumns();
    const [row] = await sequelize.query(
      'SELECT icon_source FROM management_tenants WHERE tenant_code = :code LIMIT 1',
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, source: row?.icon_source || null });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// GET /api/professionals/tenant-icon-png/:tenantCode — l'icône PNG (pour le manifest)
router.get('/tenant-icon-png/:tenantCode', async (req, res) => {
  try {
    await ensureTenantIconColumns();
    const [row] = await sequelize.query(
      'SELECT icon_png FROM management_tenants WHERE tenant_code = :code LIMIT 1',
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    if (!row?.icon_png?.startsWith('data:image/png')) return res.status(404).end();
    const { buffer } = decodeDataUrl(row.icon_png);
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=60');
    res.set('Access-Control-Allow-Origin', '*');
    return res.send(buffer);
  } catch { res.status(404).end(); }
});

// PUT /api/professionals/tenant-icon-png/:tenantCode — enregistre l'icône (propriétaire ou admin)
router.put('/tenant-icon-png/:tenantCode', authenticate, async (req, res) => {
  try {
    await ensureTenantIconColumns();
    const { png, source } = req.body || {};
    if (typeof png !== 'string' || !png.startsWith('data:image/png;base64,') || png.length > 3_000_000) {
      return res.status(400).json({ success: false, message: 'Icône invalide.' });
    }
    const [tenant] = await sequelize.query(
      'SELECT owner_numero_h FROM management_tenants WHERE tenant_code = :code LIMIT 1',
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    if (!tenant) return res.status(404).json({ success: false, message: 'Établissement introuvable.' });
    const role = String(req.user?.role || '').toLowerCase();
    const estAdmin = req.user?.isMasterAdmin || req.user?.isAdmin === true || role === 'admin' || role === 'super-admin';
    if (!estAdmin && tenant.owner_numero_h !== req.userId) {
      return res.status(403).json({ success: false, message: 'Non autorisé.' });
    }
    await sequelize.query(
      'UPDATE management_tenants SET icon_png = :png, icon_source = :source WHERE tenant_code = :code',
      { replacements: { png, source: String(source || '').slice(0, 200), code: req.params.tenantCode } }
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// GET /api/professionals/pro-manifest/by-tenant/:tenantCode — manifest PWA pour les pages gestion
router.get('/pro-manifest/by-tenant/:tenantCode', async (req, res) => {
  try {
    const { tenantCode } = req.params;
    // Identité FIXE de l'application de cet établissement : toujours la racine
    // /gestion-<type>/<code>, quelle que soit la page où l'on installe. Sinon
    // installer depuis /gestion-x/CODE puis /gestion-x/CODE/patients donnait deux
    // identités différentes → la même gestion installée deux fois.
    const demande = String(req.query.startUrl || '');
    const racine = demande.match(/^\/gestion-[^/?#]+\/[^/?#]+/);
    const relativeStart = racine ? racine[0] : `/gestion-interne`;
    const pageOrigin = req.query.origin ? decodeURIComponent(req.query.origin) : '';
    const startUrl = pageOrigin ? `${pageOrigin}${relativeStart}` : relativeStart;
    // Scope spécifique à cet établissement — évite le conflit avec le scope "/" de l'app Moftal principale
    const scopeUrl = pageOrigin ? `${pageOrigin}${relativeStart}` : relativeStart;

    await ensureTenantIconColumns().catch(() => {});
    const [tenant] = await sequelize.query(
      `SELECT mt.tenant_code, mt.name, mt.type, COALESCE(mt.logo_url, pa.photo) AS logo_url,
              (mt.icon_png IS NOT NULL) AS has_icon_png, mt.icon_source
       FROM management_tenants mt
       LEFT JOIN professional_accounts pa ON pa.tenant_code = mt.tenant_code
       WHERE mt.tenant_code = :code LIMIT 1`,
      { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT }
    );

    const name = tenant?.name || tenantCode;
    const TYPE_COLORS = {
      clinic: '#1a8f1a', health_worker: '#1a8f1a',
      school: '#2563eb', madrasa: '#2563eb',
      mosque: '#f43f5e', ngo: '#f43f5e',
      enterprise: '#f59e0b', restaurant: '#f97316',
      transport: '#3b82f6', beauty: '#d946ef',
      artisan: '#57534e', security_agency: '#334155',
      lawyer: '#7f1d1d', legal_advisor: '#7f1d1d',
      mairie: '#1e40af', scientist: '#4f46e5',
      commerce: '#06b6d4', journalist: '#06b6d4',
      supplier: '#06b6d4', vendor: '#06b6d4', reseau: '#06b6d4',
    };
    const themeColor = TYPE_COLORS[tenant?.type] || '#1a8f1a';

    const iconUrl = `/api/professionals/tenant-icon-badged/${tenantCode}`;
    // Toujours l'icône de l'établissement (son logo, ou son initiale) — jamais celle
    // de Moftal. Un logo PNG/JPG est donné tel quel en premier : c'est le format que
    // les téléphones Android acceptent comme icône d'application.
    const logoMime = (tenant?.logo_url || '').match(/^data:(image\/(?:png|jpeg|jpg|webp))/i)?.[1];
    // Icône PNG 512×512 dessinée par la gestion : celle que le téléphone utilise
    const iconVersion = encodeURIComponent(String(tenant?.icon_source || '1').slice(-24));
    const icons = [
      ...(tenant?.has_icon_png ? [
        { src: `/api/professionals/tenant-icon-png/${tenantCode}?v=${iconVersion}`, sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: `/api/professionals/tenant-icon-png/${tenantCode}?v=${iconVersion}`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ] : []),
      ...(!tenant?.has_icon_png && logoMime ? [
        { src: `/api/professionals/tenant-icon/${tenantCode}`, sizes: '512x512', type: logoMime, purpose: 'any' },
      ] : []),
      { src: iconUrl, sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: iconUrl, sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
    ];

    const manifest = {
      id: startUrl,
      name,
      short_name: name.slice(0, 12),
      description: `Gestion — ${name}`,
      start_url: startUrl,
      scope: scopeUrl,
      display: 'standalone',
      orientation: 'portrait',
      lang: 'fr',
      background_color: '#ffffff',
      theme_color: themeColor,
      icons,
      // Permet au téléphone de dire si CETTE app est déjà sur l'écran d'accueil
      // (navigator.getInstalledRelatedApps) : l'URL doit être celle du manifest.
      prefer_related_applications: false,
      related_applications: pageOrigin
        ? [{ platform: 'webapp', url: `${pageOrigin}/api/professionals/pro-manifest/by-tenant/${encodeURIComponent(tenantCode)}?startUrl=${encodeURIComponent(relativeStart)}&origin=${encodeURIComponent(pageOrigin)}` }]
        : [],
    };

    res.set('Content-Type', 'application/manifest+json');
    res.set('Cache-Control', 'public, max-age=3600');
    res.set('Access-Control-Allow-Origin', '*');
    return res.json(manifest);
  } catch {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ============ ESPACE PROPRIÉTAIRE ============

// GET /api/professionals/my-accounts - Mes comptes professionnels
// GET /api/professionals/mes-acces-employe — établissements où je travaille
// (accès donné par leur propriétaire, voir utils/accesEmployes.js)
router.get('/mes-acces-employe', authenticate, async (req, res) => {
  try {
    const rows = await mesAccesEmploye(req.user?.numeroH || req.userId);
    res.json({ success: true, etablissements: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

router.get('/my-accounts', authenticate, async (req, res) => {
  try {
    const accounts = await ProfessionalAccount.getByOwner(req.userId);
    const sanitized = (accounts || []).map(withValidation);
    res.json({ success: true, accounts: sanitized });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// POST /api/professionals/:id/ensure-tenant
// Auto-génère le tenant_code et l'entrée management_tenants si manquants
router.post('/:id/ensure-tenant', authenticate, async (req, res) => {
  try {
    const account = await ProfessionalAccount.findByPk(req.params.id);
    if (!account) return res.status(404).json({ success: false, message: 'Compte introuvable.' });

    const ownerMatch = account.ownerNumeroH === req.userId || account.ownerNumeroH === req.user?.numeroH;
    const isAdminUser = !!(req.user?.isMasterAdmin || req.user?.role === 'admin' || req.user?.role === 'super-admin');
    if (!ownerMatch && !isAdminUser) {
      return res.status(403).json({ success: false, message: 'Accès refusé.' });
    }

    if (account.status !== 'approved') {
      return res.status(400).json({ success: false, message: 'Le compte doit être approuvé.' });
    }
    if (!(await compteAGestionInterne(account))) {
      return res.status(403).json({
        success: false,
        code: 'FORMULE_VISIBILITE',
        message: 'La formule Visibilité + Rendez-vous n\'inclut pas la gestion interne. Passez à la formule Gestion Interne pour l\'activer.'
      });
    }

    // (Une vraie erreur d'enregistrement remonte au catch → 500 : jamais de
    // « succès » si la gestion interne n'a pas été créée en base.)
    const tenantCode = await assurerGestion(account);

    res.json({ success: true, tenantCode });
  } catch (e) {
    console.error('ensure-tenant:', e);
    res.status(500).json({ success: false, message: `Impossible de créer la gestion interne : ${e.message}` });
  }
});

// POST /api/professionals/:id/connect-client
router.post('/:id/connect-client', authenticate, async (req, res) => {
  try {
    const account = await ProfessionalAccount.findByPk(req.params.id);
    if (!account) return res.status(404).json({ success: false, message: 'Compte non trouvé' });
    if (account.ownerNumeroH !== req.userId) return res.status(403).json({ success: false, message: 'Non autorisé' });

    const { clientNumeroH } = req.body;
    if (!clientNumeroH) return res.status(400).json({ success: false, message: 'clientNumeroH requis' });

    // Le client est vraiment relié au compte (liste des membres, rôle « client ») :
    // avant, seul un message était envoyé et rien n'était enregistré.
    const client = await User.findByNumeroH(String(clientNumeroH).trim());
    if (!client) return res.status(404).json({ success: false, message: 'Aucun membre avec ce NuméroH.' });
    await sequelize.query(
      `INSERT INTO professional_account_members (professional_account_id, numero_h, role, nom_display, added_by)
       VALUES (:id, :n, 'client', :nom, :by)
       ON CONFLICT (professional_account_id, numero_h) DO UPDATE SET is_active = true`,
      { replacements: { id: account.id, n: client.numeroH, nom: `${client.prenom || ''} ${client.nomFamille || ''}`.trim(), by: req.userId } }
    );

    await Notification.createNotification({
      recipientNumeroH: client.numeroH,
      type: 'pro_member_added',
      title: 'Nouvel établissement',
      message: `${account.name} vous a ajouté(e) à ses clients. Vous le retrouverez dans « Mes établissements liés » sur votre profil.`,
      relatedId: account.id
    }).catch(() => {});

    res.json({ success: true, message: `Client connecté à ${account.name} avec succès.` });
  } catch (e) {
    console.error('connect-client:', e);
    res.status(500).json({ success: false, message: e.message });
  }
});

// PUT /api/professionals/:id - Mettre à jour mon compte
router.put('/:id', authenticate, async (req, res) => {
  try {
    const account = await ProfessionalAccount.findByPk(req.params.id);
    if (!account) {
      return res.status(404).json({ success: false, message: 'Compte non trouvé' });
    }
    // Le propriétaire modifie son compte ; un admin peut modifier le profil de
    // n'importe quel professionnel (nom de l'entreprise, logo, coordonnées…),
    // en formule Visibilité comme en Gestion Interne.
    if (account.ownerNumeroH !== req.userId && !estAdminUtilisateur(req.user)) {
      return res.status(403).json({ success: false, message: 'Non autorisé' });
    }
    if (account.ownerNumeroH !== req.userId) console.log(`✏️ Profil du compte ${account.id} modifié par l'admin ${req.userId}`);

  const { name, description, address, city, country, phone, email, services, specialties, photo, billingInfo } = req.body;
    // Ni numéro ni e-mail dans les textes publics (règle 5 ; sauf urgences)
    const refusProfil = estUrgence(account.type) ? null : refusContact(name, description, services, specialties);
    if (refusProfil) return res.status(400).json({ success: false, message: refusProfil });
    if (name && name.trim().toLowerCase() !== String(account.name || '').toLowerCase()) {
      const proprietaire = await findUserFollowingAlias(account.ownerNumeroH);
      const refusReserve = refusNomReserve(name, proprietaire);
      if (refusReserve) return res.status(409).json({ success: false, message: refusReserve, champ: 'name' });
    }
    await account.update({
      name: name || account.name,
      description: description !== undefined ? description : account.description,
      address: address !== undefined ? address : account.address,
      city: city !== undefined ? city : account.city,
      country: country !== undefined ? country : account.country,
      phone: phone !== undefined ? phone : account.phone,
      email: email !== undefined ? email : account.email,
      services: services !== undefined ? services : account.services,
      specialties: specialties !== undefined ? specialties : account.specialties,
      // Le logo est obligatoire : une valeur vide ne l'efface pas
      photo: photo ? photo : account.photo,
      billingInfo: billingInfo !== undefined ? billingInfo : account.billingInfo
    });

    // Synchroniser management_tenants pour que la vitrine publique soit à jour
    if (account.tenant_code) {
      await sequelize.query(
        `UPDATE management_tenants SET name=:name, description=:desc, address=:addr, phone=:phone, email=:email, logo_url=COALESCE(NULLIF(:logo, ''), logo_url) WHERE tenant_code=:code`,
        { replacements: { name: account.name, desc: account.description || '', addr: account.address || '', phone: account.phone || '', email: account.email || '', logo: account.photo || null, code: account.tenant_code } }
      );
    }

    res.json({ success: true, account: sanitizeAccountForOwner(account) });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// ============ POSITION DE L'ÉTABLISSEMENT ============

// Photo de la façade : envoyée au stockage d'images ; en local, on garde la photo compressée.
async function enregistrerPhotoFacade(photo) {
  if (!photo || typeof photo !== 'string') return null;
  if (photo.startsWith('http')) return photo;
  const m = photo.match(/^data:(image\/[a-z+]+);base64,(.+)$/i);
  if (!m) throw Object.assign(new Error('Photo de façade invalide.'), { status: 400 });
  if (photo.length > 3_000_000) throw Object.assign(new Error('Photo de façade trop lourde.'), { status: 400 });
  try {
    const url = await uploadToImageKit(Buffer.from(m[2], 'base64'), `facade.${m[1].split('/')[1].replace('jpeg', 'jpg')}`, 'facades');
    if (url) return url;
  } catch (e) {
    if (process.env.NODE_ENV === 'production' || process.env.RENDER) {
      throw Object.assign(new Error('La photo de la façade n\'a pas pu être enregistrée. Réessayez.'), { status: 503 });
    }
    console.warn('photo façade → stockage:', e.message);
  }
  return photo;
}

async function notifierAdminsPosition(account) {
  try {
    const admins = await User.findAll({
      where: { [Op.or]: [{ role: { [Op.in]: ['admin', 'super-admin'] } }, { numeroH: SUPER_ADMIN_7 }], isActive: true },
      attributes: ['numeroH'],
    });
    for (const a of admins) {
      await notifier(a.numeroH, 'general',
        `« ${account.name} » a posé sa position dans le quartier « ${account.quartierGps} », mais son adresse déclarée est « ${[account.address, account.city].filter(Boolean).join(', ') || '—'} ». À vérifier dans Admin → Positions à vérifier.`,
        '📍 Position d\'établissement à vérifier');
    }
  } catch (e) { console.warn('notification position:', e.message); }
}

// PUT /api/professionals/:id/position — le pro (ou l'admin) pose la position de l'établissement
// { latitude, longitude, repere, photoFacade?, quartierGps? }
router.put('/:id/position', authenticate, async (req, res) => {
  try {
    const account = await ProfessionalAccount.findByPk(req.params.id);
    if (!account) return res.status(404).json({ success: false, message: 'Compte non trouvé' });
    const estAdmin = estAdminUtilisateur(req.user) || isAnyAdmin(req.user);
    if (account.ownerNumeroH !== req.userId && !estAdmin) {
      return res.status(403).json({ success: false, message: 'Non autorisé' });
    }
    const { latitude, longitude } = req.body;
    if (!coordonneesValides(latitude, longitude)) {
      return res.status(400).json({ success: false, message: 'Position invalide. Touchez « Je suis dans mon établissement » ou placez le point sur la carte.' });
    }
    const repere = String(req.body.repere || '').trim().slice(0, 300);
    if (repere.length < 5) {
      return res.status(400).json({ success: false, message: 'Écrivez un repère pour aider vos clients (ex : portail bleu en face de la mosquée).' });
    }
    // Quartier trouvé par le serveur (le téléphone pouvait l'inventer ou l'omettre) ;
    // celui du téléphone ne sert que si le service de carte ne répond pas.
    const trouve = await adresseDuPoint(latitude, longitude);
    const quartierGps = String(trouve?.quartier || req.body.quartierGps || '').trim().slice(0, 255) || null;
    const photoFacade = req.body.photoFacade ? await enregistrerPhotoFacade(req.body.photoFacade) : account.photoFacade;
    // Le quartier du GPS est comparé à l'adresse déclarée ; un admin qui pose la
    // position la vérifie lui-même.
    const aVerifier = !estAdmin && !!quartierGps && !quartierCorrespond(quartierGps, account.address, account.city);

    await account.update({
      latitude: Number(latitude), longitude: Number(longitude), repere, photoFacade, quartierGps,
      positionAVerifier: aVerifier, positionLe: new Date(),
    });
    if (aVerifier) await notifierAdminsPosition(account);
    res.json({
      success: true,
      aVerifier,
      message: aVerifier
        ? `Position enregistrée. Elle est dans le quartier « ${quartierGps} », différent de votre adresse : l'administrateur va vérifier. Corrigez votre adresse si besoin.`
        : 'Position de votre établissement enregistrée. Vos clients seront guidés jusqu\'ici après un rendez-vous accepté.',
      account: sanitizeAccountForOwner(account),
    });
  } catch (error) {
    console.error('Erreur position établissement:', error);
    res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'Erreur serveur' });
  }
});

// GET /api/professionals/admin/positions-a-verifier — quartier GPS ≠ adresse déclarée
router.get('/admin/positions-a-verifier', authenticate, requireAdmin, async (req, res) => {
  try {
    const comptes = await ProfessionalAccount.findAll({
      where: { positionAVerifier: true, isActive: true },
      order: [['position_le', 'DESC']],
    });
    res.json({ success: true, comptes: comptes.map((c) => ({
      id: c.id, name: c.name, type: c.type, photo: c.photo, address: c.address, city: c.city,
      quartierGps: c.quartierGps, latitude: c.latitude, longitude: c.longitude, repere: c.repere, photoFacade: c.photoFacade, positionLe: c.positionLe,
    })) });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// PUT /api/professionals/admin/:id/position-verifiee — l'admin valide la position
router.put('/admin/:id/position-verifiee', authenticate, requireAdmin, async (req, res) => {
  try {
    const account = await ProfessionalAccount.findByPk(req.params.id);
    if (!account) return res.status(404).json({ success: false, message: 'Compte non trouvé' });
    await account.update({ positionAVerifier: false });
    res.json({ success: true, message: 'Position validée.' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// ============ ADMINISTRATION ============

// GET /api/professionals/admin/pending - Comptes en attente (admin ou admin secteur)
router.get('/admin/pending', authenticate, requireAdminOrSectorAdmin, async (req, res) => {
  try {
    let accounts = await ProfessionalAccount.getPendingAccounts();
    if (req.managedSectors && req.managedSectors.length > 0) {
      const types = getProTypesForSectors(req.managedSectors);
      accounts = accounts.filter(a => types.includes(a.type));
    }
    // Petit admin (G0) : seulement 50% + accordés
    if (isSubAdmin0(req.user)) {
      accounts = filterProsForSubAdmin(accounts);
    }
    res.json({ success: true, accounts });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// GET /api/professionals/admin/tenants - Tous les espaces Gestion Interne (admin seulement)
router.get('/admin/tenants', authenticate, requireAdmin, async (req, res) => {
  try {
    const tenants = await sequelize.query(
      `SELECT mt.*, pa.id as professional_account_id, pa.description, pa.address, pa.city, pa.phone, pa.email, pa.photo
       FROM management_tenants mt
       LEFT JOIN professional_accounts pa ON pa.tenant_code = mt.tenant_code
       WHERE mt.is_active = true
       ORDER BY mt.type, mt.name`,
      { type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, tenants });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// GET /api/professionals/admin/all - Tous les comptes (admin ou admin secteur)
router.get('/admin/all', authenticate, requireAdminOrSectorAdmin, async (req, res) => {
  try {
    const { type, status } = req.query;
    // « desactives » : comptes désactivés (ancienne suppression), pour pouvoir
    // les supprimer définitivement depuis l'admin
    const where = { isActive: status !== 'desactives' };
    if (type) where.type = type;
    if (status && status !== 'desactives') where.status = status;
    if (req.managedSectors && req.managedSectors.length > 0) {
      const types = getProTypesForSectors(req.managedSectors);
      where.type = types.length === 1 ? types[0] : { [Op.in]: types };
    }
    let accounts = await ProfessionalAccount.findAll({ where, order: [['created_at', 'DESC']] });
    // Petit admin (G0) : seulement 50% + accordés
    if (isSubAdmin0(req.user)) {
      accounts = filterProsForSubAdmin(accounts);
    }
    res.json({ success: true, accounts });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// POST /api/professionals/admin/grant-visibility/:id - Accorder visibilité au petit admin (G7 seulement)
router.post('/admin/grant-visibility/:id', authenticate, async (req, res) => {
  try {
    if (!isSuperAdmin7(req.user)) {
      return res.status(403).json({ success: false, message: 'Réservé au super admin principal' });
    }
    const account = await ProfessionalAccount.findByPk(req.params.id);
    if (!account) return res.status(404).json({ success: false, message: 'Compte non trouvé' });
    await account.update({ grantedToSubAdmin: true });
    res.json({ success: true, message: `Visibilité accordée au petit admin pour "${account.name}"` });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// POST /api/professionals/admin/revoke-visibility/:id - Retirer visibilité au petit admin (G7 seulement)
router.post('/admin/revoke-visibility/:id', authenticate, async (req, res) => {
  try {
    if (!isSuperAdmin7(req.user)) {
      return res.status(403).json({ success: false, message: 'Réservé au super admin principal' });
    }
    const account = await ProfessionalAccount.findByPk(req.params.id);
    if (!account) return res.status(404).json({ success: false, message: 'Compte non trouvé' });
    await account.update({ grantedToSubAdmin: false });
    res.json({ success: true, message: `Visibilité retirée pour "${account.name}"` });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// POST /api/professionals/admin/approve/:id - Approuver un compte (admin ou admin secteur)
router.post('/admin/approve/:id', authenticate, async (req, res) => {
  try {
    const account = await ProfessionalAccount.findByPk(req.params.id);
    if (!account) {
      return res.status(404).json({ success: false, message: 'Compte non trouvé' });
    }
    const canApprove = await canUserApproveProfessional(PageAdmin, req.user, account.type, account.subSector);
    if (!canApprove) {
      return res.status(403).json({
        success: false,
        message: 'Vous ne pouvez approuver que les comptes de votre secteur (santé, éducation ou échanges).'
      });
    }
    // Un compte en attente, ou rejeté par erreur, peut être approuvé (jamais un
    // compte déjà approuvé, qui relancerait l'essai gratuit).
    if (account.status !== 'pending' && account.status !== 'rejected') {
      return res.status(409).json({ success: false, message: `Ce compte n'est pas en attente (statut : ${account.status}).` });
    }
    // Un admin de secteur ne valide jamais son propre compte
    if (account.ownerNumeroH === req.userId && !isGlobalAdmin(req.user)) {
      return res.status(403).json({ success: false, message: 'Vous ne pouvez pas approuver votre propre compte.' });
    }

    const dejaApprouve = account.status === 'rejected' && !!account.approvedAt;
    if (dejaApprouve) {
      // Déjà approuvé une fois puis rejeté : on rétablit le compte sans relancer
      // l'essai gratuit (l'abonnement garde ses dates).
      await account.update({ status: 'approved', approvedBy: req.userId, rejectionReason: null });
    } else {
      if (account.status === 'rejected') await account.update({ rejectionReason: null });
      await finalizeApproval(account, req.userId);
    }

    // Notifier le propriétaire
    const typeLabels = {
      clinic: 'Clinique/Hôpital',
      security_agency: 'Agence de sécurité',
      lawyer: 'Avocat / Cabinet d\'avocats',
      legal_advisor: 'Cabinet de conseil juridique',
      journalist: 'Journaliste',
      enterprise: 'Entreprise',
      school: 'École/Professeur',
      supplier: 'Fournisseur',
      vendor: 'Vendeur',
      producer: 'Entreprise de production',
      broker: 'Démarcheur / Location'
    };

    await Notification.createNotification({
      recipientNumeroH: account.ownerNumeroH,
      type: 'account_approved',
      title: 'Compte approuvé !',
      // Un compte rétabli (déjà approuvé une fois) garde ses dates : pas de nouvel essai
      message: dejaApprouve
        ? `Votre compte ${typeLabels[account.type] || account.type} "${account.name}" est de nouveau approuvé. Votre abonnement garde ses dates.`
        : `Votre compte ${typeLabels[account.type] || account.type} "${account.name}" a été approuvé ! Vous bénéficiez de 3 mois d'essai gratuit. Profitez-en pour explorer votre espace professionnel, recevoir des rendez-vous et gérer votre activité.`,
      relatedId: account.id
    });

    res.json({ success: true, message: 'Compte approuvé', account });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// POST /api/professionals/admin/subscription/:id - Mettre à jour le statut d'abonnement (paiement)
router.post('/admin/subscription/:id', authenticate, requireAdmin, async (req, res) => {
  try {
    const account = await ProfessionalAccount.findByPk(req.params.id);
    if (!account) {
      return res.status(404).json({ success: false, message: 'Compte non trouvé' });
    }

    const { status, validUntil, renew } = req.body;
    const allowed = ['never_paid', 'active', 'overdue', 'blocked'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ success: false, message: 'Statut d\'abonnement invalide' });
    }

    // Calcul de la date de validité
    let newValidUntil = account.subscriptionValidUntil;
    let periodeGardee = false;
    if (validUntil) {
      newValidUntil = new Date(validUntil);
    } else if (status === 'active') {
      if (renew && account.subscriptionValidUntil && new Date(account.subscriptionValidUntil) > new Date()) {
        // Renouvellement : prolonger depuis la date d'expiration actuelle
        newValidUntil = new Date(account.subscriptionValidUntil);
        newValidUntil.setDate(newValidUntil.getDate() + 30);
      } else {
        // Nouvelle activation : 30 jours depuis aujourd'hui, sans jamais raccourcir
        // une période gratuite ou payée encore en cours (compte débloqué par l'admin)
        newValidUntil = new Date();
        newValidUntil.setDate(newValidUntil.getDate() + 30);
        const enCours = account.subscriptionValidUntil ? new Date(account.subscriptionValidUntil) : null;
        if (enCours && enCours > newValidUntil) { newValidUntil = enCours; periodeGardee = true; }
      }
    } else if (status === 'blocked' || status === 'overdue') {
      // Pas de changement sur la date (garder l'historique)
    } else if (status === 'never_paid') {
      newValidUntil = null;
    }

    await account.update({
      subscriptionStatus: status,
      subscriptionValidUntil: newValidUntil,
      // Dès qu'un admin confirme un paiement (activation manuelle), ce n'est plus un essai
      ...(status === 'active' && !periodeGardee ? { isTrial: false } : {})
    });

    // Gestion interne créée si elle manque (jamais pour Visibilité + Rendez-vous)
    if (status === 'active' && !account.tenant_code && account.type !== 'moftal_vendor') await assurerGestion(account);

    // Envoyer une notification si activation ou suspension
    if (status === 'active') {
      const expiryDate = newValidUntil ? new Date(newValidUntil).toLocaleDateString('fr-FR') : '?';
      await Notification.createNotification({
        recipientNumeroH: account.ownerNumeroH,
        type: 'subscription_activated',
        title: 'Abonnement activé !',
        message: `Votre abonnement pour "${account.name}" est actif jusqu'au ${expiryDate}. Vous pouvez accéder à votre dashboard.`,
        relatedId: account.id
      });
    } else if (status === 'blocked') {
      await Notification.createNotification({
        recipientNumeroH: account.ownerNumeroH,
        type: 'subscription_blocked',
        title: 'Abonnement suspendu',
        message: `L'accès à votre compte "${account.name}" a été suspendu par l'administrateur. Contactez-le pour régulariser.`,
        relatedId: account.id
      });
    }

    return res.json({ success: true, account: sanitizeAccountForPublic(account) });
  } catch (error) {
    console.error('Erreur abonnement pro:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// POST /api/professionals/admin/check-expired - Passer les abonnements expirés en "overdue"
router.post('/admin/check-expired', authenticate, requireAdmin, async (req, res) => {
  try {
    const now = new Date();
    const expired = await ProfessionalAccount.findAll({
      where: {
        subscriptionStatus: 'active',
        subscriptionValidUntil: { [Op.lt]: now }
      }
    });

    const ADMIN_NUMERO_H = 'G7C7P7R7E7F7 7';

    for (const account of expired) {
      await account.update({ subscriptionStatus: 'overdue' });

      // Notifier le professionnel
      await Notification.createNotification({
        recipientNumeroH: account.ownerNumeroH,
        type: 'subscription_expired',
        title: account.isTrial ? 'Essai gratuit terminé' : 'Abonnement expiré',
        message: `« ${account.name} » reste visible et reçoit toujours des demandes. Réglez votre abonnement pour les voir et retrouver vos données : tout est gardé.`,
        relatedId: account.id
      });

      // Notifier l'admin pour les comptes en essai expiré → à facturer
      if (account.isTrial) {
        await Notification.createNotification({
          recipientNumeroH: ADMIN_NUMERO_H,
          type: 'trial_expired',
          title: '💰 Essai expiré — À facturer',
          message: `L'essai gratuit de "${account.name}" (${account.type}) est terminé. Propriétaire : ${account.ownerNumeroH}. Contactez-le pour l'abonnement.`,
          relatedId: account.id
        });
      }
    }

    return res.json({ success: true, updated: expired.length, message: `${expired.length} abonnement(s) passé(s) en retard.` });
  } catch (error) {
    console.error('Erreur check-expired:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// POST /api/professionals/admin/reject/:id - Rejeter un compte (admin ou admin secteur)
router.post('/admin/reject/:id', authenticate, async (req, res) => {
  try {
    const account = await ProfessionalAccount.findByPk(req.params.id);
    if (!account) {
      return res.status(404).json({ success: false, message: 'Compte non trouvé' });
    }
    const canReject = await canUserApproveProfessional(PageAdmin, req.user, account.type, account.subSector);
    if (!canReject) {
      return res.status(403).json({
        success: false,
        message: 'Vous ne pouvez rejeter que les comptes de votre secteur (santé, éducation ou échanges).'
      });
    }

    const { reason } = req.body;
    await account.update({
      status: 'rejected',
      rejectionReason: reason || 'Demande rejetée par l\'administrateur'
    });

    await Notification.createNotification({
      recipientNumeroH: account.ownerNumeroH,
      type: 'account_rejected',
      title: 'Compte non approuvé',
      message: `Votre demande "${account.name}" a été rejetée. Raison: ${reason || 'Non spécifiée'}`,
      relatedId: account.id
    });

    res.json({ success: true, message: 'Compte rejeté', account });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// DELETE /api/professionals/admin/:id - Supprimer un compte (admin)
router.delete('/admin/:id', authenticate, requireAdmin, async (req, res) => {
  try {
    const account = await ProfessionalAccount.findByPk(req.params.id);
    if (!account) {
      return res.status(404).json({ success: false, message: 'Compte non trouvé' });
    }
    // Suppression par l'admin : le compte disparaît partout (listes, espace du pro),
    // sa gestion interne et son site client sont désactivés, et son nom redevient
    // libre. Les données restent en base (rien n'est détruit définitivement).
    await account.update({ isActive: false });
    if (account.tenant_code) {
      await sequelize.query(
        `UPDATE management_tenants SET is_active = false WHERE tenant_code = :code`,
        { replacements: { code: account.tenant_code } }
      );
    }
    res.json({ success: true, message: `Compte « ${account.name} » supprimé` });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// DELETE /api/professionals/admin/:id/definitif — suppression DÉFINITIVE (admin)
// Le compte pro, sa gestion interne et toutes ses données (patients, élèves,
// ventes, publications, rendez-vous, membres, portefeuille…) sont effacés de la
// base, comme s'il n'avait jamais existé ; son nom redevient libre.
// Les tables concernées sont trouvées dans la base elle-même (colonne tenant_code
// ou identifiant du compte) : une gestion ajoutée plus tard est couverte aussi.
// Tout se fait en une transaction : en cas d'erreur, rien n'est supprimé.
// @route   GET /api/professionals/admin/droits-echange
// @desc    Admin : secteurs d'Échange ouverts à chaque personne (par NuméroH),
//          avec l'état du paiement de chaque secteur
router.get('/admin/droits-echange', authenticate, requireAdmin, async (req, res) => {
  try {
    res.json({ success: true, droits: await tousLesDroits(), secteurs: SECTEURS_ECHANGE, prix: PRIX_VENDEUR_ECHANGE });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// @route   PUT /api/professionals/admin/:id/droits-echange
// @desc    Admin : donner (ou retirer) au propriétaire de ce compte — quel que soit
//          son type — le droit de publier dans Échange, secteur par secteur.
//          Chaque secteur ouvert est un compte vendeur Échange approuvé, que la
//          personne paie à son prix en plus de ses autres comptes.
//          { secteurs: [] } retire le droit.
router.put('/admin/:id/droits-echange', authenticate, requireAdmin, async (req, res) => {
  try {
    const secteurs = Array.isArray(req.body?.secteurs) ? req.body.secteurs.map(String) : null;
    if (!secteurs) return res.status(400).json({ success: false, message: 'Choisissez les secteurs.' });
    const inconnus = secteurs.filter((s) => !SECTEURS_ECHANGE.includes(s));
    if (inconnus.length) return res.status(400).json({ success: false, message: `Secteur inconnu : ${inconnus.join(', ')}` });
    const account = await ProfessionalAccount.findByPk(req.params.id);
    if (!account) return res.status(404).json({ success: false, message: 'Compte non trouvé' });
    const ouverts = await enregistrerDroits(
      { ownerNumeroH: account.ownerNumeroH, nom: account.name, telephone: account.phone, ville: account.city },
      secteurs, req.user?.numeroH || req.userId
    );
    if (ouverts.length) {
      const LIBELLES = { primaire: 'Alimentation', secondaire: 'Mode & Beauté', tertiaire: 'Maison & Construction', quaternaire: 'Technologie & Véhicules', nourriture: 'Plats & repas' };
      const detail = ouverts.map((s) => `${LIBELLES[s]} (${Number(PRIX_VENDEUR_ECHANGE[s]).toLocaleString('fr-FR')} GNF/mois)`).join(', ');
      await notifier(account.ownerNumeroH, 'echange_droit',
        `🛒 Vous pouvez publier dans la page Échange : ${detail}, après l'essai. C'est gratuit pendant 3 mois : vous pouvez commencer à publier tout de suite.`);
    }
    const droits = (await tousLesDroits())[account.ownerNumeroH] || [];
    res.json({ success: true, ouverts, droits });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// PUT /api/professionals/admin/:id/identite — l'admin modifie le nom et/ou le logo
// d'un compte pro (comptes créés pour des personnes éloignées). Le changement suit
// partout : compte pro, gestion interne, site vitrine, icône de l'app.
// @route   PUT /api/professionals/admin/:id/formule
// @desc    Admin : fixer la formule d'un compte (« visibility » = Visibilité +
//          Rendez-vous ; « full » = + Gestion Interne). Rien n'est supprimé :
//          les données de la gestion restent en base et réapparaissent si le
//          compte repasse en Gestion Interne.
router.put('/admin/:id/formule', authenticate, requireAdmin, async (req, res) => {
  try {
    const planType = req.body?.planType;
    if (!['visibility', 'full'].includes(planType)) {
      return res.status(400).json({ success: false, message: 'Formule invalide.' });
    }
    const account = await ProfessionalAccount.findByPk(req.params.id);
    if (!account) return res.status(404).json({ success: false, message: 'Compte non trouvé' });
    if (account.type === 'health_worker' && planType === 'full') {
      return res.status(400).json({ success: false, message: 'Un médecin indépendant a seulement la formule Visibilité + Rendez-vous.' });
    }
    await account.update({ planType });
    res.json({ success: true, account: { id: account.id, planType: account.planType } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

router.put('/admin/:id/identite', authenticate, requireAdmin, async (req, res) => {
  try {
    const account = await ProfessionalAccount.findByPk(req.params.id);
    if (!account) return res.status(404).json({ success: false, message: 'Compte non trouvé' });

    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const logo = typeof req.body.photo === 'string' ? req.body.photo.trim() : '';
    if (!name && !logo) {
      return res.status(400).json({ success: false, message: 'Indiquez un nom ou un logo.' });
    }
    if (logo && !/^data:image\//.test(logo) && !/^https?:\/\//.test(logo)) {
      return res.status(400).json({ success: false, message: 'Logo invalide : choisissez une image.' });
    }
    if (name && name.toLowerCase() !== String(account.name || '').toLowerCase()) {
      const refusReserve = refusNomReserve(name, await findUserFollowingAlias(account.ownerNumeroH));
      if (refusReserve) return res.status(409).json({ success: false, message: refusReserve });
      const pris = await ProfessionalAccount.findOne({
        where: { name: { [Op.iLike]: name }, status: { [Op.ne]: 'rejected' }, isActive: true, id: { [Op.ne]: account.id } }
      });
      if (pris) {
        return res.status(409).json({ success: false, message: `Le nom "${name}" est déjà utilisé par un autre établissement.` });
      }
    }

    await account.update({ ...(name ? { name } : {}), ...(logo ? { photo: logo } : {}) });
    if (account.tenant_code) {
      await sequelize.query(
        `UPDATE management_tenants SET name = COALESCE(NULLIF(:name, ''), name), logo_url = COALESCE(NULLIF(:logo, ''), logo_url)
         WHERE tenant_code = :code`,
        { replacements: { name, logo, code: account.tenant_code } }
      );
    }
    res.json({ success: true, message: 'Nom et logo enregistrés.', account: sanitizeAccountForPublic(account) });
  } catch (e) {
    console.error('admin identite pro:', e);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

router.delete('/admin/:id/definitif', authenticate, requireAdmin, async (req, res) => {
  try {
    const account = await ProfessionalAccount.findByPk(req.params.id);
    if (!account) return res.status(404).json({ success: false, message: 'Compte introuvable (déjà supprimé ?).' });
    const code = account.tenant_code || null;
    if (code && code.startsWith('DEMO-')) {
      return res.status(400).json({ success: false, message: 'Les espaces de démonstration ne peuvent pas être supprimés.' });
    }

    // Des clients ont payé et attendent : effacer le compte effacerait leurs commandes
    const enCours = await commandesNonTerminees({ compteId: account.id });
    if (enCours) return res.status(400).json({ success: false, message: `${enCours} commande(s) payée(s) ne sont pas terminées : livrez-les ou remboursez les clients avant de supprimer ce compte.` });

    // Argent Moftal Pay encore dû au pro : on prévient avant de l'effacer
    const [wallet] = await sequelize.query(
      `SELECT solde FROM professional_wallets WHERE pro_account_id = :id LIMIT 1`,
      { replacements: { id: account.id }, type: sequelize.QueryTypes.SELECT }
    ).catch(() => []);
    const solde = +(wallet?.solde || 0);
    if (solde > 0 && req.query.confirmerSolde !== '1') {
      return res.status(409).json({ success: false, solde, message: `Ce compte a encore ${solde.toLocaleString('fr-FR')} GNF sur son portefeuille Moftal Pay.` });
    }

    const colonnes = await sequelize.query(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = 'public'
         AND column_name IN ('tenant_code', 'professional_account_id', 'pro_account_id')
         AND table_name NOT IN ('professional_accounts', 'management_tenants')`,
      { type: sequelize.QueryTypes.SELECT }
    );

    // Ordre : une table qui en référence une autre (rendez-vous → patient) est
    // vidée avant elle, sinon PostgreSQL refuse la suppression.
    const liens = await sequelize.query(
      `SELECT conrelid::regclass::text AS enfant, confrelid::regclass::text AS parent
       FROM pg_constraint WHERE contype = 'f' AND conrelid <> confrelid`,
      { type: sequelize.QueryTypes.SELECT }
    );
    const tables = [...new Set(colonnes.map(c => c.table_name))];
    const restantes = new Set(tables);
    const ordre = [];
    while (restantes.size) {
      const libres = [...restantes].filter(t => !liens.some(l => l.parent === t && l.enfant !== t && restantes.has(l.enfant)));
      const lot = libres.length ? libres : [...restantes]; // cycle : on garde l'ordre restant
      for (const t of lot) { ordre.push(t); restantes.delete(t); }
    }
    colonnes.sort((a, b) => ordre.indexOf(a.table_name) - ordre.indexOf(b.table_name));

    const supprimees = {};
    await ensureConfreres();
    await ensureFriendMessagesTable();
    await sequelize.transaction(async (transaction) => {
      await sequelize.query(
        `DELETE FROM friend_messages WHERE link_id IN (SELECT id FROM confreres_pro WHERE :id IN (de_compte::text, vers_compte::text))`,
        { replacements: { id: String(account.id) }, transaction }
      );
      await sequelize.query('DELETE FROM confreres_pro WHERE :id IN (de_compte::text, vers_compte::text)', { replacements: { id: String(account.id) }, transaction });
      for (const { table_name, column_name } of colonnes) {
        const valeur = column_name === 'tenant_code' ? code : account.id;
        if (!valeur) continue;
        const [, meta] = await sequelize.query(
          `DELETE FROM "${table_name}" WHERE "${column_name}"::text = :valeur`,
          { replacements: { valeur: String(valeur) }, transaction }
        );
        const n = meta?.rowCount || 0;
        if (n) supprimees[table_name] = (supprimees[table_name] || 0) + n;
      }
      await sequelize.query(
        `DELETE FROM management_tenants WHERE professional_account_id::text = :id${code ? ' OR tenant_code = :code' : ''}`,
        { replacements: { id: String(account.id), code }, transaction }
      );
      await account.destroy({ transaction });
    });

    console.log(`🗑️ Compte pro supprimé définitivement : « ${account.name} » (${account.id}) par ${req.userId}`, supprimees);
    res.json({ success: true, message: `« ${account.name} » a été supprimé définitivement. Son nom est de nouveau libre.`, supprimees });
  } catch (error) {
    console.error('Suppression définitive compte pro:', error);
    res.status(500).json({ success: false, message: `Suppression impossible, rien n'a été effacé : ${error.message}` });
  }
});

// DEBUG: Compter les comptes professionnels présents en base
// GET /api/professionals/admin/debug-count
router.get('/admin/debug-count', authenticate, requireAdmin, async (req, res) => {
  try {
    const total = await ProfessionalAccount.count();
    const active = await ProfessionalAccount.count({ where: { isActive: true } });
    const approved = await ProfessionalAccount.count({ where: { status: 'approved', isActive: true } });
    return res.json({ success: true, total, active, approved });
  } catch (error) {
    console.error('Erreur debug-count:', error);
    return res.status(500).json({ success: false, message: 'Erreur debug-count' });
  }
});

export default router;
