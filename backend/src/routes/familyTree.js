import express from 'express';
import multer from 'multer';
import { fileURLToPath } from 'url';
import path from 'path';
import { authenticate, isProvisionalNumeroH, MASTER_ADMIN_NUMEROS } from '../middleware/auth.js';
import User from '../models/User.js';
import DeceasedMember from '../models/DeceasedMember.js';
import FamilyTreeConfirmation from '../models/FamilyTreeConfirmation.js';
import FamilyTreeMessage from '../models/FamilyTreeMessage.js';
import ParentChildLink from '../models/ParentChildLink.js';
import { FamilyTree } from '../models/additional.js';
import { Op } from 'sequelize';
import Notification from '../models/Notification.js';
import CoupleLink from '../models/CoupleLink.js';
import { getIO } from '../socket.js';
import { normalizeNumeroH } from '../utils/numeroH.js';
import { notifierNouveauMessage } from '../services/notificationMessages.js';
import { arbresDe, membresDeMaFamille, salonsFamille } from '../utils/familleArbre.js';
import { priveDepuisFichier } from '../services/mediasPrives.js';

/** Comparaison insensible à la casse pour un NuméroH saisi à la main
 *  (père/mère) — évite qu'une différence de casse ou d'espace empêche
 *  silencieusement le rattachement au bon arbre familial. */
function matchNumeroH(value) {
  const normalized = normalizeNumeroH(value);
  // Les jokers LIKE (% et _) saisis sont échappés : comparaison exacte, sans motif
  return normalized ? { [Op.iLike]: normalized.replace(/[\\%_]/g, '\\$&') } : null;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Multer en mémoire — média privé rangé à part (pas de fichier sur disque)
// Limites : image 3 MB, vidéo 5 MB (≈30s), audio 2 MB (≈30s)
const MAX_SIZES = { image: 3, video: 5, audio: 2 }; // en MB

const uploadFamilyMedia = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024 }, // 6 MB max absolu
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/') || file.mimetype.startsWith('audio/')) {
      cb(null, true);
    } else {
      cb(new Error('Type de fichier non supporté (image, vidéo ou audio uniquement)'), false);
    }
  }
});

const router = express.Router();

// Toutes les routes nécessitent l'authentification
router.use(authenticate);

// ========== GESTION DES ARBRES GÉNÉALOGIQUES ==========

// @route   GET /api/family-tree/tree
// @desc    Récupérer l'arbre généalogique de l'utilisateur
// @access  Authentifié
router.get('/tree', async (req, res) => {
  try {
    const user = req.user;
    // Compte pas encore mis à jour : pas d'arbre créé à son nom
    if (isProvisionalNumeroH(user.numeroH)) {
      return res.status(403).json({ success: false, code: 'PROFILE_INCOMPLETE',
        message: 'Mettez votre profil à jour (1 minute) pour créer et voir votre arbre familial.' });
    }
    
    // Trouver l'arbre auquel appartient l'utilisateur
    let tree = await FamilyTree.findOne({
      where: {
        [Op.or]: [
          { rootMember: user.numeroH },
          { members: { [Op.contains]: [user.numeroH] } },
          { chefFamille1: user.numeroH },
          { chefFamille2: user.numeroH }
        ],
        isActive: true
      }
    });

    // Si l'arbre n'existe pas, le créer automatiquement
    if (!tree) {
      tree = await createOrFindFamilyTree(user);
    }

    // Récupérer tous les membres de l'arbre (vivants et décédés)
    const members = await getTreeMembers(tree);
    const deceasedMembers = await getTreeDeceasedMembers(tree, user.numeroH);

    // Le code de sang n'est révélé qu'après le paiement d'activation au propriétaire du site
    const arbreActive = !!tree.arbreActive;

    res.json({
      success: true,
      tree: {
        id: tree.id,
        rootMember: tree.rootMember,
        chefFamille1: tree.chefFamille1,
        chefFamille2: tree.chefFamille2,
        members,
        deceasedMembers,
        memberCount: members.length,
        familyCode: arbreActive ? (tree.familyCode || null) : null,
        bloodNumber: arbreActive ? (tree.bloodNumber || null) : null,
        familyName: tree.familyName || null,
        codeUnlocked: members.length >= 3,
        arbreActive,
        codePaiementRequis: members.length >= 3 && !arbreActive
      }
    });
  } catch (error) {
    console.error('Erreur lors de la récupération de l\'arbre:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération de l\'arbre'
    });
  }
});

// Fonction pour créer ou trouver un arbre généalogique
async function createOrFindFamilyTree(user) {
  // Vérifier si l'utilisateur a des parents (normalisés : casse/espaces)
  const numeroHPere = normalizeNumeroH(user.numeroHPere);
  const numeroHMere = normalizeNumeroH(user.numeroHMere);
  const perePattern = matchNumeroH(numeroHPere);
  const merePattern = matchNumeroH(numeroHMere);

  // Si l'utilisateur a des parents, chercher un arbre existant avec ces parents
  if (perePattern || merePattern) {
    const existingTree = await FamilyTree.findOne({
      where: {
        [Op.or]: [
          { numeroHPere: perePattern || null, numeroHMere: merePattern || null },
          { numeroHPere: perePattern || null, numeroHMere: null },
          { numeroHPere: null, numeroHMere: merePattern || null }
        ],
        isActive: true
      }
    });

    if (existingTree) {
      // Ajouter l'utilisateur à l'arbre existant
      // Copie : modifier le tableau en place n'est jamais enregistré
      const members = [...(existingTree.members || [])];
      if (!members.includes(user.numeroH)) {
        members.push(user.numeroH);
        await existingTree.update({ members });
      }
      return existingTree;
    }
  }

  // Créer un nouvel arbre
  const newTree = await FamilyTree.create({
    rootMember: user.numeroH,
    numeroHPere: numeroHPere || null,
    numeroHMere: numeroHMere || null,
    members: [user.numeroH],
    deceasedMembers: []
  });

  return newTree;
}

