import { lireJson } from '../utils/lireJson.js';
import express from 'express';
import multer from 'multer';
import { memoireVerifiee } from '../utils/fichierSur.js';
import { Op } from 'sequelize';
import ResidenceGroup from '../models/ResidenceGroup.js';
import ResidenceMessage from '../models/ResidenceMessage.js';
import User from '../models/User.js';
import { authenticate, requireAdmin, isProvisionalNumeroH } from '../middleware/auth.js';
import { sequelize } from '../config/database.js';
import { uploadToImageKit } from '../services/imagekitStorage.js';
import { uploadToR2 } from '../services/r2Storage.js';
import { uploadToIDrive } from '../services/idriveStorage.js';
import { notifierNouveauMessage } from '../services/notificationMessages.js';
import { estResponsableQuartier, chefsParQuartier, estAdminPlateforme, normaliserLieu } from '../utils/responsablesQuartier.js';
import { lirePersonne } from '../utils/lirePersonne.js';
import { photoVisible } from '../utils/relationsFamille.js';

// Événements du quartier : les messages de ces catégories peuvent recevoir des
// participants (« Je participe »), enregistrés en base pour chaque personne.
export const CATEGORIES_EVENEMENT = ['fete', 'reunion', 'rencontre', 'mariage', 'bapteme'];
let tableParticipationsPrete = null;
function preparerTableParticipations() {
  if (!tableParticipationsPrete) {
    tableParticipationsPrete = sequelize.query(`
      CREATE TABLE IF NOT EXISTS residence_participations (
        message_id UUID NOT NULL,
        numero_h VARCHAR(80) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (message_id, numero_h)
      )`).catch((e) => { tableParticipationsPrete = null; throw e; });
  }
  return tableParticipationsPrete;
}

/** { [messageId]: { participants, jeParticipe } } pour une liste de messages. */
async function participationsDe(messageIds, numeroH) {
  if (!messageIds.length) return {};
  await preparerTableParticipations();
  const lignes = await sequelize.query(
    `SELECT message_id, COUNT(*)::int AS participants, BOOL_OR(numero_h = :numeroH) AS je_participe
     FROM residence_participations WHERE message_id IN (:ids) GROUP BY message_id`,
    { replacements: { ids: messageIds, numeroH }, type: 'SELECT' }
  );
  return Object.fromEntries(lignes.map((l) => [l.message_id, { participants: l.participants, jeParticipe: !!l.je_participe }]));
}

const router = express.Router();

// S'assure que la colonne logo_url existe (au cas où le déploiement n'a pas pu
// altérer la table automatiquement — voir clinic-management.js pour le même principe)
let logoColumnEnsured = false;
async function ensureLogoColumn() {
  if (logoColumnEnsured) return;
  try {
    await sequelize.query('ALTER TABLE residence_groups ADD COLUMN IF NOT EXISTS logo_url VARCHAR(255)');
    logoColumnEnsured = true;
  } catch (e) {
    console.warn('ensureLogoColumn:', e.message);
  }
}

function isPlatformAdmin(user) {
  return !!(user && (user.role === 'admin' || user.role === 'super-admin' || user.isMasterAdmin || user.canViewAll));
}

// Normalise un nom de lieu : minuscule + sans accents → "TÉLIKO" = "teliko" = "Teliko"
function normalizeLoc(str) {
  if (!str) return '';
  return str.trim().toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
}

// Formate joliment pour l'affichage : "teliko" → "Teliko"
function formatDisplayName(str) {
  if (!str) return '';
  return str.trim()
    .split(/\s+/)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

// Upload en mémoire pour les médias — jamais sur le disque du serveur
// (effacé à chaque redémarrage/redéploiement), envoyé ensuite vers le cloud.
const upload = multer({
  storage: memoireVerifiee(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB max
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/') || file.mimetype.startsWith('audio/')) {
      cb(null, true);
    } else {
      cb(new Error('Seuls les fichiers image, vidéo et audio sont autorisés'), false);
    }
  }
});

