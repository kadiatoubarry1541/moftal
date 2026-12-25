import { uneSeuleFois } from '../utils/uneSeuleFois.js';
import express from 'express';
import { relationsConfirmees, lienDeSang, lienDeclare, ontDesEnfantsEnsemble } from '../utils/liensFamille.js';
import multer from 'multer';
import { authenticate } from '../middleware/auth.js';
import User from '../models/User.js';
import CoupleLink from '../models/CoupleLink.js';
import CoupleActivity from '../models/CoupleActivity.js';
import CoupleMessage from '../models/CoupleMessage.js';
import PartnerRating from '../models/PartnerRating.js';
import { sequelize } from '../config/database.js';
import Notification from '../models/Notification.js';
import { uploadToImageKit } from '../services/imagekitStorage.js';
import { uploadToR2 } from '../services/r2Storage.js';
import { uploadToIDrive } from '../services/idriveStorage.js';
import { getIO } from '../socket.js';
import { notifierNouveauMessage } from '../services/notificationMessages.js';
import { Op } from 'sequelize';
import { OFFRES_GALERIES, coutVideo, genreMedia, resumeOffre, placeDansGalerie, refusOffre } from '../utils/offreGaleries.js';
import { estDeLaFamille } from '../services/enfantsSansCompte.js';

// Upload en mémoire — jamais sur le disque du serveur (effacé à chaque
// redémarrage/redéploiement) — puis envoyé vers le stockage cloud.
const uploadCouple = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const router = express.Router();
router.use(authenticate);