// Fonction pour récupérer les membres vivants de l'arbre
async function getTreeMembers(tree) {
  // Copie : modifier le tableau en place n'est jamais enregistré
  const members = [...(tree.members || [])];
  const users = await User.findAll({
    where: {
      numeroH: { [Op.in]: members },
      type: 'vivant',
      isActive: true
    },
    attributes: ['numeroH', 'prenom', 'nomFamille', 'genre', 'dateNaissance', 'photo']
  });
  return users;
}

// Fonction pour récupérer les membres décédés de l'arbre
// + les défunts déclarés par la personne qui regarde (ils sont rangés dans
// l'arbre de leurs parents, qui n'est pas forcément le sien)
async function getTreeDeceasedMembers(tree, declarantNumeroH = null) {
  const deceasedMembers = tree.deceasedMembers || [];
  const conditions = [{ numeroHD: { [Op.in]: deceasedMembers } }];
  if (declarantNumeroH) conditions.push({ createdBy: declarantNumeroH });
  const deceased = await DeceasedMember.findAll({
    where: { [Op.or]: conditions, isActive: true }
  });
  return deceased;
}

// ========== GESTION DES CONFIRMATIONS PAR LES PARENTS ==========

// @route   POST /api/family-tree/request-access
// @desc    Demander l'accès à l'arbre familial (créer des confirmations)
// @access  Authentifié
router.post('/request-access', async (req, res) => {
  try {
    const user = req.user;
    const numeroHPere = normalizeNumeroH(req.body.numeroHPere);
    const numeroHMere = normalizeNumeroH(req.body.numeroHMere);

    // Vérifier que l'utilisateur a fourni au moins un parent
    if (!numeroHPere && !numeroHMere) {
      return res.status(400).json({
        success: false,
        message: 'Au moins un parent (père ou mère) est requis'
      });
    }

    const confirmations = [];
    const dejaConfirmes = [];
    const childName = [user.prenom, user.nomFamille].filter(Boolean).join(' ') || user.numeroH;

    // Pour chaque parent : vivant → demande de confirmation ; défunt → accès
    // direct ; introuvable → erreur claire (jamais de lien vers un compte inexistant).
    for (const [parentType, numeroParent] of [['pere', numeroHPere], ['mere', numeroHMere]]) {
      if (!numeroParent) continue;
      const libelle = parentType === 'pere' ? 'le père' : 'la mère';

      if (numeroParent.toUpperCase() === String(user.numeroH).toUpperCase()) {
        return res.status(400).json({ success: false, message: `Vous ne pouvez pas vous choisir vous-même comme ${parentType === 'pere' ? 'père' : 'mère'}.` });
      }

      const parent = await User.findOne({ where: { numeroH: matchNumeroH(numeroParent), type: 'vivant' } });
      if (parent && parent.isActive) {
        const { confirmation, dejaConfirme } = await FamilyTreeConfirmation.demander(user.numeroH, parent.numeroH, parentType);
        if (dejaConfirme) { dejaConfirmes.push(libelle); continue; }
        confirmations.push(confirmation);
        try {
          await Notification.createNotification({
            recipientNumeroH: parent.numeroH,
            type: 'tree_request',
            title: 'Demande d\'accès à l\'arbre familial',
            message: `${childName} demande à rejoindre votre arbre généalogique (en tant qu'enfant).`,
            relatedId: confirmation.id
          });
        } catch (e) { console.error(`Notif tree_request (${parentType}):`, e.message); }
        continue;
      }

      if (!parent) {
        const defunt = await DeceasedMember.findOne({ where: { numeroHD: matchNumeroH(numeroParent) } })
          || await User.findOne({ where: { numeroH: matchNumeroH(numeroParent) }, attributes: ['numeroH'] });
        if (!defunt) {
          return res.status(404).json({ success: false, message: `Aucun compte trouvé pour ${libelle}. Vérifiez le numéro saisi.` });
        }
      }
      // Parent défunt (ou compte désactivé) : accès direct, sans confirmation
    }

    if (dejaConfirmes.length > 0 && confirmations.length === 0) {
      return res.json({ success: true, message: `Le lien avec ${dejaConfirmes.join(' et ')} est déjà confirmé.`, confirmations: [], limitReached: false });
    }

    // Si les deux parents sont décédés, ajouter directement à l'arbre
    const pereVivant = numeroHPere ? await User.findOne({ where: { numeroH: matchNumeroH(numeroHPere), type: 'vivant', isActive: true } }) : null;
    const mereVivante = numeroHMere ? await User.findOne({ where: { numeroH: matchNumeroH(numeroHMere), type: 'vivant', isActive: true } }) : null;

    let limitReached = false;
    if (!pereVivant && !mereVivante) {
      // Les deux parents sont décédés ou n'existent pas, accès direct
      const result = await addUserToFamilyTree(user.numeroH, numeroHPere, numeroHMere);
      limitReached = result.limitReached;
    }

    res.json({
      success: true,
      message: limitReached
        ? `Cet arbre a déjà atteint la limite de ${MAX_MEMBRES_ARBRE} membres. Contactez un administrateur.`
        : confirmations.length > 0
        ? 'Demandes de confirmation envoyées aux parents vivants'
        : 'Accès direct accordé (parents décédés)',
      confirmations,
      limitReached
    });
  } catch (error) {
    console.error('Erreur lors de la demande d\'accès:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la demande d\'accès'
    });
  }
});