// Upload en mémoire dédié au logo de groupe (image uniquement, plus léger)
const uploadLogo = multer({
  storage: memoireVerifiee(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB max
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Seules les images sont autorisées pour le logo'), false);
    }
  }
});

// Toutes les routes nécessitent l'authentification
router.use(authenticate);

// @route   GET /api/residences/groups
// @desc    Récupérer les organisations de lieux de résidence
// @access  Authentifié
router.get('/groups', async (req, res) => {
  try {
    await ensureLogoColumn();
    const { location } = req.query;

    // Normaliser : minuscule + sans accents → "TÉLIKO" = "teliko" = "Téliko" → même groupe
    const normalizedLocation = location ? normalizeLoc(location) : null;

    // « Non spécifié » (compte sans quartier) n'est pas un lieu : jamais de groupe commun
    if (normalizedLocation === 'non specifie') return res.json({ success: true, groups: [] });

    const where = { isActive: true };
    if (normalizedLocation) {
      where.location = normalizedLocation;
    }

    let groups = await ResidenceGroup.findAll({
      where,
      order: [['created_at', 'DESC']]
    });

    // Compte pas encore mis à jour : il peut voir, mais n'est ajouté à aucun groupe
    const lectureSeule = isProvisionalNumeroH(req.user.numeroH);

    // Créer automatiquement un groupe si le quartier n'existe pas encore
    if (lectureSeule) {
      // rien : consultation seulement
    } else if (normalizedLocation && groups.length === 0) {
      const displayName = formatDisplayName(location);
      const newGroup = await ResidenceGroup.create({
        location: normalizedLocation,
        title: displayName,
        description: `Groupe des habitants de ${displayName}`,
        admin: req.user.numeroH,
        members: [req.user.numeroH],
        createdBy: req.user.numeroH
      });
      groups = [newGroup];
    } else if (normalizedLocation && groups.length > 0) {
      // Auto-rejoindre le premier groupe du quartier si pas encore membre
      const group = groups[0];
      // Copie : modifier le tableau en place n'est jamais enregistré
      const members = [...(group.members || [])];
      if (!members.includes(req.user.numeroH)) {
        members.push(req.user.numeroH);
        await group.update({ members });
        groups[0] = await ResidenceGroup.findByPk(group.id);
      }
    }

    // Remplace chaque numeroH de "members" par les infos de base du membre
    // (prénom, nom, photo, vitrine du badge de profil) — nécessaire pour
    // afficher la liste des membres, leurs papiers de résidence et leur
    // badge de profil côté admin du quartier.
    const allNumeroHs = [...new Set(groups.flatMap(g => g.members || []))];
    let usersByNumeroH = {};
    if (allNumeroHs.length > 0) {
      const users = await User.findAll({
        where: { numeroH: { [Op.in]: allNumeroHs } },
        attributes: ['numeroH', 'prenom', 'nomFamille', 'photo', 'activite1', 'vitrinePhoto1', 'vitrinePhoto2', 'vitrineVideo']
      });
      usersByNumeroH = Object.fromEntries(
        users.map(u => [u.numeroH, {
          numeroH: u.numeroH, prenom: u.prenom, nomFamille: u.nomFamille, photo: u.photo,
          activite1: u.activite1, vitrinePhoto1: u.vitrinePhoto1, vitrinePhoto2: u.vitrinePhoto2, vitrineVideo: u.vitrineVideo
        }])
      );
    }
    // La liste des membres n'est montrée qu'aux 3 responsables du quartier
    // (et aux administrateurs de Moftal) ; les autres voient seulement le nombre.
    const admin = estAdminPlateforme(req.user);
    const chefs = admin ? null : await chefsParQuartier();
    const hydratedGroups = groups.map((g) => {
      const plain = g.toJSON ? g.toJSON() : g;
      const estResponsable = admin || (chefs.get(normaliserLieu(plain.location)) || []).includes(req.user.numeroH);
      const membres = plain.members || [];
      return {
        ...plain,
        // L'ancien « admin » (premier venu du groupe) n'a plus de droits : on ne l'expose plus
        admin: undefined,
        estResponsable,
        membersCount: membres.length,
        estMembre: membres.includes(req.user.numeroH),
        members: estResponsable
          ? membres.map(nh => usersByNumeroH[nh] || { numeroH: nh, prenom: '', nomFamille: '' })
          : []
      };
    });

    res.json({
      success: true,
      groups: hydratedGroups
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des organisations:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des organisations'
    });
  }
});