// Crée la table couple_activities si elle n'existe pas (dev ET production)
async function ensureCoupleActivityTable() {
  return uneSeuleFois('couple:ensureCoupleActivityTable', async () => {
  try {
    await sequelize.query(`
      CREATE TABLE IF NOT EXISTS "couple_activities" (
        "id"             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
        "numero_h1"      VARCHAR(255) NOT NULL,
        "numero_h2"      VARCHAR(255) NOT NULL,
        "from_numero_h"  VARCHAR(255) NOT NULL,
        "to_numero_h"    VARCHAR(255) NOT NULL,
        "type"           VARCHAR(50)  DEFAULT 'message',
        "content"        TEXT,
        "media_url"      TEXT,
        "is_active"      BOOLEAN      DEFAULT true,
        "created_at"     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        "updated_at"     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    await sequelize.query(`CREATE INDEX IF NOT EXISTS idx_ca_pair ON "couple_activities" ("numero_h1", "numero_h2");`).catch(() => {});
    await sequelize.query(`CREATE INDEX IF NOT EXISTS idx_ca_from ON "couple_activities" ("from_numero_h");`).catch(() => {});
    await sequelize.query(`ALTER TABLE "couple_activities" ALTER COLUMN "media_url" TYPE TEXT;`).catch(() => {});
  } catch (err) {
    console.warn('⚠️ ensureCoupleActivityTable:', err.message);
    throw err; // réessayé à la prochaine requête
  }
  }).catch(() => {});
}

// Crée la table couple_messages si elle n'existe pas (dev ET production)
async function ensureCoupleMessagesTable() {
  return uneSeuleFois('couple:ensureCoupleMessagesTable', async () => {
  try {
    await sequelize.query(`
      CREATE TABLE IF NOT EXISTS "couple_messages" (
        "id"             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
        "link_id"        UUID         NOT NULL,
        "numero_h"       VARCHAR(255) NOT NULL,
        "message_type"   VARCHAR(20)  DEFAULT 'text',
        "category"       VARCHAR(50)  DEFAULT 'information',
        "content"        TEXT         NOT NULL,
        "media_url"      TEXT,
        "created_at"     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        "updated_at"     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    await sequelize.query(`CREATE INDEX IF NOT EXISTS idx_cm_link ON "couple_messages" ("link_id");`).catch(() => {});
  } catch (err) {
    console.warn('⚠️ ensureCoupleMessagesTable:', err.message);
    throw err; // réessayé à la prochaine requête
  }
  }).catch(() => {});
}

/** Vérifie que l'utilisateur fait bien partie de ce lien de couple. */
function estDansLeLien(link, numeroH) {
  return !!link && (
    link.numeroH1 === numeroH || link.numeroH2 === numeroH ||
    link.husbandNumeroH === numeroH || link.wifeNumeroH === numeroH
  );
}

/** Envoi de messages : seulement sur un lien confirmé, actif et non archivé. */
function lienCoupleActif(link) {
  return !!link && link.status === 'active' && link.isActive !== false && !link.isArchived;
}

/** Admin : aucune condition, tout voir et tout gérer. */
const isAdmin = (user) =>
  !!(
    user &&
    (
      user.role === 'admin' ||
      user.role === 'super-admin' ||
      user.numeroH === 'G7C7P7R7E7F7 7' ||
      user.bypassRestrictions
    )
  );

/**
 * POST /api/couple/link
 *
 * Règles islamiques :
 *  - Un HOMME peut avoir jusqu'à 4 femmes actives simultanément
 *  - Une FEMME ne peut avoir qu'UN seul mari à la fois
 *  - On vérifie le genre de chaque partie pour appliquer la bonne règle
 */
router.post('/link', async (req, res) => {
  try {
    const user = req.user;
    const { partnerNumeroH, numeroMariageMairie } = req.body;

    if (!partnerNumeroH || !String(partnerNumeroH).trim()) {
      return res.status(400).json({ success: false, message: 'Le NumeroH du partenaire est obligatoire' });
    }

    const numeroMariage = numeroMariageMairie ? String(numeroMariageMairie).trim() : null;

    // Charger les deux profils complets (pour connaître les genres)
    const [fullUser, partner] = await Promise.all([
      User.findOne({ where: { numeroH: user.numeroH } }),
      User.findByNumeroH(partnerNumeroH)
    ]);

    if (!partner) {
      return res.status(404).json({ success: false, message: 'Aucun utilisateur trouvé avec ce NumeroH pour le partenaire' });
    }
    if (partner.numeroH === user.numeroH) {
      return res.status(400).json({ success: false, message: 'Vous ne pouvez pas vous lier à vous-même.' });
    }
    // Jamais de couple entre parent et enfant, grand-parent et petit-enfant, frère et sœur
    if (lienDeSang(await relationsConfirmees(user.numeroH, partner.numeroH))) {
      return res.status(400).json({ success: false, message: 'Impossible : cette personne est de votre famille proche dans l\'arbre (parent, enfant, grand-parent, frère ou sœur).' });
    }

    // Grand-parent, oncle, tante, neveu, nièce ajoutés à la famille : pas de couple
    const declare = await lienDeclare(user.numeroH, partner.numeroH);
    if (declare && !['cousin', 'cousine'].includes(declare)) {
      return res.status(400).json({ success: false, message: 'Impossible : cette personne est de votre famille (grand-parent, oncle, tante, neveu ou nièce) dans l\'arbre.' });
    }

    const userGenre   = (fullUser?.genre || user.genre || '').toUpperCase();
    const partnerGenre = (partner.genre || '').toUpperCase();

    // Déterminer qui est le mari et qui est la femme
    let husbandNumeroH, wifeNumeroH;
    if (userGenre === 'HOMME' && partnerGenre === 'FEMME') {
      husbandNumeroH = user.numeroH;
      wifeNumeroH    = partner.numeroH;
    } else if (userGenre === 'FEMME' && partnerGenre === 'HOMME') {
      husbandNumeroH = partner.numeroH;
      wifeNumeroH    = user.numeroH;
    } else if (userGenre && userGenre === partnerGenre) {
      // Un couple = un mari et une épouse : sinon l'un des deux serait enregistré à tort comme « épouse »
      return res.status(400).json({ success: false, message: 'Un lien de couple unit un homme et une femme : vous êtes tous deux enregistrés comme ' + (userGenre === 'FEMME' ? 'femmes.' : 'hommes.') });
    } else {
      // Genre manquant : on ne devine pas qui est le mari et qui est l'épouse
      return res.status(400).json({ success: false, message: (userGenre ? 'Le genre de cette personne' : 'Votre genre') + ' n\'est pas renseigné dans le profil. Complétez-le avant de créer le lien de couple.' });
    }

    // Vérification numéro mairie (toujours unique)
    if (numeroMariage) {
      const existingByNumero = await CoupleLink.findByNumeroMariage(numeroMariage);
      if (existingByNumero) {
        return res.status(400).json({ success: false, message: 'Ce numéro de mariage (mairie) est déjà utilisé.' });
      }
    }

    // Règle pour le MARI : maximum 4 épouses actives
    const wivesCount = await CoupleLink.countWives(husbandNumeroH);
    if (wivesCount >= 4) {
      return res.status(400).json({
        success: false,
        message: 'Cet homme a déjà 4 épouses actives. Selon l\'Islam, le maximum autorisé est 4.'
      });
    }

    // Règle pour la FEMME : elle ne peut avoir qu'un seul mari à la fois
    const wifeExistingHusband = await CoupleLink.getMyHusband(wifeNumeroH);
    if (wifeExistingHusband) {
      return res.status(400).json({
        success: false,
        message: 'Vous êtes déjà liée à un époux. Rompez le lien actuel avant d\'en créer un nouveau.'
      });
    }

    // Vérifier qu'un lien entre ces deux personnes n'existe pas déjà (actif ou en attente)
    const { Op } = await import('sequelize');
    const existingPair = await CoupleLink.findOne({
      where: {
        husbandNumeroH,
        wifeNumeroH,
        isActive: true,
        isArchived: false
      }
    });
    if (existingPair) {
      return res.status(400).json({ success: false, message: 'Un lien existe déjà entre vous deux.' });
    }

    const link = await CoupleLink.create({
      numeroH1: husbandNumeroH,
      numeroH2: wifeNumeroH,
      husbandNumeroH,
      wifeNumeroH,
      numeroMariageMairie: numeroMariage || null,
      status: 'pending',
      isArchived: false,
      initiatedByNumeroH: user.numeroH
    });

    // Notifier le partenaire destinataire
    try {
      const senderName = [user.prenom, user.nomFamille].filter(Boolean).join(' ') || user.numeroH;
      const recipientNumeroH = user.numeroH === husbandNumeroH ? wifeNumeroH : husbandNumeroH;
      await Notification.createNotification({
        recipientNumeroH,
        type: 'couple_request',
        title: 'Demande de lien de couple',
        message: `${senderName} vous a envoyé une demande de lien de couple.`,
        relatedId: link.id
      });
    } catch (e) { console.error('Notif couple_request:', e.message); }

    res.json({
      success: true,
      message: 'Demande envoyée. C\'est au destinataire (votre partenaire) de confirmer le lien.',
      link: { id: link.id, husbandNumeroH, wifeNumeroH, numeroMariageMairie: link.numeroMariageMairie },
      partner: { numeroH: partner.numeroH, prenom: partner.prenom, nomFamille: partner.nomFamille, photo: partner.photo, genre: partner.genre }
    });
  } catch (error) {
    console.error('Erreur création lien couple:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur lors de la création du lien' });
  }
});

/**
 * GET /api/couple/pending-invitations
 * Invitations en attente pour le destinataire (le partenaire confirme).
 */
router.get('/pending-invitations', async (req, res) => {
  try {
    const user = req.user;
    const links = await CoupleLink.getPendingInvitations(user.numeroH);
    const withInitiator = await Promise.all(
      links.map(async (link) => {
        const initiatorNumeroH = link.initiatedByNumeroH;
        const initiator = await User.findOne({
          where: { numeroH: initiatorNumeroH },
          attributes: ['numeroH', 'prenom', 'nomFamille', 'photo', 'genre']
        });
        return { ...link.toJSON(), initiator: initiator ? initiator.toJSON() : null };
      })
    );
    res.json({ success: true, invitations: withInitiator });
  } catch (error) {
    console.error('Erreur invitations couple:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * POST /api/couple/confirm/:linkId
 * Le destinataire (partenaire) confirme le lien.
 */
router.post('/confirm/:linkId', async (req, res) => {
  try {
    const user = req.user;
    const { linkId } = req.params;
    if (!UUID_RE.test(String(linkId || ''))) return res.status(404).json({ success: false, message: 'Lien non trouvé' });
    const link = await CoupleLink.findByPk(linkId);
    if (!link || !link.isActive) {
      return res.status(404).json({ success: false, message: 'Lien non trouvé' });
    }
    if (link.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'Ce lien n\'est plus en attente' });
    }
    // Un lien de couple n'est jamais confirmé à la place de la personne (pas même par un admin)
    const isDestinataire = link.initiatedByNumeroH !== user.numeroH && (link.numeroH1 === user.numeroH || link.numeroH2 === user.numeroH);
    if (!isDestinataire) {
      return res.status(403).json({ success: false, message: 'Seul le destinataire (votre partenaire) peut confirmer ce lien' });
    }
    // Les règles sont revérifiées à la confirmation : entre la demande et la
    // réponse, la situation a pu changer (deux demandes acceptées l'une après
    // l'autre donnaient deux maris à la même femme).
    const mari = await CoupleLink.getMyHusband(link.wifeNumeroH);
    if (mari && mari.id !== link.id) {
      return res.status(400).json({ success: false, message: user.numeroH === link.wifeNumeroH
        ? 'Vous avez déjà un mari confirmé : une femme ne peut avoir qu\'un seul mari à la fois.'
        : 'Impossible : cette femme a déjà un mari confirmé.' });
    }
    if (await CoupleLink.countWives(link.husbandNumeroH) >= 4) {
      return res.status(400).json({ success: false, message: 'Impossible : cet homme a déjà 4 épouses confirmées.' });
    }
    if (lienDeSang(await relationsConfirmees(link.husbandNumeroH, link.wifeNumeroH))) {
      return res.status(400).json({ success: false, message: 'Impossible : vous êtes de la même famille proche dans l\'arbre (parent, enfant, grand-parent, frère ou sœur).' });
    }
    link.status = 'active';
    link.confirmedAt = new Date();
    await link.save();
    res.json({ success: true, message: 'Lien confirmé. Vous êtes maintenant liés.' });
  } catch (error) {
    console.error('Erreur confirmation lien couple:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * POST /api/couple/reject/:linkId
 * Le destinataire (partenaire) refuse le lien. L'initiateur pourra voir le refus (message "Désolé").
 */
router.post('/reject/:linkId', async (req, res) => {
  try {
    const user = req.user;
    const { linkId } = req.params;
    const { message } = req.body || {};
    if (!UUID_RE.test(String(linkId || ''))) return res.status(404).json({ success: false, message: 'Lien non trouvé' });
    const link = await CoupleLink.findByPk(linkId);
    if (!link || !link.isActive) {
      return res.status(404).json({ success: false, message: 'Lien non trouvé' });
    }
    if (link.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'Ce lien n\'est plus en attente' });
    }
    const isDestinataire = link.initiatedByNumeroH !== user.numeroH && (link.numeroH1 === user.numeroH || link.numeroH2 === user.numeroH);
    if (!isDestinataire && !isAdmin(user)) {
      return res.status(403).json({ success: false, message: 'Seul le destinataire peut refuser ce lien' });
    }
    link.status = 'rejected';
    await link.save();
    // L'initiateur est vraiment prévenu (cloche + téléphone)
    if (link.initiatedByNumeroH && link.initiatedByNumeroH !== user.numeroH) {
      await Notification.createNotification({
        recipientNumeroH: link.initiatedByNumeroH,
        type: 'couple_rejected',
        title: 'Demande de lien refusée',
        message: String(message || 'Désolé, je ne souhaite pas créer ce lien.').slice(0, 500),
        relatedId: link.id
      }).catch((e) => console.error('Notification refus couple:', e.message));
    }
    res.json({
      success: true,
      message: 'Lien refusé. L\'autre personne sera notifiée.',
      rejectedMessage: message || 'Désolé, je ne souhaite pas créer ce lien.'
    });
  } catch (error) {
    console.error('Erreur rejet lien couple:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * GET /api/couple/pending-sent
 * Demandes envoyées par moi (en attente ou refusées), pour voir les réponses.
 */
router.get('/pending-sent', async (req, res) => {
  try {
    const user = req.user;
    const links = await CoupleLink.findAll({
      where: { initiatedByNumeroH: user.numeroH, isActive: true },
      order: [['created_at', 'DESC']]
    });
    const withPartner = await Promise.all(
      links.map(async (link) => {
        const partnerNumeroH = link.numeroH1 === user.numeroH ? link.numeroH2 : link.numeroH1;
        const partner = await User.findOne({
          where: { numeroH: partnerNumeroH },
          attributes: ['numeroH', 'prenom', 'nomFamille', 'photo', 'genre']
        });
        return { ...link.toJSON(), partner: partner ? partner.toJSON() : null };
      })
    );
    res.json({ success: true, invitations: withPartner });
  } catch (error) {
    console.error('Erreur demandes envoyées couple:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * DELETE /api/couple/leave
 * Quitter / supprimer le lien (chacun est libre à tout moment). Body: linkId ou on trouve le lien de l'utilisateur.
 */
router.delete('/leave', async (req, res) => {
  try {
    const user = req.user;
    const { linkId } = req.body;
    let link;
    if (linkId) {
      link = await CoupleLink.findByPk(linkId);
    } else {
      link = await CoupleLink.getMyPartner(user.numeroH);
    }
    if (!link || !link.isActive) {
      return res.status(404).json({ success: false, message: 'Lien non trouvé' });
    }
    const isPartOf = link.numeroH1 === user.numeroH || link.numeroH2 === user.numeroH;
    if (!isPartOf && !isAdmin(user)) {
      return res.status(403).json({ success: false, message: 'Vous ne faites pas partie de ce lien' });
    }
    link.isActive = false;
    await link.save();
    res.json({ success: true, message: 'Lien supprimé. Vous avez quitté cette liaison.' });
  } catch (error) {
    console.error('Erreur suppression lien couple:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * GET /api/couple/my-partner
 * Femme → son mari unique | Homme → rétrocompat (retourne sa 1ère épouse)
 */
// GET /api/couple/conjoints-de?numeros=A,B,C — conjoint(e)s des membres de MA famille
// (enfants, frères et sœurs…) pour les montrer dans mon arbre : photo, prénom, nom,
// NuméroH seulement. Jamais leur famille à eux (règle du couple : seul le conjoint,
// après un an, peut ouvrir l'autre famille).
router.get('/conjoints-de', async (req, res) => {
  try {
    const moi = req.user.numeroH;
    const numeros = [...new Set(String(req.query.numeros || '').split(',').map((n) => n.trim()).filter(Boolean))].slice(0, 40);
    const resultat = {};
    for (const n of numeros) {
      if (n !== moi && !(await estDeLaFamille(moi, n))) continue;
      // Couples actifs, et séparés : la personne séparée reste dans l'arbre (sans
      // aucun accès à l'autre famille). Lien rompu : celui qui l'a rompu ne la voit
      // plus ; le reste de la famille ne la voit que s'ils ont des enfants ensemble.
      const liens = await CoupleLink.findAll({
        where: {
          [Op.or]: [{ husbandNumeroH: n }, { wifeNumeroH: n }],
          status: { [Op.in]: ['active', 'broken'] }
        },
        order: [['created_at', 'DESC']]
      });
      const vus = new Set();
      const garder = [];
      for (const l of liens) {
        const autre = l.husbandNumeroH === n ? l.wifeNumeroH : l.husbandNumeroH;
        if (!autre || vus.has(autre)) continue;
        vus.add(autre);
        const actif = l.status === 'active' && l.isActive && !l.isArchived;
        if (actif) { garder.push({ autre, statut: 'actif' }); continue; }
        const rompuPar = [l.deletedByNumeroH1, l.deletedByNumeroH2].filter(Boolean);
        if (!rompuPar.length) { garder.push({ autre, statut: 'separe' }); continue; }
        if (rompuPar.includes(moi)) continue; // je l'ai rompu : je ne le vois plus
        if (moi === n || moi === autre || await ontDesEnfantsEnsemble(n, autre)) garder.push({ autre, statut: 'separe' });
      }
      if (!garder.length) continue;
      const conjoints = await User.findAll({
        where: { numeroH: { [Op.in]: garder.map((g) => g.autre) } },
        attributes: ['numeroH', 'prenom', 'nomFamille', 'photo', 'genre']
      });
      const parNumero = new Map(conjoints.map((c) => [c.numeroH, c.toJSON()]));
      const liste = garder.filter((g) => parNumero.has(g.autre)).map((g) => ({ ...parNumero.get(g.autre), statut: g.statut }));
      // Les conjoints actuels d'abord
      liste.sort((x, y) => (x.statut === 'actif' ? 0 : 1) - (y.statut === 'actif' ? 0 : 1));
      if (liste.length) resultat[n] = liste;
    }
    res.json({ success: true, conjoints: resultat });
  } catch (error) {
    console.error('Erreur conjoints-de:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

router.get('/my-partner', async (req, res) => {
  try {
    const user = req.user;
    const fullUser = await User.findOne({ where: { numeroH: user.numeroH } });
    const genre = (fullUser?.genre || user.genre || '').toUpperCase();

    if (genre === 'HOMME') {
      // Retourner la 1ère épouse pour rétrocompatibilité
      const wives = await CoupleLink.getMyWives(user.numeroH);
      if (!wives.length) return res.json({ success: true, partner: null, link: null });
      const link = wives[0];
      const partner = await User.findOne({
        where: { numeroH: link.wifeNumeroH || link.numeroH2 },
        attributes: ['numeroH', 'prenom', 'nomFamille', 'photo', 'genre']
      });
      return res.json({ success: true, partner: partner?.toJSON() || null, link: { id: link.id, numeroMariageMairie: link.numeroMariageMairie } });
    }

    // FEMME → son mari
    const link = await CoupleLink.getMyHusband(user.numeroH);
    if (!link) return res.json({ success: true, partner: null, link: null });

    const partnerNumeroH = link.husbandNumeroH || (link.numeroH1 === user.numeroH ? link.numeroH2 : link.numeroH1);
    const partner = await User.findOne({
      where: { numeroH: partnerNumeroH },
      attributes: ['numeroH', 'prenom', 'nomFamille', 'photo', 'genre']
    });
    res.json({ success: true, partner: partner?.toJSON() || null, link: { id: link.id, numeroMariageMairie: link.numeroMariageMairie } });
  } catch (error) {
    console.error('Erreur récupération partenaire:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * GET /api/couple/my-wives
 * Homme → liste de toutes ses épouses actives avec leur lien
 */
router.get('/my-wives', async (req, res) => {
  try {
    const user = req.user;
    const wives = await CoupleLink.getMyWives(user.numeroH);
    const result = await Promise.all(wives.map(async (link) => {
      const wife = await User.findOne({
        where: { numeroH: link.wifeNumeroH || link.numeroH2 },
        attributes: ['numeroH', 'prenom', 'nomFamille', 'photo', 'genre']
      });
      return {
        link: { id: link.id, status: link.status, numeroMariageMairie: link.numeroMariageMairie, confirmedAt: link.confirmedAt },
        wife: wife?.toJSON() || null
      };
    }));
    res.json({ success: true, wives: result, count: result.length, remaining: 4 - result.length });
  } catch (error) {
    console.error('Erreur récupération épouses:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * GET /api/couple/archived
 * Liens archivés (passé d'une femme ou d'un homme)
 */
router.get('/archived', async (req, res) => {
  try {
    const user = req.user;
    const links = await CoupleLink.getArchivedLinks(user.numeroH);
    const result = await Promise.all(links.map(async (link) => {
      const partnerNumeroH = link.husbandNumeroH === user.numeroH ? link.wifeNumeroH : link.husbandNumeroH;
      const partner = partnerNumeroH ? await User.findOne({
        where: { numeroH: partnerNumeroH },
        attributes: ['numeroH', 'prenom', 'nomFamille', 'photo']
      }) : null;
      return { link: link.toJSON(), partner: partner?.toJSON() || null };
    }));
    res.json({ success: true, archived: result });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * POST /api/couple/break/:linkId
 * RUPTURE TEMPORAIRE — lien passe en "broken" (récupérable).
 * L'autre personne voit que le lien est rompu.
 * Les deux peuvent se remettre ensemble via /reconcile.
 */
router.post('/break/:linkId', async (req, res) => {
  try {
    const user = req.user;
    const link = await CoupleLink.findByPk(req.params.linkId);
    if (!link) return res.status(404).json({ success: false, message: 'Lien non trouvé' });
    const belongs = link.wifeNumeroH === user.numeroH || link.husbandNumeroH === user.numeroH
                 || link.numeroH1 === user.numeroH || link.numeroH2 === user.numeroH;
    if (!belongs && !isAdmin(user)) return res.status(403).json({ success: false, message: 'Non autorisé' });

    link.status = 'broken';
    link.isActive = false;
    link.brokenAt = new Date();
    link.brokenByNumeroH = user.numeroH;
    await link.save();
    res.json({ success: true, message: 'Lien rompu. Vous pouvez vous remettre ensemble à tout moment.' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * POST /api/couple/reconcile/:linkId
 * SE REMETTRE ENSEMBLE — remet un lien "broken" en "active".
 * Les deux retrouvent leur espace commun intact.
 */
router.post('/reconcile/:linkId', async (req, res) => {
  try {
    const user = req.user;
    const link = await CoupleLink.findByPk(req.params.linkId);
    if (!link || link.status !== 'broken') {
      return res.status(404).json({ success: false, message: 'Lien rompu non trouvé' });
    }
    const belongs = link.wifeNumeroH === user.numeroH || link.husbandNumeroH === user.numeroH
                 || link.numeroH1 === user.numeroH || link.numeroH2 === user.numeroH;
    if (!belongs && !isAdmin(user)) return res.status(403).json({ success: false, message: 'Non autorisé' });

    link.status = 'active';
    link.isActive = true;
    link.brokenAt = null;
    link.brokenByNumeroH = null;
    await link.save();
    res.json({ success: true, message: 'Vous êtes remis ensemble. Votre espace commun est restauré.' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * GET /api/couple/broken
 * Liens rompus (status = broken) pour l'utilisateur courant
 */
router.get('/broken', async (req, res) => {
  try {
    const user = req.user;
    const links = await CoupleLink.getBrokenLinks(user.numeroH);
    const result = await Promise.all(links.map(async (link) => {
      const partnerNumeroH = link.husbandNumeroH === user.numeroH ? link.wifeNumeroH
        : link.wifeNumeroH === user.numeroH ? link.husbandNumeroH
        : link.numeroH1 === user.numeroH ? link.numeroH2 : link.numeroH1;
      const partner = partnerNumeroH ? await User.findOne({
        where: { numeroH: partnerNumeroH },
        attributes: ['numeroH', 'prenom', 'nomFamille', 'photo']
      }) : null;
      return { link: link.toJSON(), partner: partner?.toJSON() || null };
    }));
    res.json({ success: true, broken: result });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * POST /api/couple/separate/:linkId
 * SÉPARATION DÉFINITIVE — marque le lien comme supprimé côté demandeur uniquement.
 * L'autre personne garde ses souvenirs dans son historique.
 * Si les deux ont supprimé → suppression physique totale.
 */
router.post('/separate/:linkId', async (req, res) => {
  try {
    const user = req.user;
    const link = await CoupleLink.findByPk(req.params.linkId);
    if (!link) return res.status(404).json({ success: false, message: 'Lien non trouvé' });
    const belongs = link.wifeNumeroH === user.numeroH || link.husbandNumeroH === user.numeroH
                 || link.numeroH1 === user.numeroH || link.numeroH2 === user.numeroH;
    if (!belongs && !isAdmin(user)) return res.status(403).json({ success: false, message: 'Non autorisé' });

    // Marquer le lien comme rompu définitivement d'abord
    if (link.status !== 'broken') {
      link.status = 'broken';
      link.isActive = false;
      link.brokenAt = new Date();
      link.brokenByNumeroH = user.numeroH;
    }

    // Enregistrer qui a supprimé son côté
    if (!link.deletedByNumeroH1) {
      link.deletedByNumeroH1 = user.numeroH;
    } else if (link.deletedByNumeroH1 !== user.numeroH) {
      link.deletedByNumeroH2 = user.numeroH;
    }

    // Si les deux ont supprimé → suppression physique totale
    if (link.deletedByNumeroH1 && link.deletedByNumeroH2) {
      await link.destroy();
      return res.json({ success: true, message: 'Séparation définitive complète. Tout a été supprimé.' });
    }

    // Sinon : archiver côté demandeur uniquement
    link.isArchived = true;
    link.archivedAt = new Date();
    link.archivedByNumeroH = user.numeroH;
    await link.save();
    res.json({ success: true, message: 'Séparation définitive de votre côté. Vos souvenirs communs sont supprimés.' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * GET /api/couple/archived
 * Liens archivés (historique) — seulement ceux non supprimés côté demandeur
 */

/**
 * GET /api/couple/ratings/received
 * Notes que mon partenaire m'a données (pour la femme : tableau uniquement).
 */
router.get('/ratings/received', async (req, res) => {
  try {
    const user = req.user;
    const list = await PartnerRating.getReceivedBy(user.numeroH);
    res.json({ success: true, ratings: list.map((r) => r.toJSON()) });
  } catch (error) {
    console.error('Erreur récupération notes reçues:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * GET /api/couple/ratings/given
 * Notes que j'ai données à mon partenaire (pour le mari : tableau + formulaire).
 * Nécessite un lien actif.
 */
router.get('/ratings/given', async (req, res) => {
  try {
    const user = req.user;
    const link = await CoupleLink.getMyPartner(user.numeroH);
    if (!link) {
      return res.json({ success: true, ratings: [] });
    }
    const partnerNumeroH = link.numeroH1 === user.numeroH ? link.numeroH2 : link.numeroH1;
    const list = await PartnerRating.getForPair(user.numeroH, partnerNumeroH);
    res.json({ success: true, ratings: list.map((r) => r.toJSON()) });
  } catch (error) {
    console.error('Erreur récupération notes données:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * POST /api/couple/ratings
 * Ajouter une note pour mon partenaire (ex: mari → femme). Body: { annee, note }.
 */
router.post('/ratings', async (req, res) => {
  try {
    const user = req.user;
    const { annee, note } = req.body;
    if (annee == null || note == null) {
      return res.status(400).json({ success: false, message: 'annee et note sont requis' });
    }
    const link = await CoupleLink.getMyPartner(user.numeroH);
    if (!link) {
      return res.status(403).json({ success: false, message: 'Aucun partenaire lié' });
    }
    const partnerNumeroH = link.numeroH1 === user.numeroH ? link.numeroH2 : link.numeroH1;
    const numNote = Math.min(5, Math.max(1, parseInt(note, 10)));
    const numAnnee = parseInt(annee, 10) || new Date().getFullYear();
    const rating = await PartnerRating.create({
      fromNumeroH: user.numeroH,
      toNumeroH: partnerNumeroH,
      annee: numAnnee,
      note: numNote
    });
    res.json({ success: true, rating: rating.toJSON() });
  } catch (error) {
    console.error('Erreur ajout note partenaire:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * GET /api/couple/activities
 * Activités partagées du couple (ce que chacun a fait pour l'autre).
 * Admin : sans partenaire lié, retourne toutes les activités couple (limit 500).
 */
router.get('/activities', async (req, res) => {
  try {
    const user = req.user;
    const link = await CoupleLink.getMyPartner(user.numeroH);

    if (link) {
      const activities = await CoupleActivity.getActivitiesForCouple(link.numeroH1, link.numeroH2);
      const fromIds = [...new Set(activities.map(a => a.fromNumeroH))];
      const users = await User.findAll({
        where: { numeroH: fromIds },
        attributes: ['numeroH', 'prenom', 'nomFamille']
      });
      const userMap = Object.fromEntries(users.map(u => [u.numeroH, u]));
      const list = activities.map(a => ({
        ...a.toJSON(),
        fromName: userMap[a.fromNumeroH] ? `${userMap[a.fromNumeroH].prenom} ${userMap[a.fromNumeroH].nomFamille}` : a.fromNumeroH
      }));
      return res.json({ success: true, activities: list });
    }

    if (isAdmin(user)) {
      const all = await CoupleActivity.findAll({
        where: { isActive: true },
        order: [['created_at', 'DESC']],
        limit: 500
      });
      const fromIds = [...new Set(all.map(a => a.fromNumeroH))];
      const users = await User.findAll({ where: { numeroH: fromIds }, attributes: ['numeroH', 'prenom', 'nomFamille'] });
      const userMap = Object.fromEntries(users.map(u => [u.numeroH, u]));
      const list = all.map(a => ({
        ...a.toJSON(),
        fromName: userMap[a.fromNumeroH] ? `${userMap[a.fromNumeroH].prenom} ${userMap[a.fromNumeroH].nomFamille}` : a.fromNumeroH
      }));
      return res.json({ success: true, activities: list, adminView: true });
    }

    res.json({ success: true, activities: [] });
  } catch (error) {
    console.error('Erreur récupération activités couple:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur'
    });
  }
});

// ── Galerie commune du couple : offre 5 photos + 2 vidéos gratuites ──
async function compteGalerieCouple(numeroH1, numeroH2) {
  const rows = await CoupleActivity.findAll({
    where: {
      [Op.or]: [{ numeroH1, numeroH2 }, { numeroH1: numeroH2, numeroH2: numeroH1 }],
      isActive: true, type: { [Op.like]: 'souvenir_%' }, mediaUrl: { [Op.ne]: null }
    },
    attributes: ['type', 'content', 'mediaUrl']
  });
  let photos = 0, videos = 0;
  for (const r of rows) {
    const g = genreMedia({ content: r.content, mediaUrl: r.mediaUrl });
    if (g === 'video') videos++; else if (g === 'photo') photos++;
  }
  return { photos, videos };
}

async function verifierOffreCouple(res, { link, genre, numeroH, duree }) {
  if (genre !== 'photo' && genre !== 'video') return null;
  try {
    const c = await compteGalerieCouple(link.numeroH1, link.numeroH2);
    await placeDansGalerie({
      offre: OFFRES_GALERIES.noyau, ...c, estVideo: genre === 'video', numeroH,
      cout: genre === 'video' ? coutVideo(duree) : 1
    });
    return null;
  } catch (e) {
    if (e.code === 'QUOTA_EXCEEDED') return refusOffre(res, e, OFFRES_GALERIES.noyau);
    throw e;
  }
}

/** GET /api/couple/gallery-offer → ce qui reste de l'offre gratuite de la galerie du couple */
router.get('/gallery-offer', async (req, res) => {
  try {
    const link = await CoupleLink.getMyPartner(req.user.numeroH);
    const c = link ? await compteGalerieCouple(link.numeroH1, link.numeroH2) : { photos: 0, videos: 0 };
    res.json({ success: true, offre: resumeOffre(OFFRES_GALERIES.noyau, c.photos, c.videos) });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/** DELETE /api/couple/activity/:id → retirer un de ses souvenirs (libère sa place gratuite) */
router.delete('/activity/:id', async (req, res) => {
  try {
    const act = await CoupleActivity.findByPk(req.params.id);
    if (!act || !act.isActive) return res.status(404).json({ success: false, message: 'Souvenir introuvable' });
    if (act.fromNumeroH !== req.user.numeroH) {
      return res.status(403).json({ success: false, message: 'Seule la personne qui l\'a ajouté peut le supprimer' });
    }
    act.isActive = false;
    await act.save();
    res.json({ success: true });
  } catch (error) {
    console.error('Erreur suppression souvenir couple:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * POST /api/couple/activity
 * Ajouter une activité (ce que je fais pour mon partenaire).
 */
router.post('/activity', async (req, res) => {
  try {
    await ensureCoupleActivityTable();
    const user = req.user;
    const { type, content, mediaUrl } = req.body;

    const link = await CoupleLink.getMyPartner(user.numeroH);
    if (!link) {
      return res.status(403).json({
        success: false,
        message: 'Vous n\'êtes pas lié(e) à un partenaire. Liez-vous d\'abord avec le NumeroH et le numéro de mariage à la mairie.'
      });
    }

    const toNumeroH = link.numeroH1 === user.numeroH ? link.numeroH2 : link.numeroH1;

    if (mediaUrl && String(type || '').startsWith('souvenir_')) {
      const refus = await verifierOffreCouple(res, { link, numeroH: user.numeroH, duree: req.body.videoDuration, genre: genreMedia({ content, mediaUrl }) });
      if (refus) return refus;
    }

    const activity = await CoupleActivity.create({
      numeroH1: link.numeroH1,
      numeroH2: link.numeroH2,
      fromNumeroH: user.numeroH,
      toNumeroH,
      type: type || 'message',
      content: content || null,
      mediaUrl: mediaUrl || null
    });

    res.json({
      success: true,
      message: 'Activité enregistrée. Votre partenaire la verra sur sa page.',
      activity: {
        ...activity.toJSON(),
        fromName: `${user.prenom} ${user.nomFamille}`
      }
    });
  } catch (error) {
    console.error('Erreur ajout activité couple:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur'
    });
  }
});

/**
 * POST /api/couple/activity/upload
 * Enregistre une activité couple avec fichier média (image/vidéo/audio) via multer.
 */
router.post('/activity/upload', uploadCouple.fields([
  { name: 'image', maxCount: 1 },
  { name: 'video', maxCount: 1 },
  { name: 'audio', maxCount: 1 }
]), async (req, res) => {
  try {
    await ensureCoupleActivityTable();
    const user = req.user;
    const { type, content } = req.body;

    const link = await CoupleLink.getMyPartner(user.numeroH);
    if (!link) {
      return res.status(403).json({
        success: false,
        message: 'Vous n\'êtes pas lié(e) à un partenaire.'
      });
    }

    const toNumeroH = link.numeroH1 === user.numeroH ? link.numeroH2 : link.numeroH1;

    let mediaUrl = null;
    const files = req.files || {};
    const uploadedFile = (files.image && files.image[0]) || (files.video && files.video[0]) || (files.audio && files.audio[0]);
    if (uploadedFile && String(type || '').startsWith('souvenir_')) {
      const genre = files.image?.[0] ? 'photo' : files.video?.[0] ? 'video' : 'audio';
      const refus = await verifierOffreCouple(res, { link, genre, numeroH: user.numeroH, duree: req.body.videoDuration });
      if (refus) return refus;
    }
    if (uploadedFile) {
      const isImage = uploadedFile.mimetype.startsWith('image/');
      mediaUrl = isImage
        ? await uploadToImageKit(uploadedFile.buffer, uploadedFile.originalname, 'couple')
        : await uploadToR2(uploadedFile.buffer, uploadedFile.originalname, uploadedFile.mimetype, 'couple');
      uploadToIDrive(uploadedFile.buffer, uploadedFile.originalname, uploadedFile.mimetype, 'couple').catch(() => {});
    }

    const activity = await CoupleActivity.create({
      numeroH1: link.numeroH1,
      numeroH2: link.numeroH2,
      fromNumeroH: user.numeroH,
      toNumeroH,
      type: type || 'media',
      content: content || null,
      mediaUrl
    });

    res.json({
      success: true,
      message: 'Activité enregistrée.',
      activity: {
        ...activity.toJSON(),
        fromName: `${user.prenom} ${user.nomFamille}`
      }
    });
  } catch (error) {
    console.error('Erreur upload activité couple:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// ─── MESSAGERIE PRIVÉE DU COUPLE (par lien précis — pas de mélange entre épouses) ───

/**
 * GET /api/couple/messages?linkId=
 */
router.get('/messages', async (req, res) => {
  try {
    await ensureCoupleMessagesTable();
    const { linkId } = req.query;
    if (!linkId) return res.status(400).json({ success: false, message: 'linkId requis.' });
    if (!UUID_RE.test(String(linkId || ''))) return res.status(404).json({ success: false, message: 'Lien non trouvé' });
    const link = await CoupleLink.findByPk(linkId);
    if (!estDansLeLien(link, req.user.numeroH) && !isAdmin(req.user)) {
      return res.status(403).json({ success: false, message: 'Accès refusé.' });
    }
    const messages = await CoupleMessage.getMessages(linkId);
    const numeroHs = [...new Set(messages.map(m => m.numeroH))];
    const users = await User.findAll({ where: { numeroH: numeroHs }, attributes: ['numeroH', 'prenom', 'nomFamille'] });
    const userMap = Object.fromEntries(users.map(u => [u.numeroH, u]));
    const list = messages.slice().reverse().map(m => ({
      ...m.toJSON(),
      authorName: userMap[m.numeroH] ? `${userMap[m.numeroH].prenom} ${userMap[m.numeroH].nomFamille}` : m.numeroH
    }));
    res.json({ success: true, messages: list });
  } catch (error) {
    console.error('Erreur récupération messages couple:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * POST /api/couple/messages — message texte
 */
router.post('/messages', async (req, res) => {
  try {
    await ensureCoupleMessagesTable();
    const user = req.user;
    const { linkId, content, category = 'information' } = req.body;
    if (!linkId || !content?.trim()) {
      return res.status(400).json({ success: false, message: 'linkId et content requis.' });
    }
    if (!UUID_RE.test(String(linkId || ''))) return res.status(404).json({ success: false, message: 'Lien non trouvé' });
    const link = await CoupleLink.findByPk(linkId);
    if (!estDansLeLien(link, user.numeroH)) {
      return res.status(403).json({ success: false, message: 'Accès refusé.' });
    }
    if (!lienCoupleActif(link)) {
      return res.status(403).json({ success: false, message: 'Ce lien n\'est pas (ou plus) actif.' });
    }
    const msg = await CoupleMessage.create({
      linkId,
      numeroH: user.numeroH,
      messageType: 'text',
      category,
      content: content.trim()
    });
    const msgData = { ...msg.toJSON(), authorName: `${user.prenom} ${user.nomFamille}` };
    const io = getIO();
    if (io) io.to(`couple-${linkId}`).emit('couple-message', msgData);
    notifierNouveauMessage({ destinataires: [link.husbandNumeroH, link.wifeNumeroH, link.numeroH1, link.numeroH2], expediteur: user, convKey: `couple:${linkId}`, message: msg });
    res.status(201).json({ success: true, message: msgData });
  } catch (error) {
    console.error('Erreur envoi message couple:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * POST /api/couple/messages/upload — photo/vidéo/audio (≤30s côté client)
 */
router.post('/messages/upload', uploadCouple.single('media'), async (req, res) => {
  try {
    await ensureCoupleMessagesTable();
    const user = req.user;
    const { linkId, category = 'information' } = req.body;
    if (!linkId) return res.status(400).json({ success: false, message: 'linkId requis.' });
    if (!UUID_RE.test(String(linkId || ''))) return res.status(404).json({ success: false, message: 'Lien non trouvé' });
    const link = await CoupleLink.findByPk(linkId);
    if (!estDansLeLien(link, user.numeroH)) {
      return res.status(403).json({ success: false, message: 'Accès refusé.' });
    }
    if (!lienCoupleActif(link)) {
      return res.status(403).json({ success: false, message: 'Ce lien n\'est pas (ou plus) actif.' });
    }
    if (!req.file) return res.status(400).json({ success: false, message: 'Aucun fichier reçu.' });

    const mime = req.file.mimetype;
    let messageType = 'image';
    if (mime.startsWith('video/')) messageType = 'video';
    else if (mime.startsWith('audio/')) messageType = 'audio';

    const mediaUrl = messageType === 'image'
      ? await uploadToImageKit(req.file.buffer, req.file.originalname, 'couple-messages')
      : await uploadToR2(req.file.buffer, req.file.originalname, req.file.mimetype, 'couple-messages');
    uploadToIDrive(req.file.buffer, req.file.originalname, req.file.mimetype, 'couple-messages').catch(() => {});

    const content = req.body.content || (messageType === 'audio' ? '🎤 Message vocal' : messageType === 'video' ? '🎬 Vidéo' : '📷 Photo');

    const msg = await CoupleMessage.create({
      linkId,
      numeroH: user.numeroH,
      messageType,
      category,
      content,
      mediaUrl
    });
    const msgData = { ...msg.toJSON(), authorName: `${user.prenom} ${user.nomFamille}` };
    const io = getIO();
    if (io) io.to(`couple-${linkId}`).emit('couple-message', msgData);
    notifierNouveauMessage({ destinataires: [link.husbandNumeroH, link.wifeNumeroH, link.numeroH1, link.numeroH2], expediteur: user, convKey: `couple:${linkId}`, message: msg });
    res.status(201).json({ success: true, message: msgData });
  } catch (error) {
    console.error('Erreur upload message couple:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * GET /api/couple/admin/all-links
 * Admin uniquement : toutes les liaisons couple (actives + en attente).
 */
router.get('/admin/all-links', async (req, res) => {
  try {
    const user = req.user;
    if (!isAdmin(user)) {
      return res.status(403).json({ success: false, message: 'Accès réservé aux administrateurs' });
    }
    const links = await CoupleLink.findAll({
      where: { isActive: true },
      order: [['created_at', 'DESC']]
    });
    const withUsers = await Promise.all(
      links.map(async (link) => {
        const [u1, u2] = await Promise.all([
          User.findOne({ where: { numeroH: link.numeroH1 }, attributes: ['numeroH', 'prenom', 'nomFamille', 'photo'] }),
          User.findOne({ where: { numeroH: link.numeroH2 }, attributes: ['numeroH', 'prenom', 'nomFamille', 'photo'] })
        ]);
        return {
          ...link.toJSON(),
          user1: u1 ? u1.toJSON() : null,
          user2: u2 ? u2.toJSON() : null
        };
      })
    );
    res.json({ success: true, links: withUsers });
  } catch (error) {
    console.error('Erreur admin all-links couple:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

export default router;