// @route   GET /api/family-tree/pending-confirmations
// @desc    Récupérer les confirmations en attente pour l'utilisateur (en tant que parent)
// @access  Authentifié
router.get('/pending-confirmations', async (req, res) => {
  try {
    const user = req.user;
    const confirmations = await FamilyTreeConfirmation.getPendingConfirmations(user.numeroH);

    // Récupérer les informations des enfants
    const confirmationsWithChildren = await Promise.all(
      confirmations.map(async (conf) => {
        const child = await User.findOne({
          where: { numeroH: conf.childNumeroH },
          attributes: ['numeroH', 'prenom', 'nomFamille', 'dateNaissance', 'photo']
        });
        return {
          ...conf.toJSON(),
          child
        };
      })
    );

    res.json({
      success: true,
      confirmations: confirmationsWithChildren
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des confirmations:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des confirmations'
    });
  }
});

// @route   POST /api/family-tree/confirm-access/:confirmationId
// @desc    Confirmer l'accès d'un enfant à l'arbre familial
// @access  Authentifié
router.post('/confirm-access/:confirmationId', async (req, res) => {
  try {
    const { confirmationId } = req.params;
    const user = req.user;

    const confirmation = await FamilyTreeConfirmation.findByPk(confirmationId);

    if (!confirmation) {
      return res.status(404).json({
        success: false,
        message: 'Confirmation non trouvée'
      });
    }

    // Vérifier que l'utilisateur est bien le parent concerné
    if (confirmation.parentNumeroH !== user.numeroH) {
      return res.status(403).json({
        success: false,
        message: 'Vous n\'êtes pas autorisé à confirmer cette demande'
      });
    }

    // Confirmer l'accès
    await FamilyTreeConfirmation.confirmAccess(confirmation.childNumeroH, user.numeroH);

    // Créer ou activer le lien parent-enfant pour que la liaison s'applique partout (Mes Parents / Mes Enfants)
    const parentType = (confirmation.parentType === 'mere' ? 'mere' : 'pere');
    let link = await ParentChildLink.findOne({
      where: {
        parentNumeroH: user.numeroH,
        childNumeroH: confirmation.childNumeroH,
        parentType
      }
    });
    if (link) {
      link.status = 'active';
      link.confirmedAt = new Date();
      link.isActive = true;
      await link.save();
    } else {
      await ParentChildLink.create({
        parentNumeroH: user.numeroH,
        childNumeroH: confirmation.childNumeroH,
        parentType,
        status: 'active',
        confirmedAt: new Date(),
        codeLiaison: null,
        numeroMaternite: null
      });
    }

    // Récupérer les parents de l'enfant pour le rattacher au bon arbre
    const child = await User.findOne({
      where: { numeroH: confirmation.childNumeroH }
    });

    // Ajouter l'enfant à l'arbre familial existant (basé sur numeroHPere / numeroHMere)
    const { limitReached } = await addUserToFamilyTree(
      confirmation.childNumeroH,
      child?.numeroHPere || null,
      child?.numeroHMere || null
    );

    res.json({
      success: true,
      message: limitReached
        ? `Le lien parent-enfant est confirmé, mais cet arbre a déjà atteint la limite de ${MAX_MEMBRES_ARBRE} membres — contactez un administrateur.`
        : 'Accès confirmé avec succès',
      limitReached
    });
  } catch (error) {
    console.error('Erreur lors de la confirmation:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la confirmation'
    });
  }
});

// @route   POST /api/family-tree/reject-access/:confirmationId
// @desc    Rejeter l'accès d'un enfant à l'arbre familial
// @access  Authentifié
router.post('/reject-access/:confirmationId', async (req, res) => {
  try {
    const { confirmationId } = req.params;
    const user = req.user;

    const confirmation = await FamilyTreeConfirmation.findByPk(confirmationId);

    if (!confirmation) {
      return res.status(404).json({
        success: false,
        message: 'Confirmation non trouvée'
      });
    }

    if (confirmation.parentNumeroH !== user.numeroH) {
      return res.status(403).json({
        success: false,
        message: 'Vous n\'êtes pas autorisé à rejeter cette demande'
      });
    }

    confirmation.status = 'rejected';
    confirmation.rejectedAt = new Date();
    await confirmation.save();

    res.json({
      success: true,
      message: 'Accès rejeté'
    });
  } catch (error) {
    console.error('Erreur lors du rejet:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors du rejet'
    });
  }
});

// ========== GESTION DES CHEFS DE FAMILLE ==========

// @route   PUT /api/family-tree/set-family-heads
// @desc    Nommer les chefs de famille (2 par arbre)
// @access  Authentifié (doit être chef de famille ou admin)
router.put('/set-family-heads', async (req, res) => {
  try {
    const user = req.user;
    const { chefFamille1, chefFamille2 } = req.body;

    if (!chefFamille1 && !chefFamille2) {
      return res.status(400).json({
        success: false,
        message: 'Au moins un chef de famille est requis'
      });
    }

    // Trouver l'arbre de l'utilisateur
    const tree = await FamilyTree.findOne({
      where: {
        [Op.or]: [
          { rootMember: user.numeroH },
          { members: { [Op.contains]: [user.numeroH] } },
          { chefFamille1: user.numeroH },
          { chefFamille2: user.numeroH }
        ],
        isActive: true
      }
    });

    if (!tree) {
      return res.status(404).json({
        success: false,
        message: 'Arbre généalogique non trouvé'
      });
    }

    // Vérifier que l'utilisateur est un chef de famille actuel ou admin
    const isCurrentHead = tree.chefFamille1 === user.numeroH || tree.chefFamille2 === user.numeroH;
    const isAdmin =
      user.role === 'admin' ||
      user.role === 'super-admin' ||
      user.numeroH === 'G7C7P7R7E7F7 7';

    if (!isCurrentHead && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Seuls les chefs de famille ou les administrateurs peuvent nommer les chefs'
      });
    }

    // Vérifier que les nouveaux chefs sont membres de l'arbre
    // Copie : modifier le tableau en place n'est jamais enregistré
    const members = [...(tree.members || [])];
    if (chefFamille1 && !members.includes(chefFamille1)) {
      return res.status(400).json({
        success: false,
        message: 'Le premier chef de famille doit être membre de l\'arbre'
      });
    }
    if (chefFamille2 && !members.includes(chefFamille2)) {
      return res.status(400).json({
        success: false,
        message: 'Le deuxième chef de famille doit être membre de l\'arbre'
      });
    }

    // Mettre à jour les chefs de famille
    await tree.update({
      chefFamille1: chefFamille1 || tree.chefFamille1,
      chefFamille2: chefFamille2 || tree.chefFamille2
    });

    res.json({
      success: true,
      message: 'Chefs de famille mis à jour avec succès',
      tree
    });
  } catch (error) {
    console.error('Erreur lors de la mise à jour des chefs:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la mise à jour des chefs'
    });
  }
});