// @route   POST /api/residences/groups
// @desc    Créer un nouveau organisation de lieu de résidence
// @access  Admin
router.post('/groups', requireAdmin, async (req, res) => {
  try {
    await ensureLogoColumn();
    const { location, title, description, settings } = req.body;
    if (!String(location || '').trim()) return res.status(400).json({ success: false, message: 'Le lieu est obligatoire.' });
    if (!String(title || '').trim()) return res.status(400).json({ success: false, message: 'Le nom du groupe est obligatoire.' });
    const normalizedLocation = location ? normalizeLoc(location) : location;

    const group = await ResidenceGroup.create({
      location: normalizedLocation,
      title,
      description,
      admin: req.user.numeroH,
      settings: lireJson(settings, {}),
      createdBy: req.user.numeroH
    });
    
    res.json({
      success: true,
      message: 'Organisation créé avec succès',
      group
    });
  } catch (error) {
    console.error('Erreur lors de la création du organisation:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la création du organisation'
    });
  }
});

// @route   POST /api/residences/groups/:id/join
// @desc    Rejoindre un organisation de lieu de résidence
// @access  Authentifié
router.post('/groups/:id/join', async (req, res) => {
  try {
    await ensureLogoColumn();
    const { id } = req.params;

    const group = await ResidenceGroup.findByPk(id);
    if (!group) {
      return res.status(404).json({
        success: false,
        message: 'Organisation non trouvé'
      });
    }
    
    if (!group.isActive) {
      return res.status(400).json({
        success: false,
        message: 'Ce organisation n\'est plus actif'
      });
    }
    
    // Copie : modifier le tableau en place n'est jamais enregistré
    const members = [...(group.members || [])];
    if (members.includes(req.user.numeroH)) {
      return res.status(400).json({
        success: false,
        message: 'Vous êtes déjà membre de ce organisation'
      });
    }
    
    members.push(req.user.numeroH);
    await group.update({ members });
    
    // Jamais la liste des membres ici : seuls les responsables la voient
    res.json({
      success: true,
      message: 'Vous avez rejoint le organisation avec succès',
      group: { id: group.id, location: group.location, title: group.title, membersCount: members.length }
    });
  } catch (error) {
    console.error('Erreur lors de l\'adhésion au organisation:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de l\'adhésion au organisation'
    });
  }
});