// ========== GESTION DES DÉCÉDÉS ==========

// @route   POST /api/family-tree/add-deceased
// @desc    Ajouter un décédé à l'arbre généalogique (sans compte)
// @access  Authentifié
router.post('/add-deceased', async (req, res) => {
  try {
    const user = req.user;
    const { numeroHD: _ignored, ...deceasedData } = req.body; // ignorer le numeroHD client
    if (!String(deceasedData.prenom || '').trim() || !String(deceasedData.nomFamille || '').trim()) {
      return res.status(400).json({ success: false, message: 'Le prénom et le nom de famille du défunt sont obligatoires.' });
    }
    if (!String(deceasedData.genre || '').trim()) {
      return res.status(400).json({ success: false, message: 'Le genre du défunt est obligatoire.' });
    }

    // Générer automatiquement le numeroHD unique (DM0001, DM0002, …)
    const numeroHD = await genererNumeroHD();

    const deceased = await DeceasedMember.create({
      ...deceasedData,
      numeroHD,
      createdBy: user.numeroH
    });

    await addDeceasedToFamilyTree(deceased.numeroHD, deceased.numeroHPere, deceased.numeroHMere);

    res.json({
      success: true,
      message: 'Défunt ajouté à l\'arbre généalogique avec succès',
      deceased,
      numeroHD
    });
  } catch (error) {
    console.error('Erreur lors de l\'ajout du défunt:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de l\'ajout du défunt'
    });
  }
});

// Génère un numeroHD unique automatiquement : DM0001, DM0002, …
async function genererNumeroHD() {
  const total = await DeceasedMember.count();
  let seq = total + 1;
  let numeroHD = `DM${String(seq).padStart(4, '0')}`;
  // Sécurité anti-collision
  while (await DeceasedMember.findOne({ where: { numeroHD } })) {
    seq++;
    numeroHD = `DM${String(seq).padStart(4, '0')}`;
  }
  return numeroHD;
}

// @route   GET /api/family-tree/deceased/:numeroHD
// @desc    Récupérer tous les détails d'un défunt par son numeroHD
// @access  Authentifié
router.get('/deceased/:numeroHD', async (req, res) => {
  try {
    const deceased = await DeceasedMember.findOne({
      where: { numeroHD: req.params.numeroHD }
    });
    if (!deceased) {
      return res.status(404).json({ success: false, message: 'Défunt introuvable.' });
    }
    res.json({ success: true, deceased });
  } catch (err) {
    console.error('family-tree/deceased/:numeroHD:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ========== SIGNALEMENT DE DÉCÈS ==========

/** Lien de famille confirmé entre deux personnes : parent / enfant, grand-parent /
 *  petit-enfant, frère / sœur (parent commun ou lien direct) ou conjoint. */
async function estProcheConfirme(a, b) {
  if (!a || !b || a === b) return false;
  const sequelize = User.sequelize;
  const [ligne] = await sequelize.query(`
    WITH liens AS (
      SELECT parent_numero_h AS parent, child_numero_h AS enfant FROM parent_child_links
      WHERE status = 'active' AND is_active = true
    )
    SELECT (
      EXISTS (SELECT 1 FROM liens WHERE (parent = :a AND enfant = :b) OR (parent = :b AND enfant = :a))
      OR EXISTS (SELECT 1 FROM liens l1 JOIN liens l2 ON l1.enfant = l2.parent
                 WHERE (l1.parent = :a AND l2.enfant = :b) OR (l1.parent = :b AND l2.enfant = :a))
      OR EXISTS (SELECT 1 FROM liens l1 JOIN liens l2 ON l1.parent = l2.parent
                 WHERE l1.enfant = :a AND l2.enfant = :b)
      OR EXISTS (SELECT 1 FROM couple_links WHERE status = 'active' AND is_active = true
                 AND ((husband_numero_h = :a AND wife_numero_h = :b) OR (husband_numero_h = :b AND wife_numero_h = :a)))
    ) AS proche`, { replacements: { a, b }, type: sequelize.QueryTypes.SELECT });
  if (ligne?.proche) return true;
  try {
    const [frere] = await sequelize.query(
      `SELECT 1 FROM sibling_links WHERE status = 'active' AND is_active = true
       AND ((numero_h1 = :a AND numero_h2 = :b) OR (numero_h1 = :b AND numero_h2 = :a)) LIMIT 1`,
      { replacements: { a, b }, type: sequelize.QueryTypes.SELECT });
    return !!frere;
  } catch { return false; } // table des liens frère / sœur pas encore créée
}

// @route   POST /api/family-tree/report-death
// @desc    Signaler le décès d'un membre avec un compte actif
//          → ferme le compte, crée une fiche décédé (numeroHD auto), met à jour l'arbre
// @access  Authentifié (même famille ou admin)
router.post('/report-death', async (req, res) => {
  try {
    const { memberNumeroH, dateDeces, anneeDeces, causeDeces } = req.body;
    const reporter = req.user;

    if (!memberNumeroH) {
      return res.status(400).json({ success: false, message: 'memberNumeroH requis.' });
    }

    const membre = await User.findOne({ where: { numeroH: memberNumeroH, type: 'vivant', isActive: true } });
    if (!membre) {
      return res.status(404).json({ success: false, message: 'Membre actif introuvable avec ce numéro H (déjà décédé ou inexistant).' });
    }

    const tree = await FamilyTree.findOne({
      where: { members: { [Op.contains]: [memberNumeroH] }, isActive: true }
    });
    if (!tree) {
      return res.status(404).json({ success: false, message: 'Ce membre n\'est dans aucun arbre actif.' });
    }

    const isAdmin = reporter.role === 'admin' || reporter.role === 'super-admin' || reporter.isMasterAdmin
      || MASTER_ADMIN_NUMEROS.includes(reporter.numeroH);
    const isInSameTree = (tree.members || []).includes(reporter.numeroH)
      || tree.chefFamille1 === reporter.numeroH
      || tree.chefFamille2 === reporter.numeroH
      // Famille proche par un lien confirmé : un enfant signale le décès de son
      // père, un petit-enfant celui de son grand-père (ils ne sont pas dans le
      // même groupe d'arbre, qui ne réunit que des frères et sœurs).
      || await estProcheConfirme(reporter.numeroH, memberNumeroH);

    if (!isAdmin && !isInSameTree) {
      return res.status(403).json({ success: false, message: 'Vous devez être membre de la même famille pour signaler un décès.' });
    }

    // Membre de la famille (non admin) : le signalement reste EN ATTENTE.
    // Le compte n'est jamais fermé sur la seule parole d'un membre : les
    // administrateurs sont notifiés et confirment en refaisant le signalement.
    if (!isAdmin) {
      const nomMembre = `${membre.prenom || ''} ${membre.nomFamille || ''}`.trim() || membre.numeroH;
      const nomReporter = [reporter.prenom, reporter.nomFamille].filter(Boolean).join(' ') || reporter.numeroH;
      const details = [
        dateDeces ? `date : ${dateDeces}` : (anneeDeces ? `année : ${anneeDeces}` : null),
        causeDeces ? `cause : ${causeDeces}` : null
      ].filter(Boolean).join(', ');
      const admins = await User.findAll({
        where: {
          [Op.or]: [
            { role: { [Op.in]: ['admin', 'super-admin'] } },
            { numeroH: { [Op.in]: MASTER_ADMIN_NUMEROS } }
          ]
        },
        attributes: ['numeroH']
      });
      const destinataires = [...new Set(admins.map(a => a.numeroH).filter(Boolean))];
      if (!destinataires.length) {
        return res.status(503).json({ success: false, message: 'Aucun administrateur disponible pour confirmer ce décès. Réessayez plus tard.' });
      }
      await Promise.all(destinataires.map(numeroH => Notification.createNotification({
        recipientNumeroH: numeroH,
        type: 'death_report',
        title: 'Signalement de décès à confirmer',
        message: `${nomReporter} (${reporter.numeroH}) signale le décès de ${nomMembre} (${membre.numeroH})${details ? ` — ${details}` : ''}. À confirmer avant la fermeture du compte.`,
        relatedId: null // related_id est un UUID : le NuméroH du membre figure dans le message
      })));
      return res.status(202).json({
        success: true,
        pending: true,
        message: `Le signalement du décès de ${nomMembre} a été transmis. Un administrateur doit le confirmer avant la fermeture du compte.`
      });
    }


    // Générer automatiquement le numeroHD unique (DM0001, DM0002, …)
    const numeroHD = await genererNumeroHD();

    const annee = anneeDeces
      ? parseInt(anneeDeces)
      : (dateDeces ? new Date(dateDeces).getFullYear() : new Date().getFullYear());

    await DeceasedMember.create({
      numeroHD,
      prenom: membre.prenom,
      nomFamille: membre.nomFamille,
      genre: membre.genre,
      dateNaissance: membre.dateNaissance || null,
      dateDeces: dateDeces || null,
      anneeDeces: annee,
      causeDeces: causeDeces || null,
      photo: membre.photo || null,
      numeroHPere: membre.numeroHPere || null,
      numeroHMere: membre.numeroHMere || null,
      // Compte fermé de la personne : l'arbre de sa famille la montre comme défunte
      additionalInfo: { numeroHCompte: membre.numeroH },
      createdBy: reporter.numeroH
    });

    await membre.update({ type: 'defunt', isActive: false });

    const updatedMembers = (tree.members || []).filter(m => m !== memberNumeroH);
    const updatedDeceased = [...(tree.deceasedMembers || [])];
    if (!updatedDeceased.includes(numeroHD)) updatedDeceased.push(numeroHD);
    await tree.update({ members: updatedMembers, deceasedMembers: updatedDeceased });

    const nomComplet = `${membre.prenom || ''} ${membre.nomFamille || ''}`.trim();

    try {
      const io = getIO();
      if (io) io.to(`family-${membre.nomFamille}`).emit('member-deceased', { numeroHD, nom: nomComplet });
    } catch { /* non bloquant */ }

    res.json({
      success: true,
      message: `Le décès de ${nomComplet} a été enregistré. Son compte est désormais fermé (${numeroHD}).`,
      numeroHD
    });
  } catch (err) {
    console.error('family-tree/report-death:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ========== MESSAGERIE FAMILIALE  ==========

async function diffuserMessageFamille(user, msgData, message, familyName) {
  try {
    const arbres = await arbresDe(user.numeroH);
    const io = getIO();
    if (io) for (const salon of salonsFamille(arbres)) io.to(salon).emit('family-message', msgData);
    const membres = await membresDeMaFamille(user.numeroH, arbres);
    membres.delete(user.numeroH);
    await notifierNouveauMessage({ destinataires: [...membres], expediteur: user, convKey: 'family:', message, groupe: `Famille ${familyName}` });
  } catch (e) {
    console.error('Diffusion message famille:', e.message);
  }
}

// @route   GET /api/family-tree/messages
// @desc    Récupérer les messages familiaux (par nom de famille)
//          - Utilisateur classique : uniquement sa propre famille (nomFamille)
//          - Admin / super-admin / master-admin : peut passer ?familyName=XXX pour tout voir
// @access  Authentifié
router.get('/messages', async (req, res) => {
  try {
    const user = req.user;
    const {
      familyName: requestedFamilyName,
      limit = 100,
      offset = 0
    } = req.query;

    const isAdmin =
      user.role === 'admin' ||
      user.role === 'super-admin' ||
      user.isMasterAdmin ||
      user.canViewAll;

    const familyName =
      (isAdmin && requestedFamilyName) ||
      user.nomFamille ||
      user.familyName;

    if (!familyName) {
      return res.status(400).json({
        success: false,
        message: 'Nom de famille introuvable pour l\'utilisateur connecté'
      });
    }

    // Au plus 200 messages par page (une valeur énorme chargeait toute la table)
    const lim = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 200);
    const dec = Math.max(parseInt(offset, 10) || 0, 0);
    const where = { familyName, isActive: true };
    // Membre : seulement les messages écrits par des membres de SES arbres familiaux
    // (jamais ceux de tous les homonymes). L'admin qui modère garde la vue par nom.
    if (!(isAdmin && requestedFamilyName)) {
      where.numeroH = { [Op.in]: [...await membresDeMaFamille(user.numeroH)] };
    }
    const messages = await FamilyTreeMessage.findAll({ where, order: [['created_at', 'DESC']], limit: lim, offset: dec });

    // Auteurs lus en une seule requête (avant : une requête par message)
    const auteurs = new Map((await User.findAll({
      where: { numeroH: { [Op.in]: [...new Set(messages.map((m) => m.numeroH))] } },
      attributes: ['numeroH', 'prenom', 'nomFamille'],
    })).map((a) => [a.numeroH, a]));
    const messagesWithAuthors = messages.map((msg) => {
      const author = auteurs.get(msg.numeroH);
      return {
        ...msg.toJSON(),
        authorName: author ? `${author.prenom} ${author.nomFamille}` : 'Membre de la famille',
        familyName
      };
    });

    res.json({
      success: true,
      familyName,
      messages: messagesWithAuthors
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des messages familiaux:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des messages familiaux'
    });
  }
});

// @route   POST /api/family-tree/messages
// @desc    Envoyer un message texte dans la conversation familiale
// @access  Authentifié
router.post('/messages', async (req, res) => {
  try {
    const user = req.user;
    const { content, messageType = 'text', mediaUrl, category = 'information' } = req.body;

    const familyName = user.nomFamille || user.familyName;

    if (!familyName) {
      return res.status(400).json({ success: false, message: 'Nom de famille introuvable' });
    }

    if ((!content || !String(content).trim()) && !mediaUrl) {
      return res.status(400).json({ success: false, message: 'Le contenu du message est requis' });
    }

    const message = await FamilyTreeMessage.create({
      familyName,
      numeroH: user.numeroH,
      messageType: messageType || 'text',
      content: String(content || '').trim(),
      mediaUrl: mediaUrl || null,
      category: category || 'information'
    });

    const msgData = {
      ...message.toJSON(),
      authorName: `${user.prenom} ${user.nomFamille}`,
      familyName
    };

    // Diffuse en temps réel aux membres de la famille connectés
    // Temps réel et notifications : seulement les membres des arbres de l'auteur
    diffuserMessageFamille(user, msgData, message, familyName);

    res.status(201).json({ success: true, message: msgData });
  } catch (error) {
    console.error('Erreur envoi message familial:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   POST /api/family-tree/messages/upload
// @desc    Envoyer un message avec photo / vidéo (≤30s) / audio (≤30s)
//          Média privé rangé à part (mediasPrives.js), servi par lien signé
// @access  Authentifié
router.post('/messages/upload', uploadFamilyMedia.single('media'), async (req, res) => {
  try {
    const user = req.user;
    const familyName = user.nomFamille || user.familyName;

    if (!familyName) {
      return res.status(400).json({ success: false, message: 'Nom de famille introuvable' });
    }

    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Aucun fichier reçu' });
    }

    const mime = req.file.mimetype;
    let messageType = 'image';
    if (mime.startsWith('video/')) messageType = 'video';
    else if (mime.startsWith('audio/')) messageType = 'audio';

    // Vérification taille selon type
    const maxMB = MAX_SIZES[messageType] || 3;
    if (req.file.size > maxMB * 1024 * 1024) {
      return res.status(400).json({
        success: false,
        message: `Fichier trop volumineux (max ${maxMB} MB pour ${messageType}). Limitez à 30 secondes.`
      });
    }

    // Média privé de la famille : rangé à part, la ligne ne garde qu'un repère
    const mediaUrl = await priveDepuisFichier(req.file, { proprietaire: user.numeroH, usage: 'message-arbre' });

    const content = req.body.content || (messageType === 'audio' ? '🎤 Message vocal' : messageType === 'video' ? '🎬 Vidéo' : '📷 Photo');

    const message = await FamilyTreeMessage.create({
      familyName,
      numeroH: user.numeroH,
      messageType,
      content,
      mediaUrl,
      category: req.body.category || 'information'
    });

    const msgData = {
      ...message.toJSON(),
      authorName: `${user.prenom} ${user.nomFamille}`,
      familyName
    };

    // Temps réel et notifications : seulement les membres des arbres de l'auteur
    diffuserMessageFamille(user, msgData, message, familyName);

    res.status(201).json({ success: true, message: msgData });
  } catch (error) {
    console.error('Erreur upload message familial:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// Limite dure du nombre de membres vivants par arbre familial.
export const MAX_MEMBRES_ARBRE = 100;

// Fonction pour ajouter un utilisateur à l'arbre familial
// Retourne { tree, limitReached } — limitReached=true si l'arbre est déjà à
// MAX_MEMBRES_ARBRE membres : dans ce cas numeroH n'est PAS ajouté.
export async function addUserToFamilyTree(numeroH, numeroHPereRaw, numeroHMereRaw) {
  const numeroHPere = normalizeNumeroH(numeroHPereRaw);
  const numeroHMere = normalizeNumeroH(numeroHMereRaw);
  const perePattern = matchNumeroH(numeroHPere);
  const merePattern = matchNumeroH(numeroHMere);

  // Trouver ou créer l'arbre
  let tree = await FamilyTree.findOne({
    where: {
      [Op.or]: [
        { numeroHPere: perePattern || null, numeroHMere: merePattern || null },
        { members: { [Op.contains]: [numeroH] } }
      ],
      isActive: true
    }
  });

  if (!tree && (perePattern || merePattern)) {
    // Chercher un arbre existant avec les mêmes parents
    tree = await FamilyTree.findOne({
      where: {
        [Op.or]: [
          { numeroHPere: perePattern || null, numeroHMere: merePattern || null },
          { numeroHPere: perePattern || null, numeroHMere: null },
          { numeroHPere: null, numeroHMere: merePattern || null }
        ],
        isActive: true
      }
    });
  }

  if (tree) {
    // Ajouter l'utilisateur à l'arbre existant
    // Copie : modifier le tableau en place n'est jamais enregistré
    const members = [...(tree.members || [])];
    if (!members.includes(numeroH)) {
      if (members.length >= MAX_MEMBRES_ARBRE) {
        return { tree, limitReached: true };
      }
      members.push(numeroH);
      await tree.update({ members });
      // Attribuer le code F+S dès 5 membres
      await assignFamilyCodeIfNeeded(tree, members);
    }
  } else {
    // Créer un nouvel arbre
    const user = await User.findOne({ where: { numeroH } });
    const nomFamille = user?.nomFamille || null;
    tree = await FamilyTree.create({
      rootMember: numeroH,
      numeroHPere: numeroHPere || normalizeNumeroH(user?.numeroHPere) || null,
      numeroHMere: numeroHMere || normalizeNumeroH(user?.numeroHMere) || null,
      members: [numeroH],
      deceasedMembers: [],
      familyName: nomFamille
    });
  }

  return { tree, limitReached: false };
}

/**
 * Attribue automatiquement le code F[x]S[y] quand l'arbre atteint 5 membres.
 *
 * F = index séquentiel global du nom de famille (F1, F2, F3…)
 *     Chaque nom de famille unique reçoit le prochain F disponible.
 *     Deux arbres du même nom de famille partagent le même F.
 *
 * S = index séquentiel global tous noms de famille confondus (S1, S2, S3…)
 *     C'est le prochain S disponible parmi TOUS les arbres certifiés.
 *
 * Exemple : Barry (3ème famille à s'inscrire) atteint 5 membres → F3S5
 */
export async function assignFamilyCodeIfNeeded(tree, members) {
  if (tree.familyCode) return; // déjà attribué
  if (members.length < 3) return;

  // Récupérer le nom de famille depuis le membre racine si pas encore défini
  let familyName = tree.familyName;
  if (!familyName) {
    const root = await User.findOne({ where: { numeroH: tree.rootMember } });
    familyName = root?.nomFamille || 'Inconnu';
  }

  // F = index de ce nom de famille parmi tous les noms de famille ayant déjà un code
  const allCodedTrees = await FamilyTree.findAll({
    where: { familyCode: { [Op.not]: null } },
    attributes: ['familyName', 'familyCode']
  });

  // Chercher si ce nom de famille a déjà un F attribué
  const sameFamily = allCodedTrees.find(
    t => t.familyName?.toLowerCase().trim() === familyName.toLowerCase().trim()
  );

  let familyIndex;
  if (sameFamily) {
    // Extraire le F du code existant ex: "F3S5" → 3
    const match = sameFamily.familyCode.match(/^F(\d+)S/);
    familyIndex = match ? parseInt(match[1]) : null;
  }

  if (!familyIndex) {
    // Nouveau nom de famille → prochain F global
    const distinctFamilies = new Set(
      allCodedTrees.map(t => t.familyName?.toLowerCase().trim()).filter(Boolean)
    );
    familyIndex = distinctFamilies.size + 1;
  }

  // S = prochain numéro global parmi TOUS les arbres certifiés
  const maxBlood = await FamilyTree.max('bloodNumber') || 0;
  const nextBlood = maxBlood + 1;

  const code = `F${familyIndex}S${nextBlood}`;
  await tree.update({ familyCode: code, bloodNumber: nextBlood, familyName });
}

// Fonction pour ajouter un décédé à l'arbre familial
export async function addDeceasedToFamilyTree(numeroHD, numeroHPereRaw, numeroHMereRaw) {
  const numeroHPere = normalizeNumeroH(numeroHPereRaw);
  const numeroHMere = normalizeNumeroH(numeroHMereRaw);
  const perePattern = matchNumeroH(numeroHPere);
  const merePattern = matchNumeroH(numeroHMere);

  // Trouver l'arbre avec les mêmes parents
  let tree = await FamilyTree.findOne({
    where: {
      [Op.or]: [
        { numeroHPere: perePattern || null, numeroHMere: merePattern || null },
        { numeroHPere: perePattern || null, numeroHMere: null },
        { numeroHPere: null, numeroHMere: merePattern || null }
      ],
      isActive: true
    }
  });

  if (tree) {
    // Ajouter le décédé à l'arbre existant
    // Copie : modifier le tableau en place n'est jamais enregistré
    const deceasedMembers = [...(tree.deceasedMembers || [])];
    if (!deceasedMembers.includes(numeroHD)) {
      deceasedMembers.push(numeroHD);
      await tree.update({ deceasedMembers });
    }
  } else {
    // Créer un nouvel arbre pour les décédés
    tree = await FamilyTree.create({
      rootMember: numeroHD,
      numeroHPere: numeroHPere || null,
      numeroHMere: numeroHMere || null,
      members: [],
      deceasedMembers: [numeroHD]
    });
  }

  return tree;
}

// ========== RETRAIT DE MEMBRES ==========

// @route   DELETE /api/family-tree/remove-member/:memberNumeroH
// @desc    Retirer un membre de l'arbre
//          - Un parent peut retirer son enfant (lien ParentChildLink vérifié)
//          - Un utilisateur peut se retirer lui-même
// @access  Authentifié
router.delete('/remove-member/:memberNumeroH', async (req, res) => {
  try {
    const user = req.user;
    const { memberNumeroH } = req.params;
    const isSelf = user.numeroH === memberNumeroH;

    // Vérifier autorisation : soit soi-même, soit parent confirmé
    if (!isSelf) {
      const isParent = await ParentChildLink.findOne({
        where: {
          parentNumeroH: user.numeroH,
          childNumeroH: memberNumeroH,
          status: 'active',
          isActive: true
        }
      });
      if (!isParent) {
        return res.status(403).json({
          success: false,
          message: 'Vous n\'êtes pas autorisé à retirer ce membre. Seul le membre lui-même ou un parent confirmé peut le faire.'
        });
      }
    }

    // Trouver l'arbre contenant ce membre
    const tree = await FamilyTree.findOne({
      where: {
        members: { [Op.contains]: [memberNumeroH] },
        isActive: true
      }
    });

    if (!tree) {
      return res.status(404).json({ success: false, message: 'Membre non trouvé dans un arbre actif.' });
    }

    const updatedMembers = (tree.members || []).filter(m => m !== memberNumeroH);
    await tree.update({ members: updatedMembers });

    res.json({ success: true, message: 'Membre retiré de l\'arbre généalogique.' });
  } catch (error) {
    console.error('Erreur remove-member:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ========== ACCÈS ARBRE DU CONJOINT ==========

// @route   GET /api/family-tree/spouse-tree/:spouseNumeroH
// @desc    Accéder à l'arbre du conjoint
//          - Visible uniquement si un lien couple actif existe
//          - Accès limité (juste liste membres) si union < 1 an
//          - Accès complet si union >= 1 an
// @access  Authentifié
router.get('/spouse-tree/:spouseNumeroH', async (req, res) => {
  try {
    const user = req.user;
    const { spouseNumeroH } = req.params;

    // Vérifier qu'un lien de couple actif existe entre les deux
    const coupleLink = await CoupleLink.findOne({
      where: {
        [Op.or]: [
          { husbandNumeroH: user.numeroH, wifeNumeroH: spouseNumeroH },
          { husbandNumeroH: spouseNumeroH, wifeNumeroH: user.numeroH }
        ],
        status: 'active',
        isActive: true,
        isArchived: false
      }
    });

    if (!coupleLink) {
      return res.status(403).json({
        success: false,
        message: 'Aucun lien de couple actif trouvé avec cet utilisateur.'
      });
    }

    // Calculer la durée du lien (en jours)
    const confirmedDate = coupleLink.confirmedAt || coupleLink.createdAt;
    const unionDays = confirmedDate
      ? Math.floor((Date.now() - new Date(confirmedDate).getTime()) / (1000 * 60 * 60 * 24))
      : 0;
    const fullAccess = unionDays >= 365; // 1 an = 365 jours

    // Trouver l'arbre du conjoint
    const spouseTree = await FamilyTree.findOne({
      where: {
        [Op.or]: [
          { rootMember: spouseNumeroH },
          { members: { [Op.contains]: [spouseNumeroH] } }
        ],
        isActive: true
      }
    });

    if (!spouseTree) {
      return res.status(404).json({ success: false, message: 'Arbre du conjoint non trouvé.' });
    }

    const members = await getTreeMembers(spouseTree);

    if (!fullAccess) {
      // Première année du couple : rien de la famille de l'autre (ni noms, ni
      // nombre de membres) — seulement le délai restant. Règle de la propriétaire :
      // protéger chaque famille tant que l'union n'a pas un an.
      return res.json({
        success: true,
        accessLevel: 'limited',
        unionDays,
        daysUntilFullAccess: 365 - unionDays,
        message: `La famille de votre conjoint(e) sera visible dans ${365 - unionDays} jour(s), après un an de couple.`,
        tree: null
      });
    }

    // Accès complet (union >= 1 an)
    const deceasedMembers = await getTreeDeceasedMembers(spouseTree);
    res.json({
      success: true,
      accessLevel: 'full',
      unionDays,
      tree: {
        id: spouseTree.id,
        rootMember: spouseTree.rootMember,
        chefFamille1: spouseTree.chefFamille1,
        chefFamille2: spouseTree.chefFamille2,
        members,
        deceasedMembers,
        memberCount: members.length,
        familyCode: members.length >= 3 ? (spouseTree.familyCode || null) : null,
        familyName: spouseTree.familyName || null,
        codeUnlocked: members.length >= 3
      }
    });
  } catch (error) {
    console.error('Erreur spouse-tree:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// @route   DELETE /api/family-tree/leave
// @desc    Se retirer soi-même de son arbre généalogique
// @access  Authentifié
router.delete('/leave', async (req, res) => {
  try {
    const user = req.user;

    const tree = await FamilyTree.findOne({
      where: {
        members: { [Op.contains]: [user.numeroH] },
        isActive: true
      }
    });

    if (!tree) {
      return res.status(404).json({ success: false, message: 'Vous n\'êtes dans aucun arbre actif.' });
    }

    const updatedMembers = (tree.members || []).filter(m => m !== user.numeroH);
    await tree.update({ members: updatedMembers });

    res.json({ success: true, message: 'Vous avez quitté l\'arbre généalogique.' });
  } catch (error) {
    console.error('Erreur leave tree:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

export default router;