// @route   POST /api/residences/groups/:id/messages
// @desc    Envoyer un message dans un organisation de lieu de résidence
// @access  Authentifié
router.post('/groups/:id/messages', upload.single('media'), async (req, res) => {
  try {
    await ensureLogoColumn();
    const { id } = req.params;
    const { content, messageType, category = 'information' } = req.body;

    const group = await ResidenceGroup.findByPk(id);
    if (!group) {
      return res.status(404).json({
        success: false,
        message: 'Organisation non trouvé'
      });
    }
    
    // Copie : modifier le tableau en place n'est jamais enregistré
    const members = [...(group.members || [])];
    // Ajouter automatiquement l'utilisateur s'il n'est pas membre
    if (!members.includes(req.user.numeroH)) {
      members.push(req.user.numeroH);
      await group.update({ members });
    }
    
    const messageData = {
      groupId: id,
      numeroH: req.user.numeroH,
      messageType: messageType || 'text',
      category,
      content
    };
    
    if (req.file) {
      messageData.mediaUrl = req.file.mimetype.startsWith('image/')
        ? await uploadToImageKit(req.file.buffer, req.file.originalname, 'residences')
        : await uploadToR2(req.file.buffer, req.file.originalname, req.file.mimetype, 'residences');
      uploadToIDrive(req.file.buffer, req.file.originalname, req.file.mimetype, 'residences').catch(() => {});
    }
    
    const message = await ResidenceMessage.create(messageData);
    notifierNouveauMessage({ destinataires: group.members || [], expediteur: req.user, convKey: `residence:${group.id}`, message, groupe: group.title || group.name || 'Quartier' });
    
    const user = await User.findOne({ where: { numero_h: req.user.numeroH } });
    
    res.json({
      success: true,
      message: {
        ...message.toJSON(),
        authorName: user ? `${user.prenom} ${user.nomFamille}` : 'Utilisateur inconnu'
      }
    });
  } catch (error) {
    console.error('Erreur lors de l\'envoi du message:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de l\'envoi du message'
    });
  }
});

// @route   GET /api/residences/groups/:id/messages
// @desc    Récupérer les messages d'un organisation de lieu de résidence
// @access  Authentifié
router.get('/groups/:id/messages', async (req, res) => {
  try {
    await ensureLogoColumn();
    const { id } = req.params;
    const { limit = 50, offset = 0 } = req.query;

    const group = await ResidenceGroup.findByPk(id);
    if (!group) {
      return res.status(404).json({
        success: false,
        message: 'Organisation non trouvé'
      });
    }
    
    // Copie : modifier le tableau en place n'est jamais enregistré
    const members = [...(group.members || [])];

    const isAdminUser =
      req.user &&
      (
        req.user.role === 'admin' ||
        req.user.role === 'super-admin' ||
        req.user.isMasterAdmin ||
        req.user.canViewAll
      );

    // Les utilisateurs classiques doivent être membres du groupe.
    // Les administrateurs (admin, super-admin, master admin) peuvent voir tous les messages
    // sans condition d'appartenance, afin de mieux superviser la plateforme.
    if (!isAdminUser && !members.includes(req.user.numeroH)) {
      return res.status(403).json({
        success: false,
        message: 'Vous n\'êtes pas membre de ce organisation'
      });
    }

    const messages = await ResidenceMessage.getGroupMessages(id, parseInt(limit), parseInt(offset));
    const evenements = messages.filter((m) => CATEGORIES_EVENEMENT.includes(m.category)).map((m) => m.id);
    const participations = await participationsDe(evenements, req.user.numeroH);

    // Ajouter les noms des auteurs (et, pour un événement, ses participants)
    // Photo de chaque auteur, une seule fois (jamais répétée à chaque message)
    const photos = {};
    const messagesWithAuthors = await Promise.all(
      messages.map(async (msg) => {
        const user = await lirePersonne(msg.numeroH, ['numeroH', 'prenom', 'nomFamille', 'photo', 'treeVisibility']);
        photos[msg.numeroH] = photoVisible(user);
        const evenement = CATEGORIES_EVENEMENT.includes(msg.category);
        return {
          ...msg.toJSON(),
          authorName: user ? `${user.prenom} ${user.nomFamille}` : 'Utilisateur inconnu',
          ...(evenement ? {
            evenement: true,
            participants: participations[msg.id]?.participants || 0,
            jeParticipe: participations[msg.id]?.jeParticipe || false,
          } : {})
        };
      })
    );

    res.json({
      success: true,
      photos,
      messages: messagesWithAuthors
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des messages:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des messages'
    });
  }
});

// @route   POST /api/residences/messages/:id/participation
// @desc    Je participe à un événement du quartier (participer: true) ou je me
//          désiste (participer: false). Réservé aux membres du quartier.
// @access  Authentifié
router.post('/messages/:id/participation', async (req, res) => {
  try {
    const message = await ResidenceMessage.findByPk(req.params.id).catch(() => null);
    if (!message || message.isDeleted) {
      return res.status(404).json({ success: false, message: 'Événement introuvable.' });
    }
    if (!CATEGORIES_EVENEMENT.includes(message.category)) {
      return res.status(400).json({ success: false, message: "Ce message n'est pas un événement." });
    }
    const group = await ResidenceGroup.findByPk(message.groupId);
    if (!group || !(group.members || []).includes(req.user.numeroH)) {
      return res.status(403).json({ success: false, message: 'Seuls les habitants du quartier peuvent participer.' });
    }
    await preparerTableParticipations();
    if (req.body?.participer === false) {
      await sequelize.query('DELETE FROM residence_participations WHERE message_id = :id AND numero_h = :nh',
        { replacements: { id: message.id, nh: req.user.numeroH } });
    } else {
      await sequelize.query(
        `INSERT INTO residence_participations (message_id, numero_h) VALUES (:id, :nh)
         ON CONFLICT (message_id, numero_h) DO NOTHING`,
        { replacements: { id: message.id, nh: req.user.numeroH } });
    }
    const etat = (await participationsDe([message.id], req.user.numeroH))[message.id] || { participants: 0, jeParticipe: false };
    res.json({ success: true, ...etat });
  } catch (error) {
    console.error('Erreur participation événement:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// @route   GET /api/residences/stats
// @desc    Récupérer les statistiques des lieux de résidence
// @access  Admin
router.get('/stats', requireAdmin, async (req, res) => {
  try {
    const stats = await ResidenceGroup.getLocationStats();
    
    res.json({
      success: true,
      stats
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des statistiques:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des statistiques'
    });
  }
});

// @route   POST /api/residences/groups/:id/logo
// @desc    Uploader ou remplacer le logo d'un groupe de quartier
// @access  Les 3 responsables du quartier ou admin Moftal
router.post('/groups/:id/logo', uploadLogo.single('logo'), async (req, res) => {
  try {
    await ensureLogoColumn();
    const { id } = req.params;

    const group = await ResidenceGroup.findByPk(id);
    if (!group) {
      return res.status(404).json({ success: false, message: 'Groupe non trouvé' });
    }

    if (!(await estResponsableQuartier(req.user, group.location))) {
      return res.status(403).json({ success: false, message: 'Seuls les responsables du quartier peuvent changer le logo' });
    }

    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Aucune image envoyée' });
    }

    const logoUrl = await uploadToImageKit(req.file.buffer, req.file.originalname, 'residences');
    uploadToIDrive(req.file.buffer, req.file.originalname, req.file.mimetype, 'residences').catch(() => {});
    await group.update({ logoUrl });

    res.json({ success: true, message: 'Logo mis à jour', logoUrl });
  } catch (error) {
    console.error('Erreur lors de l\'upload du logo:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur lors de l\'upload du logo' });
  }
});

// @route   DELETE /api/residences/groups/:id/logo
// @desc    Retirer le logo d'un groupe (revenir à l'icône par défaut)
// @access  Admin du groupe ou admin Moftal
router.delete('/groups/:id/logo', async (req, res) => {
  try {
    await ensureLogoColumn();
    const { id } = req.params;

    const group = await ResidenceGroup.findByPk(id);
    if (!group) {
      return res.status(404).json({ success: false, message: 'Groupe non trouvé' });
    }

    if (!(await estResponsableQuartier(req.user, group.location))) {
      return res.status(403).json({ success: false, message: 'Seuls les responsables du quartier peuvent retirer le logo' });
    }

    await group.update({ logoUrl: null });

    res.json({ success: true, message: 'Logo retiré' });
  } catch (error) {
    console.error('Erreur lors de la suppression du logo:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

export default router;


