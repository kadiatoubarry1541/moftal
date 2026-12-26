import { photoVisible } from '../utils/relationsFamille.js';
import express from 'express';
import multer from 'multer';
import { memoireVerifiee } from '../utils/fichierSur.js';
import { fileURLToPath } from 'url';
import path from 'path';
import { authenticate, isProvisionalNumeroH, MASTER_ADMIN_NUMEROS } from '../middleware/auth.js';
import User from '../models/User.js';
import DeceasedMember from '../models/DeceasedMember.js';
import FamilyTreeConfirmation from '../models/FamilyTreeConfirmation.js';
import FamilyTreeMessage from '../models/FamilyTreeMessage.js';
import ParentChildLink from '../models/ParentChildLink.js';
import { FamilyTree } from '../models/additional.js';
import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import Notification from '../models/Notification.js';
import CoupleLink from '../models/CoupleLink.js';
import { getIO } from '../socket.js';
import { normalizeNumeroH } from '../utils/numeroH.js';
import { notifierNouveauMessage } from '../services/notificationMessages.js';
import { arbresDe, arbrePrincipal, membresDeMaFamille, salonsFamille, salonsPersonnes } from '../utils/familleArbre.js';
import { priveDepuisFichier } from '../services/mediasPrives.js';
import { accesFamilleConjoint, JOURS_ACCES_COMPLET_CONJOINT, estProcheConfirme, relationsConfirmees, refusGenreParent, autreParentConfirme, refusDeuxiemeParent, sontCoParents, lienDeclare } from '../utils/liensFamille.js';
import { lirePersonne } from '../utils/lirePersonne.js';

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
  storage: memoireVerifiee(),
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
    
    // Trouver l'arbre auquel appartient l'utilisateur. S'il est dans plusieurs
    // arbres (son arbre d'avant + celui de sa fratrie), on ouvre le plus peuplé :
    // les autres restent intacts, on ne supprime jamais les données de quelqu'un.
    const arbres = await FamilyTree.findAll({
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
    // Une famille = un seul arbre qui continue : celui où l'on est avec son père
    // (sinon sa mère). Anciens arbres sans parent dedans : le plus peuplé.
    let tree = await arbrePrincipal(user.numeroH);
    // Seul(e) dans son ancien arbre alors qu'un parent est confirmé : il / elle
    // rejoint l'arbre de son père (sinon de sa mère). L'ancien arbre reste intact ;
    // un arbre déjà rempli, activé (payé) ou avec une caisse n'est jamais quitté.
    const seulDansSesArbres = arbres.every((a) => (a.members || []).length <= 1 && !a.arbreActive);
    let aUneCaisse = false;
    if (!tree && arbres.length && seulDansSesArbres) {
      const [caisse] = await sequelize.query(
        'SELECT 1 FROM family_funds WHERE tree_id IN (:ids) LIMIT 1',
        { replacements: { ids: arbres.map((a) => a.id) }, type: QueryTypes.SELECT }
      ).catch(() => [{ inconnu: true }]);
      aUneCaisse = !!caisse;
    }
    if (!tree && arbres.length && seulDansSesArbres && !aUneCaisse) {
      tree = await rejoindreArbresDesParents(user.numeroH);
    }
    tree = tree || arbres.sort((x, y) => (y.members || []).length - (x.members || []).length)[0] || null;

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
/** Parents confirmés de la personne (liens parent-enfant actifs). */
async function parentsConfirmes(numeroH) {
  const liens = await ParentChildLink.findAll({
    where: { childNumeroH: numeroH, status: 'active', isActive: true },
    attributes: ['parentNumeroH', 'parentType']
  });
  return {
    pere: liens.find((l) => l.parentType === 'pere')?.parentNumeroH || null,
    mere: liens.find((l) => l.parentType === 'mere')?.parentNumeroH || null,
  };
}

async function createOrFindFamilyTree(user, profondeur = 0) {
  // Chaque famille est à part : on n'entre dans l'arbre de ses parents que par un
  // lien CONFIRMÉ (le parent a accepté). Les parents tapés dans le profil restent
  // seulement des demandes, jusqu'à leur confirmation.
  // Une famille est UN arbre qui continue : l'enfant entre directement dans
  // l'arbre de son père et dans celui de sa mère (ceux de ses grands-parents et
  // de leurs ancêtres). On ne crée jamais un nouvel arbre pour lui.
  // Membre de l'arbre de son père ET de celui de sa mère ; on ouvre celui du père.
  const { pere, mere } = await parentsConfirmes(user.numeroH);
  const principal = await rejoindreArbresDesParents(user.numeroH, profondeur);
  if (principal) return principal;

  // Son propre arbre (parents inconnus ou pas encore confirmés)
  return FamilyTree.create({
    rootMember: user.numeroH,
    numeroHPere: pere,
    numeroHMere: mere,
    members: [user.numeroH],
    deceasedMembers: [],
    familyName: user.nomFamille || null
  });
}

/** Entre dans l'arbre de son père confirmé et dans celui de sa mère confirmée ;
 *  renvoie celui du père (sinon de la mère), ou null. Ne crée jamais d'arbre
 *  pour la personne elle-même. */
async function rejoindreArbresDesParents(numeroH, profondeur = 0) {
  const { pere, mere } = await parentsConfirmes(numeroH);
  let principal = null;
  for (const parent of [pere, mere]) {
    if (!parent) continue;
    const tree = await arbreDuParent(parent, profondeur);
    if (!tree || (principal && principal.id === tree.id)) continue;
    const { limitReached } = await entrerDansArbre(tree, numeroH);
    if (!limitReached && !principal) principal = tree;
  }
  return principal;
}

/** L'arbre de la famille d'un parent : son arbre principal ; s'il n'en a pas
 *  encore, il est créé (et placé lui-même dans l'arbre de SES parents). Pour un
 *  parent défunt : l'arbre où il est rangé parmi les défunts. */
async function arbreDuParent(parentNumeroH, profondeur = 0) {
  const parent = normalizeNumeroH(parentNumeroH);
  if (!parent || profondeur > 12) return null;
  const principal = await arbrePrincipal(parent);
  if (principal) return principal;
  const siens = await FamilyTree.findAll({ where: { members: { [Op.contains]: [parent] }, isActive: true } });
  if (siens.length) return siens.sort((x, y) => (y.members || []).length - (x.members || []).length)[0];
  const compte = await User.findOne({ where: { numeroH: matchNumeroH(parent) } });
  if (compte && compte.type === 'vivant' && compte.isActive) return createOrFindFamilyTree(compte, profondeur + 1);
  // Défunt : fiche DM… ou compte fermé (sa fiche garde son NuméroH de compte)
  const fiches = [parent];
  if (compte) {
    const [f] = await sequelize.query(
      `SELECT "numeroHD" FROM deceased_members WHERE "additionalInfo"->>'numeroHCompte' = :n LIMIT 1`,
      { replacements: { n: compte.numeroH }, type: QueryTypes.SELECT }
    ).catch(() => []);
    if (f?.numeroHD) fiches.push(f.numeroHD);
  }
  const arbres = await FamilyTree.findAll({
    where: { [Op.or]: fiches.map((d) => ({ deceasedMembers: { [Op.contains]: [d] } })), isActive: true }
  });
  return arbres.sort((x, y) => (y.members || []).length - (x.members || []).length)[0] || null;
}

/** Entrée d'une personne dans l'arbre de sa famille. Ses descendants confirmés
 *  qui étaient dans son petit arbre à elle (pas encore activé, sans caisse) la
 *  suivent : la lignée reste d'un seul tenant. Son ancien arbre reste intact. */
async function entrerDansArbre(tree, numeroH) {
  const members = [...(tree.members || [])];
  const ajout = [];
  if (!members.includes(numeroH)) ajout.push(numeroH);

  const anciens = await FamilyTree.findAll({
    where: { rootMember: numeroH, members: { [Op.contains]: [numeroH] }, isActive: true, id: { [Op.ne]: tree.id } }
  });
  for (const ancien of anciens) {
    if (ancien.arbreActive) continue;
    const [caisse] = await sequelize.query(
      `SELECT 1 FROM family_funds WHERE tree_id = :id LIMIT 1`,
      { replacements: { id: ancien.id }, type: QueryTypes.SELECT }
    ).catch(() => [{ inconnu: true }]);
    if (caisse) continue;
    // Descendants confirmés présents dans l'ancien arbre
    const descendants = new Set();
    let generation = [numeroH];
    for (let g = 0; g < 8 && generation.length; g++) {
      const liens = await ParentChildLink.findAll({
        where: { parentNumeroH: { [Op.in]: generation }, status: 'active', isActive: true },
        attributes: ['childNumeroH']
      });
      generation = liens.map((l) => l.childNumeroH).filter((c) => !descendants.has(c) && c !== numeroH);
      generation.forEach((c) => descendants.add(c));
    }
    for (const m of ancien.members || []) {
      if (descendants.has(m) && !members.includes(m) && !ajout.includes(m)) ajout.push(m);
    }
  }

  if (!ajout.length) return { tree, limitReached: false };
  if (members.length + ajout.length > MAX_MEMBRES_ARBRE) return { tree, limitReached: true };
  const nouveaux = [...members, ...ajout];
  await tree.update({ members: nouveaux });
  await assignFamilyCodeIfNeeded(tree, nouveaux);
  return { tree, limitReached: false };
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
      if (parent) {
        const refusGenre = refusGenreParent(parent, parentType);
        if (refusGenre) return res.status(400).json({ success: false, message: refusGenre });
        // Son propre enfant, petit-enfant, frère, sœur ou conjoint ne peut pas devenir son parent
        const rel = await relationsConfirmees(user.numeroH, parent.numeroH);
        if (rel.parentDe || rel.grandParentDe || rel.petitEnfantDe || rel.frereSoeur || rel.conjoint) {
          return res.status(400).json({ success: false, message: `Impossible : cette personne est déjà votre ${rel.parentDe ? 'enfant' : rel.grandParentDe ? 'petit-enfant' : rel.petitEnfantDe ? 'grand-parent' : rel.frereSoeur ? 'frère ou sœur' : 'conjoint(e)'} dans l'arbre.` });
        }
      }
      if (parent && await lienDeclare(user.numeroH, parent.numeroH, true)) {
        return res.status(400).json({ success: false, message: 'Impossible : cette personne est déjà ajoutée à votre famille avec un autre lien (grand-parent, oncle, cousin…).' });
      }
      if (parent && await sontCoParents(user.numeroH, parent.numeroH)) {
        return res.status(400).json({ success: false, message: 'Impossible : vous avez déjà un enfant ensemble dans l\'arbre.' });
      }
      // Un seul père et une seule mère confirmés par personne
      if (parent && await autreParentConfirme(user.numeroH, parentType, parent.numeroH)) {
        return res.status(400).json({ success: false, message: refusDeuxiemeParent(parentType) });
      }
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
      // Parents décédés : personne ne peut confirmer à leur place. Si leur famille
      // a déjà des membres vivants, on n'y entre pas tout seul (sinon n'importe qui
      // lirait l'arbre et les messages d'une autre famille en tapant le NuméroH d'un
      // défunt) : un frère ou une sœur confirme le lien depuis « Mes Parents ».
      const arbreExistant = await FamilyTree.findOne({
        where: {
          [Op.or]: [
            ...(numeroHPere ? [{ numeroHPere: matchNumeroH(numeroHPere) }] : []),
            ...(numeroHMere ? [{ numeroHMere: matchNumeroH(numeroHMere) }] : []),
          ],
          isActive: true
        }
      }) || (numeroHPere && await arbreDuParent(numeroHPere)) || (numeroHMere && await arbreDuParent(numeroHMere)) || null;
      const autresMembres = (arbreExistant?.members || []).filter((n) => n !== user.numeroH);
      if (autresMembres.length > 0) {
        return res.status(409).json({
          success: false,
          code: 'FRATRIE_A_CONFIRMER',
          message: 'Cette famille a déjà des membres. Pour la rejoindre, demandez à un frère ou une sœur de confirmer votre lien : Mes Parents → « Lier frère / sœur ».'
        });
      }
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
        const child = await lirePersonne(conf.childNumeroH, ['numeroH', 'prenom', 'nomFamille', 'dateNaissance', 'photo']);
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

// @route   GET /api/family-tree/mes-demandes-envoyees
// @desc    Mes demandes « Lier père / mère » (et celles de l'inscription) encore en
//          attente de la réponse du parent — pour les voir et pouvoir les annuler
router.get('/mes-demandes-envoyees', async (req, res) => {
  try {
    const me = req.user.numeroH;
    const [demandes, liens] = await Promise.all([
      FamilyTreeConfirmation.findAll({ where: { childNumeroH: me, status: 'pending' }, order: [['created_at', 'DESC']] }),
      ParentChildLink.findAll({ where: { childNumeroH: me, status: 'pending_parent', isActive: true } }),
    ]);
    const vus = new Set();
    const items = [
      ...demandes.map((d) => ({ id: d.id, parentNumeroH: d.parentNumeroH, parentType: d.parentType })),
      ...liens.map((l) => ({ id: l.id, parentNumeroH: l.parentNumeroH, parentType: l.parentType })),
    ].filter((d) => !vus.has(d.parentNumeroH) && vus.add(d.parentNumeroH));
    const parents = new Map((await User.findAll({
      where: { numeroH: items.map((d) => d.parentNumeroH) },
      attributes: ['numeroH', 'prenom', 'nomFamille', 'genre', 'photo'],
    })).map((u) => [u.numeroH, u]));
    res.json({ success: true, demandes: items.map((d) => ({ ...d, parent: parents.get(d.parentNumeroH) || null })) });
  } catch (error) {
    console.error('mes-demandes-envoyees:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   POST /api/family-tree/mes-demandes-envoyees/:id/annuler
// @desc    Annuler sa demande en attente (rien n'est effacé : elle passe « annulée »)
router.post('/mes-demandes-envoyees/:id/annuler', async (req, res) => {
  try {
    const me = req.user.numeroH;
    const { id } = req.params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id || ''))) {
      return res.status(404).json({ success: false, message: 'Demande non trouvée' });
    }
    const demande = await FamilyTreeConfirmation.findOne({ where: { id, childNumeroH: me, status: 'pending' } });
    if (demande) {
      await demande.update({ status: 'cancelled' });
      return res.json({ success: true, message: 'Demande annulée.' });
    }
    const lien = await ParentChildLink.findOne({ where: { id, childNumeroH: me, status: 'pending_parent', isActive: true } });
    if (lien) {
      await lien.update({ isActive: false });
      return res.json({ success: true, message: 'Demande annulée.' });
    }
    res.status(404).json({ success: false, message: 'Demande non trouvée ou déjà traitée.' });
  } catch (error) {
    console.error('annuler demande envoyée:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   POST /api/family-tree/confirm-access/:confirmationId
// @desc    Confirmer l'accès d'un enfant à l'arbre familial
// @access  Authentifié
router.post('/confirm-access/:confirmationId', async (req, res) => {
  try {
    const confirmation = await FamilyTreeConfirmation.findByPk(req.params.confirmationId);
    const { status, body } = await confirmerDemandeArbre(confirmation, req.user);
    res.status(status).json(body);
  } catch (error) {
    console.error('Erreur lors de la confirmation:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la confirmation'
    });
  }
});

/** Le parent confirme la demande d'un enfant (inscription avec son NuméroH ou
 *  bouton « Lier père / mère ») : lien parent-enfant actif + rattachement à l'arbre. */
export async function confirmerDemandeArbre(confirmation, user) {
  if (!confirmation || confirmation.status !== 'pending') {
    return { status: 404, body: { success: false, message: 'Demande non trouvée ou déjà traitée' } };
  }
  if (confirmation.parentNumeroH !== user.numeroH) {
    return { status: 403, body: { success: false, message: 'Vous n\'êtes pas autorisé à confirmer cette demande' } };
  }

  const typeDemande = confirmation.parentType === 'mere' ? 'mere' : 'pere';
  if (await autreParentConfirme(confirmation.childNumeroH, typeDemande, user.numeroH)) {
    return { status: 400, body: { success: false, message: refusDeuxiemeParent(typeDemande, false) } };
  }

  await FamilyTreeConfirmation.confirmAccess(confirmation.childNumeroH, user.numeroH);

  // Créer ou activer le lien parent-enfant pour que la liaison s'applique partout (Mes Parents / Mes Enfants)
  const parentType = (confirmation.parentType === 'mere' ? 'mere' : 'pere');
  const link = await ParentChildLink.findOne({
    where: { parentNumeroH: user.numeroH, childNumeroH: confirmation.childNumeroH, parentType }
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

  // Ajouter l'enfant à l'arbre familial existant (basé sur numeroHPere / numeroHMere)
  // Arbre de ses parents CONFIRMÉS (jamais un parent seulement écrit dans le profil)
  const autre = await autreParentConfirme(confirmation.childNumeroH, parentType === 'mere' ? 'pere' : 'mere');
  const { limitReached } = await addUserToFamilyTree(
    confirmation.childNumeroH,
    parentType === 'pere' ? user.numeroH : autre,
    parentType === 'mere' ? user.numeroH : autre
  );

  return {
    status: 200,
    body: {
      success: true,
      message: limitReached
        ? `Le lien parent-enfant est confirmé, mais cet arbre a déjà atteint la limite de ${MAX_MEMBRES_ARBRE} membres — contactez un administrateur.`
        : 'Accès confirmé avec succès',
      limitReached
    }
  };
}

/** Le parent refuse la demande d'un enfant. */
export async function refuserDemandeArbre(confirmation, user) {
  if (!confirmation || confirmation.status !== 'pending') {
    return { status: 404, body: { success: false, message: 'Demande non trouvée ou déjà traitée' } };
  }
  if (confirmation.parentNumeroH !== user.numeroH) {
    return { status: 403, body: { success: false, message: 'Vous n\'êtes pas autorisé à rejeter cette demande' } };
  }
  confirmation.status = 'rejected';
  confirmation.rejectedAt = new Date();
  await confirmation.save();
  return { status: 200, body: { success: true, message: 'Accès rejeté' } };
}

// @route   POST /api/family-tree/reject-access/:confirmationId
// @desc    Rejeter l'accès d'un enfant à l'arbre familial
// @access  Authentifié
router.post('/reject-access/:confirmationId', async (req, res) => {
  try {
    const confirmation = await FamilyTreeConfirmation.findByPk(req.params.confirmationId);
    const { status, body } = await refuserDemandeArbre(confirmation, req.user);
    res.status(status).json(body);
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
/**
 * Défunt déjà déclaré ? Même prénom + nom, mêmes parents (ou, sans parent connu,
 * même déclarant) et pas deux dates de naissance différentes. Évite qu'une même
 * personne apparaisse plusieurs fois dans l'arbre (déclaration envoyée deux fois).
 */
export async function defuntDejaDeclare(d, declarant) {
  const norm = (v) => String(v || '').trim().toLowerCase();
  const prenom = norm(d.prenom), nom = norm(d.nomFamille);
  if (!prenom || !nom) return null;
  const pere = String(d.numeroHPere || '').trim() || null;
  const mere = String(d.numeroHMere || '').trim() || null;
  const where = {
    isActive: true,
    [Op.and]: [
      sequelize.where(sequelize.fn('lower', sequelize.fn('trim', sequelize.col('prenom'))), prenom),
      sequelize.where(sequelize.fn('lower', sequelize.fn('trim', sequelize.col('nomFamille'))), nom),
    ],
  };
  if (pere || mere) {
    where.numeroHPere = pere;
    where.numeroHMere = mere;
  } else {
    where.createdBy = declarant;
    where.numeroHPere = null;
    where.numeroHMere = null;
  }
  const trouves = await DeceasedMember.findAll({ where, limit: 5 });
  const naissance = String(d.dateNaissance || '').slice(0, 10);
  return trouves.find((t) => {
    const autre = String(t.dateNaissance || '').slice(0, 10);
    return !naissance || !autre || naissance === autre;
  }) || null;
}

router.post('/add-deceased', async (req, res) => {
  try {
    const user = req.user;
    // Champs gérés par le serveur : jamais repris du téléphone
    // eslint-disable-next-line no-unused-vars
    const { numeroHD: _ignored, id: _id, createdBy: _c, isActive: _a, createdAt: _ca, updatedAt: _ua, ...deceasedData } = req.body;
    if (!String(deceasedData.prenom || '').trim() || !String(deceasedData.nomFamille || '').trim()) {
      return res.status(400).json({ success: false, message: 'Le prénom et le nom de famille du défunt sont obligatoires.' });
    }
    if (!String(deceasedData.genre || '').trim()) {
      return res.status(400).json({ success: false, message: 'Le genre du défunt est obligatoire.' });
    }

    const deja = await defuntDejaDeclare(deceasedData, user.numeroH);
    if (deja) {
      return res.status(409).json({ success: false, message: `Ce défunt est déjà dans l'arbre (${deja.numeroHD}).`, numeroHD: deja.numeroHD });
    }

    // Générer automatiquement le numeroHD unique (DM0001, DM0002, …)
    const numeroHD = await genererNumeroHD();

    const deceased = await DeceasedMember.create({
      ...deceasedData,
      numeroHD,
      createdBy: user.numeroH
    });

    await addDeceasedToFamilyTree(deceased.numeroHD, deceased.numeroHPere, deceased.numeroHMere, user.numeroH);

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
function estAdminFamille(u) {
  return u?.role === 'admin' || u?.role === 'super-admin' || !!u?.isMasterAdmin || !!u?.canViewAll;
}

/** Qui peut lire la fiche d'un défunt : l'admin, la personne qui l'a déclaré, les
 *  membres d'un arbre qui le contient, et la famille de sang de son compte, de ses
 *  parents ou de son déclarant. Personne d'une autre famille. */
async function peutVoirDefunt(user, d) {
  if (estAdminFamille(user)) return true;
  const moi = user.numeroH;
  if (d.createdBy === moi) return true;
  const arbres = await arbresDe(moi);
  if (arbres.some((a) => (a.deceasedMembers || []).includes(d.numeroHD))) return true;
  const famille = await membresDeMaFamille(moi, arbres);
  const proches = [d.additionalInfo?.numeroHCompte, d.numeroHPere, d.numeroHMere, d.createdBy, d.numeroHD].filter(Boolean);
  return proches.some((n) => famille.has(n));
}

router.get('/deceased/:numeroHD', async (req, res) => {
  try {
    const deceased = await DeceasedMember.findOne({
      where: { numeroHD: req.params.numeroHD }
    });
    if (!deceased) {
      return res.status(404).json({ success: false, message: 'Défunt introuvable.' });
    }
    // Fiche d'un défunt : réservée à sa famille (chaque famille est à part)
    if (!(await peutVoirDefunt(req.user, deceased))) {
      return res.status(403).json({ success: false, message: 'Ces informations sont réservées à la famille.' });
    }
    res.json({ success: true, deceased });
  } catch (err) {
    console.error('family-tree/deceased/:numeroHD:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ========== SIGNALEMENT DE DÉCÈS ==========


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
    // Pas d'arbre serveur (personne qui n'a jamais ouvert sa page Arbre) : la
    // famille proche confirmée peut quand même signaler le décès
    const proche = await estProcheConfirme(reporter.numeroH, memberNumeroH);
    if (!tree && !proche) {
      return res.status(404).json({ success: false, message: 'Ce membre n\'est dans aucun arbre actif.' });
    }

    const isAdmin = reporter.role === 'admin' || reporter.role === 'super-admin' || reporter.isMasterAdmin
      || MASTER_ADMIN_NUMEROS.includes(reporter.numeroH);
    const isInSameTree = (tree && ((tree.members || []).includes(reporter.numeroH)
      || tree.chefFamille1 === reporter.numeroH
      || tree.chefFamille2 === reporter.numeroH))
      // Famille proche par un lien confirmé : un enfant signale le décès de son
      // père, un petit-enfant celui de son grand-père (ils ne sont pas dans le
      // même groupe d'arbre, qui ne réunit que des frères et sœurs).
      || proche;

    if (!isAdmin && !isInSameTree) {
      return res.status(403).json({ success: false, message: 'Vous devez être membre de la même famille pour signaler un décès.' });
    }

    // Membre de la famille (non admin) : le signalement reste EN ATTENTE.
    // Le compte n'est jamais fermé sur la seule parole d'un membre : il est
    // enregistré en base, et un administrateur le confirme ou le rejette
    // depuis son espace (onglet « Décès signalés »).
    if (!isAdmin) {
      await ensureSignalementsDeces();
      const [deja] = await sequelize.query(
        `SELECT id FROM signalements_deces WHERE membre_numero_h = :m AND status = 'pending' LIMIT 1`,
        { replacements: { m: membre.numeroH }, type: QueryTypes.SELECT }
      );
      const nomMembre = `${membre.prenom || ''} ${membre.nomFamille || ''}`.trim() || membre.numeroH;
      if (deja) {
        return res.status(202).json({
          success: true,
          pending: true,
          message: `Le décès de ${nomMembre} est déjà signalé. Un administrateur doit le confirmer.`
        });
      }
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
      await sequelize.query(
        `INSERT INTO signalements_deces (membre_numero_h, reporter_numero_h, date_deces, annee_deces, cause_deces)
         VALUES (:m, :r, :d, :a, :c)`,
        {
          replacements: {
            m: membre.numeroH,
            r: reporter.numeroH,
            d: dateDeces || null,
            a: anneeDeces ? parseInt(anneeDeces, 10) || null : null,
            c: causeDeces ? String(causeDeces).slice(0, 500) : null
          },
          type: QueryTypes.INSERT
        }
      );
      await Promise.all(destinataires.map(numeroH => Notification.createNotification({
        recipientNumeroH: numeroH,
        type: 'death_report',
        title: 'Signalement de décès à confirmer',
        message: `${nomReporter} (${reporter.numeroH}) signale le décès de ${nomMembre} (${membre.numeroH})${details ? ` — ${details}` : ''}. À confirmer dans l'espace admin, onglet « Décès signalés ».`,
        relatedId: null // related_id est un UUID : le NuméroH du membre figure dans le message
      })));
      return res.status(202).json({
        success: true,
        pending: true,
        message: `Le signalement du décès de ${nomMembre} a été transmis. Un administrateur doit le confirmer avant la fermeture du compte.`
      });
    }

    const { numeroHD, nomComplet } = await enregistrerDeces(membre, { dateDeces, anneeDeces, causeDeces }, reporter.numeroH);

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

/** Signalements de décès faits par la famille, en attente d'un administrateur. */
let signalementsPrets = null;
function ensureSignalementsDeces() {
  if (!signalementsPrets) {
    signalementsPrets = sequelize.query(`
      CREATE TABLE IF NOT EXISTS signalements_deces (
        id SERIAL PRIMARY KEY,
        membre_numero_h VARCHAR(255) NOT NULL,
        reporter_numero_h VARCHAR(255) NOT NULL,
        date_deces DATE,
        annee_deces INTEGER,
        cause_deces TEXT,
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        traite_par VARCHAR(255),
        motif_rejet TEXT,
        numero_hd VARCHAR(50),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        traite_le TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS idx_signalements_deces_status ON signalements_deces (status);
    `).catch((e) => { signalementsPrets = null; throw e; });
  }
  return signalementsPrets;
}

const estAdminDeces = (u) => u.role === 'admin' || u.role === 'super-admin' || u.isMasterAdmin
  || MASTER_ADMIN_NUMEROS.includes(u.numeroH);

/** Ferme le compte d'une personne décédée et la range parmi les défunts de
 *  TOUS ses arbres (elle peut être dans l'arbre de ses parents et dans celui
 *  de sa fratrie). Rien n'est effacé : le compte passe « défunt ». */
async function enregistrerDeces(membre, { dateDeces, anneeDeces, causeDeces }, auteur) {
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
    createdBy: auteur
  });

  await membre.update({ type: 'defunt', isActive: false });

  const arbres = await FamilyTree.findAll({
    where: { members: { [Op.contains]: [membre.numeroH] }, isActive: true }
  });
  for (const tree of arbres) {
    const updatedMembers = (tree.members || []).filter(m => m !== membre.numeroH);
    const updatedDeceased = [...(tree.deceasedMembers || [])];
    if (!updatedDeceased.includes(numeroHD)) updatedDeceased.push(numeroHD);
    await tree.update({ members: updatedMembers, deceasedMembers: updatedDeceased });
  }

  const nomComplet = `${membre.prenom || ''} ${membre.nomFamille || ''}`.trim();
  try {
    const io = getIO();
    // Seulement sa famille (avant : un salon « nom de famille » où se mélangeaient les homonymes)
    if (io) {
      const famille = await membresDeMaFamille(membre.numeroH);
      famille.delete(membre.numeroH);
      io.to(salonsPersonnes(famille)).emit('member-deceased', { numeroHD, nom: nomComplet });
    }
  } catch { /* non bloquant */ }
  return { numeroHD, nomComplet };
}

// @route   GET /api/family-tree/signalements-deces?status=pending
// @desc    Signalements de décès à traiter (administrateurs)
router.get('/signalements-deces', async (req, res) => {
  try {
    if (!estAdminDeces(req.user)) return res.status(403).json({ success: false, message: 'Réservé aux administrateurs.' });
    await ensureSignalementsDeces();
    const status = ['pending', 'confirmed', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
    const rows = await sequelize.query(
      `SELECT s.*, m.prenom AS m_prenom, m.nom_famille AS m_nom, m.photo AS m_photo, m.type AS m_type,
              r.prenom AS r_prenom, r.nom_famille AS r_nom
         FROM signalements_deces s
         LEFT JOIN users m ON m.numero_h = s.membre_numero_h
         LEFT JOIN users r ON r.numero_h = s.reporter_numero_h
        WHERE s.status = :status
        ORDER BY s.created_at DESC
        LIMIT 200`,
      { replacements: { status }, type: QueryTypes.SELECT }
    );
    res.json({
      success: true,
      signalements: rows.map((r) => ({
        id: r.id,
        status: r.status,
        createdAt: r.created_at,
        traiteLe: r.traite_le,
        dateDeces: r.date_deces,
        anneeDeces: r.annee_deces,
        causeDeces: r.cause_deces,
        motifRejet: r.motif_rejet,
        numeroHD: r.numero_hd,
        membre: { numeroH: r.membre_numero_h, prenom: r.m_prenom, nomFamille: r.m_nom, photo: r.m_photo, type: r.m_type },
        reporter: { numeroH: r.reporter_numero_h, prenom: r.r_prenom, nomFamille: r.r_nom }
      }))
    });
  } catch (err) {
    console.error('signalements-deces GET:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

async function traiterSignalement(req, res, decision) {
  try {
    if (!estAdminDeces(req.user)) return res.status(403).json({ success: false, message: 'Réservé aux administrateurs.' });
    await ensureSignalementsDeces();
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ success: false, message: 'Signalement invalide.' });
    const [sig] = await sequelize.query(
      `SELECT * FROM signalements_deces WHERE id = :id AND status = 'pending'`,
      { replacements: { id }, type: QueryTypes.SELECT }
    );
    if (!sig) return res.status(404).json({ success: false, message: 'Signalement introuvable ou déjà traité.' });

    const membre = await User.findOne({ where: { numeroH: sig.membre_numero_h } });
    const nomMembre = membre ? (`${membre.prenom || ''} ${membre.nomFamille || ''}`.trim() || membre.numeroH) : sig.membre_numero_h;
    let numeroHD = null;
    if (decision === 'confirmed') {
      if (!membre || membre.type !== 'vivant' || !membre.isActive) {
        return res.status(409).json({ success: false, message: 'Ce compte est déjà fermé ou n\'existe plus.' });
      }
      ({ numeroHD } = await enregistrerDeces(membre, {
        dateDeces: sig.date_deces, anneeDeces: sig.annee_deces, causeDeces: sig.cause_deces
      }, sig.reporter_numero_h));
    }
    const motif = decision === 'rejected' && req.body?.motif ? String(req.body.motif).trim().slice(0, 500) : null;
    // Ce signalement et les autres signalements du même membre en attente
    await sequelize.query(
      `UPDATE signalements_deces
          SET status = :decision, traite_par = :admin, traite_le = NOW(), numero_hd = :hd,
              motif_rejet = CASE WHEN id = :id THEN :motif ELSE motif_rejet END
        WHERE status = 'pending' AND (id = :id OR (:decision = 'confirmed' AND membre_numero_h = :m))`,
      { replacements: { decision, admin: req.user.numeroH, hd: numeroHD, id, motif, m: sig.membre_numero_h }, type: QueryTypes.UPDATE }
    );
    try {
      await Notification.createNotification({
        recipientNumeroH: sig.reporter_numero_h,
        type: 'death_report_result',
        title: decision === 'confirmed' ? 'Décès confirmé' : 'Signalement de décès non retenu',
        message: decision === 'confirmed'
          ? `Le décès de ${nomMembre} a été confirmé par un administrateur. Il apparaît désormais parmi les défunts de l'arbre.`
          : `Le signalement du décès de ${nomMembre} n'a pas été retenu par un administrateur.${motif ? ` Motif : ${motif}` : ''}`,
        relatedId: null
      });
    } catch { /* non bloquant */ }
    res.json({
      success: true,
      numeroHD,
      message: decision === 'confirmed'
        ? `Décès de ${nomMembre} confirmé (${numeroHD}).`
        : `Signalement concernant ${nomMembre} rejeté.`
    });
  } catch (err) {
    console.error('signalements-deces traiter:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
}

router.post('/signalements-deces/:id/confirmer', (req, res) => traiterSignalement(req, res, 'confirmed'));
router.post('/signalements-deces/:id/rejeter', (req, res) => traiterSignalement(req, res, 'rejected'));

// ========== MESSAGERIE FAMILIALE  ==========

async function diffuserMessageFamille(user, msgData, message, groupe = null) {
  try {
    // Groupe de sa famille, ou (groupe.conjoint) celui de la famille de son conjoint
    const ancre = groupe?.conjoint || user.numeroH;
    const arbres = await arbresDe(ancre);
    const membres = groupe?.membres ? new Set(groupe.membres) : await membresDeMaFamille(ancre, arbres);
    membres.add(user.numeroH);
    const io = getIO();
    // Salons de ses arbres + salon personnel de chaque membre de la famille.
    // Socket.IO n'envoie qu'une fois à chaque téléphone, même s'il est dans plusieurs salons.
    if (io) io.to([...salonsFamille(arbres), ...salonsPersonnes(membres)]).emit('family-message', msgData);
    membres.delete(user.numeroH);
    await notifierNouveauMessage({ destinataires: [...membres], expediteur: user, convKey: 'family:', message, groupe: groupe?.titre || 'Ma famille' });
  } catch (e) {
    console.error('Diffusion message famille:', e.message);
  }
}

/** Messages écrits par un conjoint dans le groupe de la famille de l'autre. */
let groupesPrets = null;
function ensureGroupesMessages() {
  if (!groupesPrets) {
    groupesPrets = sequelize.query(`
      CREATE TABLE IF NOT EXISTS messages_famille_groupe (
        message_id UUID PRIMARY KEY,
        pour_famille_de VARCHAR(255) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_messages_famille_groupe_pour ON messages_famille_groupe (pour_famille_de);
    `).catch((e) => { groupesPrets = null; throw e; });
  }
  return groupesPrets;
}

/** Groupe de messages demandé : sa famille, ou (?conjoint= / conjoint) celle de
 *  son conjoint — seulement après un an de couple, jamais une fois séparés. */
async function groupeDemande(user, conjoint) {
  if (!conjoint || conjoint === user.numeroH) {
    return { conjoint: null, membres: await membresDeMaFamille(user.numeroH), titre: 'Ma famille' };
  }
  const { niveau, lien } = await accesFamilleConjoint(user.numeroH, conjoint);
  if (niveau === 'complet') {
    const c = await User.findOne({ where: { numeroH: conjoint }, attributes: ['prenom'] });
    return { conjoint, membres: await membresDeMaFamille(conjoint), titre: `Famille de ${c?.prenom || 'mon conjoint'}` };
  }
  const message = niveau === 'visite'
    ? `Le groupe de sa famille s'ouvre après un an de couple (dans ${JOURS_ACCES_COMPLET_CONJOINT - lien.jours} jour(s)).`
    : niveau === 'bloque' ? 'Vous êtes séparés : l\'accès à sa famille est bloqué.' : 'Aucun lien de couple avec cette personne.';
  const err = new Error(message);
  err.status = 403;
  throw err;
}

/** Condition SQL : les messages du groupe d'une famille (ses membres), sans ceux
 *  qu'ils ont écrits chez la famille d'un conjoint, avec ceux qu'un conjoint a
 *  écrits chez eux. */
function conditionGroupe(membres) {
  const liste = [...membres].map((n) => sequelize.escape(n)).join(', ') || "''";
  return sequelize.literal(`(("FamilyTreeMessage"."numero_h" IN (${liste})
      AND "FamilyTreeMessage"."id" NOT IN (SELECT message_id FROM messages_famille_groupe))
    OR "FamilyTreeMessage"."id" IN (SELECT message_id FROM messages_famille_groupe WHERE pour_famille_de IN (${liste})))`);
}

/** Ses groupes de messages : sa famille, et celle de chaque conjoint. */
export async function groupesDeMessages(user) {
  const moi = user.numeroH;
  const liens = await CoupleLink.findAll({
    where: { [Op.or]: [{ husbandNumeroH: moi }, { wifeNumeroH: moi }], status: 'active', isActive: true, isArchived: false }
  });
  const groupes = [{ conjoint: null, titre: 'Ma famille', ouvert: true }];
  for (const l of liens) {
    const autre = l.husbandNumeroH === moi ? l.wifeNumeroH : l.husbandNumeroH;
    if (!autre) continue;
    const { niveau, lien } = await accesFamilleConjoint(moi, autre);
    const c = await User.findOne({ where: { numeroH: autre }, attributes: ['prenom', 'nomFamille'] });
    groupes.push({
      conjoint: autre,
      titre: `Famille de ${c?.prenom || 'mon conjoint'}`,
      ouvert: niveau === 'complet',
      joursRestants: niveau === 'visite' ? JOURS_ACCES_COMPLET_CONJOINT - lien.jours : 0
    });
  }
  return groupes;
}

/** Écrit dans le groupe de sa famille (ou de celle de son conjoint) et prévient ses membres. */
export async function ecrireAuGroupeFamille(user, { content, messageType = 'text', mediaUrl = null, category = 'information' }, conjoint = null) {
  await ensureGroupesMessages();
  const groupe = await groupeDemande(user, conjoint);
  const familyName = user.nomFamille || user.familyName;
  const message = await FamilyTreeMessage.create({ familyName, numeroH: user.numeroH, messageType, content, mediaUrl, category });
  if (groupe.conjoint) {
    await sequelize.query(`INSERT INTO messages_famille_groupe (message_id, pour_famille_de) VALUES (:id, :pour)`,
      { replacements: { id: message.id, pour: groupe.conjoint }, type: QueryTypes.INSERT });
  }
  const msgData = { ...message.toJSON(), authorName: `${user.prenom} ${user.nomFamille}`, familyName, groupeConjoint: groupe.conjoint };
  // Temps réel et notifications : seulement les membres du groupe
  diffuserMessageFamille(user, msgData, message, groupe);
  return msgData;
}

// @route   GET /api/family-tree/mes-groupes
// @desc    Groupes de messages de la personne : sa famille, et celle de chaque
//          conjoint (ouvert après un an de couple, bloqué une fois séparés)
router.get('/mes-groupes', async (req, res) => {
  try {
    res.json({ success: true, groupes: await groupesDeMessages(req.user) });
  } catch (error) {
    console.error('mes-groupes:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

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
    // La messagerie suit l'arbre, pas le nom de famille : on lit les messages
    // écrits par les membres de SON arbre (parents, frères, oncles, cousins…),
    // quel que soit leur nom (une fille Sow lit la famille Diallo de sa mère).
    // Jamais ceux d'un homonyme sans lien. L'admin qui modère garde la vue par nom.
    const where = { isActive: true };
    let groupe = null;
    if (isAdmin && requestedFamilyName) {
      where.familyName = familyName;
    } else {
      await ensureGroupesMessages();
      try {
        groupe = await groupeDemande(user, req.query.conjoint ? String(req.query.conjoint) : null);
      } catch (e) {
        return res.status(e.status || 500).json({ success: false, message: e.message });
      }
      where[Op.and] = [conditionGroupe(groupe.membres)];
    }
    const messages = await FamilyTreeMessage.findAll({ where, order: [['created_at', 'DESC']], limit: lim, offset: dec });

    // Auteurs lus en une seule requête (avant : une requête par message)
    const auteurs = new Map((await User.findAll({
      where: { numeroH: { [Op.in]: [...new Set(messages.map((m) => m.numeroH))] } },
      attributes: ['numeroH', 'prenom', 'nomFamille', 'photo', 'treeVisibility'],
    })).map((a) => [a.numeroH, a]));
    const messagesWithAuthors = messages.map((msg) => {
      const author = auteurs.get(msg.numeroH);
      return {
        ...msg.toJSON(),
        authorName: author ? `${author.prenom} ${author.nomFamille}` : 'Membre de la famille'
      };
    });

    res.json({
      success: true,
      familyName,
      // Photo de chaque auteur, une seule fois (jamais répétée à chaque message)
      photos: Object.fromEntries([...auteurs.values()].map((a) => [a.numeroH, photoVisible(a)])),
      groupe: groupe ? { conjoint: groupe.conjoint, titre: groupe.titre } : null,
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

    let msgData;
    try {
      msgData = await ecrireAuGroupeFamille(user, {
        content: String(content || '').trim(), messageType: messageType || 'text', mediaUrl: mediaUrl || null, category: category || 'information'
      }, req.body.conjoint ? String(req.body.conjoint) : null);
    } catch (e) {
      if (!e.status) throw e;
      return res.status(e.status).json({ success: false, message: e.message });
    }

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

    await ensureGroupesMessages();
    let groupe;
    try {
      groupe = await groupeDemande(user, req.body.conjoint ? String(req.body.conjoint) : null);
    } catch (e) {
      return res.status(e.status || 500).json({ success: false, message: e.message });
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
    if (groupe.conjoint) {
      await sequelize.query(`INSERT INTO messages_famille_groupe (message_id, pour_famille_de) VALUES (:id, :pour)`,
        { replacements: { id: message.id, pour: groupe.conjoint }, type: QueryTypes.INSERT });
    }

    const msgData = {
      ...message.toJSON(),
      authorName: `${user.prenom} ${user.nomFamille}`,
      familyName,
      groupeConjoint: groupe.conjoint
    };

    // Temps réel et notifications : seulement les membres du groupe
    diffuserMessageFamille(user, msgData, message, groupe);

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
/** Frère / sœur confirmé(e) : celui des deux qui est seul dans son arbre rejoint
 *  l'arbre de l'autre (parents décédés ou inconnus : c'est la fratrie qui confirme). */
export async function rejoindreArbreFratrie(a, b) {
  const arbreDe = (n) => FamilyTree.findOne({ where: { members: { [Op.contains]: [n] }, isActive: true } });
  const [ta, tb] = await Promise.all([arbreDe(a), arbreDe(b)]);
  if (ta && tb && ta.id === tb.id) return;
  // « Seul » : arbre à soi uniquement, sans défunt rangé dedans, et sans parents
  // différents de l'autre arbre (on ne quitte jamais l'arbre de ses vrais parents).
  const memesParents = (t, autre) => !t || !autre
    || ((!t.numeroHPere || t.numeroHPere === autre.numeroHPere) && (!t.numeroHMere || t.numeroHMere === autre.numeroHMere));
  const seul = (t, n, autre) => !t || ((t.members || []).every((m) => m === n)
    && !(t.deceasedMembers || []).length && memesParents(t, autre));
  let [qui, cible] = [null, null];
  const peuple = (t, n) => t && (t.members || []).some((m) => m !== n);
  if (peuple(tb, b) && seul(ta, a, tb)) [qui, cible] = [a, tb];
  else if (peuple(ta, a) && seul(tb, b, ta)) [qui, cible] = [b, ta];
  else if (ta && seul(tb, b, ta)) [qui, cible] = [b, ta];
  else if (tb && seul(ta, a, tb)) [qui, cible] = [a, tb];
  if (!qui) return; // deux arbres déjà peuplés : on ne fusionne pas deux familles
  const members = [...(cible.members || [])];
  if (members.length >= MAX_MEMBRES_ARBRE) return;
  members.push(qui);
  await cible.update({ members });
  await assignFamilyCodeIfNeeded(cible, members);
  // L'ancien arbre de la personne reste tel quel : on ne supprime jamais les données de quelqu'un.
}

/** Après le retrait d'un lien (frère/sœur, parent/enfant) : une personne qui
 *  n'a plus AUCUN lien avec un arbre n'en fait plus partie (sinon elle voyait
 *  encore la famille et ses messages). Elle garde toujours son propre arbre et
 *  tout ce qu'elle a fait : seule sa place dans l'arbre de l'autre famille
 *  est retirée (son propre arbre est recréé à sa prochaine visite s'il le faut).
 *  Une personne placée par les parents de son profil (avant les liens
 *  confirmés) ou qui a créé l'arbre y reste. */
export async function quitterArbresSansLien(numeros) {
  for (const n of [...new Set(numeros.filter(Boolean))]) {
    const arbres = await FamilyTree.findAll({ where: { members: { [Op.contains]: [n] }, isActive: true } });
    const personne = await User.findOne({ where: { numeroH: n }, attributes: ['numeroH', 'numeroHPere', 'numeroHMere'] });
    for (const t of arbres) {
      if (t.rootMember === n) continue;
      const autres = (t.members || []).filter((m) => m !== n);
      const parentsArbre = [t.numeroHPere, t.numeroHMere].filter(Boolean);
      const memeN = (a, b) => normalizeNumeroH(a) && normalizeNumeroH(a) === normalizeNumeroH(b);
      if (personne && parentsArbre.some((p) => memeN(p, personne.numeroHPere) || memeN(p, personne.numeroHMere))) continue;
      // Lien parent/enfant confirmé avec un parent de l'arbre ou un membre (dans
      // un arbre de lignée, les parents et enfants sont membres)
      const proches = [...parentsArbre, ...autres];
      const parentConfirme = proches.length && await ParentChildLink.findOne({
        where: {
          [Op.or]: [
            { childNumeroH: n, parentNumeroH: { [Op.in]: proches } },
            { parentNumeroH: n, childNumeroH: { [Op.in]: autres.length ? autres : ['-'] } }
          ],
          status: 'active', isActive: true
        }
      });
      if (parentConfirme) continue;
      const [fratrie] = autres.length ? await sequelize.query(
        `SELECT 1 FROM sibling_links
          WHERE is_active = true AND status = 'active'
            AND ((numero_h1 = :n AND numero_h2 IN (:autres)) OR (numero_h2 = :n AND numero_h1 IN (:autres)))
          LIMIT 1`,
        { replacements: { n, autres }, type: QueryTypes.SELECT }
      ) : [];
      if (fratrie) continue;
      const parentCommun = autres.length && await sequelize.query(
        `SELECT 1 FROM parent_child_links a
           JOIN parent_child_links b ON b.parent_numero_h = a.parent_numero_h
          WHERE a.child_numero_h = :n AND b.child_numero_h IN (:autres)
            AND a.status = 'active' AND a.is_active = true AND b.status = 'active' AND b.is_active = true
          LIMIT 1`,
        { replacements: { n, autres }, type: QueryTypes.SELECT }
      );
      if (parentCommun && parentCommun.length) continue;
      await t.update({ members: autres });
    }
  }
}

export async function addUserToFamilyTree(numeroH, numeroHPereRaw, numeroHMereRaw) {
  const numeroHPere = normalizeNumeroH(numeroHPereRaw);
  const numeroHMere = normalizeNumeroH(numeroHMereRaw);
  const perePattern = matchNumeroH(numeroHPere);
  const merePattern = matchNumeroH(numeroHMere);

  // Une famille est UN arbre qui continue : l'enfant entre dans l'arbre de son
  // père (sinon de sa mère). Un parent seulement tapé (pas confirmé, ex. défunt)
  // n'ouvre jamais un arbre qui a déjà des membres vivants : un frère ou une sœur
  // confirme alors le lien (chaque famille reste à part).
  // L'enfant est membre de l'arbre de son père ET de celui de sa mère ; son
  // arbre principal (caisse, page Arbre) reste celui de son père.
  let premier = null;
  for (const [type, parent] of [['pere', numeroHPere], ['mere', numeroHMere]]) {
    if (!parent) continue;
    const confirme = await ParentChildLink.findOne({
      where: { childNumeroH: numeroH, parentNumeroH: matchNumeroH(parent), parentType: type, status: 'active', isActive: true }
    });
    if (!confirme && await User.findOne({ where: { numeroH: matchNumeroH(parent), type: 'vivant', isActive: true } })) continue;
    const arbre = await arbreDuParent(parent);
    if (!arbre) continue;
    if (!confirme && (arbre.members || []).some((m) => m !== numeroH)) continue;
    if (premier && premier.tree.id === arbre.id) continue;
    const res = await entrerDansArbre(arbre, numeroH);
    if (!premier) premier = res;
  }
  if (premier) return premier;

  // Trouver ou créer l'arbre
  // Sans aucun parent, jamais l'arbre « sans parents » d'une autre personne
  let tree = await FamilyTree.findOne({
    where: {
      [Op.or]: [
        ...(perePattern || merePattern ? [{ numeroHPere: perePattern || null, numeroHMere: merePattern || null }] : []),
        { members: { [Op.contains]: [numeroH] } }
      ],
      isActive: true
    }
  });

  if (!tree && (perePattern || merePattern)) {
    // Chercher un arbre existant avec les mêmes parents — jamais sur un parent
    // vide (sinon : le premier arbre « sans parents » venu, d'une autre famille)
    tree = await FamilyTree.findOne({
      where: {
        [Op.or]: [
          ...(perePattern ? [{ numeroHPere: perePattern, numeroHMere: merePattern || null }, { numeroHPere: perePattern, numeroHMere: null }] : []),
          ...(merePattern ? [{ numeroHPere: perePattern || null, numeroHMere: merePattern }, { numeroHPere: null, numeroHMere: merePattern }] : []),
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

  // S = prochain numéro global parmi TOUS les arbres certifiés. Le code est
  // unique en base : si deux familles le reçoivent au même instant, la seconde
  // prend simplement le numéro suivant (jamais deux familles avec le même code).
  for (let essai = 0; essai < 5; essai++) {
    const maxBlood = await FamilyTree.max('bloodNumber') || 0;
    const nextBlood = maxBlood + 1 + essai;
    const code = `F${familyIndex}S${nextBlood}`;
    try {
      await tree.update({ familyCode: code, bloodNumber: nextBlood, familyName });
      return;
    } catch (err) {
      if (err?.name !== 'SequelizeUniqueConstraintError') throw err;
    }
  }
}

// Fonction pour ajouter un décédé à l'arbre familial
/** Range un défunt déclaré dans l'arbre de SES parents — seulement si ces parents
 *  sont de la famille de la personne qui le déclare (ou des défunts qu'elle a
 *  déclarés / de ses arbres). Sinon il reste dans l'arbre de la personne qui l'a
 *  déclaré, sans jamais entrer dans celui d'une autre famille. Sans parent connu,
 *  il n'entre dans aucun autre arbre (avant : le premier arbre « sans parents »
 *  venu, souvent celui d'une autre famille). */
export async function addDeceasedToFamilyTree(numeroHD, numeroHPereRaw, numeroHMereRaw, declarant = null) {
  const numeroHPere = normalizeNumeroH(numeroHPereRaw);
  const numeroHMere = normalizeNumeroH(numeroHMereRaw);
  const perePattern = matchNumeroH(numeroHPere);
  const merePattern = matchNumeroH(numeroHMere);
  if (!perePattern && !merePattern) return null;

  if (declarant) {
    const arbres = await arbresDe(declarant);
    const famille = await membresDeMaFamille(declarant, arbres);
    const mesDefunts = new Set(arbres.flatMap((a) => a.deceasedMembers || []));
    for (const d of await DeceasedMember.findAll({ where: { createdBy: declarant }, attributes: ['numeroHD'] })) mesDefunts.add(d.numeroHD);
    const connu = (n) => !n || famille.has(n) || mesDefunts.has(n);
    if (!connu(numeroHPere) || !connu(numeroHMere)) return null;
  }

  // Arbre des enfants de ces parents (jamais sur un parent vide) : d'abord celui
  // des mêmes père ET mère, puis celui du parent indiqué (un seul parent connu :
  // le défunt rejoint ses frères et sœurs de ce parent), le plus peuplé d'abord.
  const candidats = await FamilyTree.findAll({
    where: {
      [Op.or]: [
        ...(perePattern ? [{ numeroHPere: perePattern }] : []),
        ...(merePattern ? [{ numeroHMere: merePattern }] : []),
      ],
      isActive: true
    }
  });
  const meme = (a, b) => !!a && !!b && String(a).trim().toUpperCase() === String(b).trim().toUpperCase();
  const score = (t) => {
    const p = perePattern && meme(t.numeroHPere, numeroHPere);
    const m = merePattern && meme(t.numeroHMere, numeroHMere);
    if (perePattern && merePattern) return p && m ? 3 : (p && !t.numeroHMere) || (m && !t.numeroHPere) ? 2 : 0;
    return p || m ? 2 : 0;
  };
  let tree = candidats
    .filter((t) => score(t) > 0)
    .sort((a, b) => score(b) - score(a) || (b.members || []).length - (a.members || []).length)[0] || null;
  // Familles d'un seul arbre : les enfants d'un parent sont dans l'arbre de ce
  // parent (sa lignée) — le défunt y rejoint ses frères et sœurs
  if (!tree) {
    for (const parent of [numeroHPere, numeroHMere]) {
      if (!parent) continue;
      tree = await arbreDuParent(parent);
      if (tree) break;
    }
  }

  if (tree) {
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

    // Autorisation : la personne elle-même ou un administrateur. Un parent ne
    // retire pas son enfant de l'arbre d'une famille (il peut être aussi dans
    // l'arbre de son autre parent ou de sa fratrie).
    if (!isSelf && !estAdminDeces(user)) {
      return res.status(403).json({
        success: false,
        message: 'Seul le membre lui-même peut se retirer de l\'arbre.'
      });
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

    // Couple confirmé : on visite l'arbre et la galerie de sa famille dès le
    // début ; après un an, on a aussi son groupe de messages. Séparés : la
    // personne reste dans l'arbre, mais tout accès à sa famille est bloqué.
    const { niveau, lien } = await accesFamilleConjoint(user.numeroH, spouseNumeroH);
    if (!niveau) {
      return res.status(403).json({ success: false, message: 'Aucun lien de couple avec cette personne.' });
    }
    if (niveau === 'bloque') {
      return res.status(403).json({ success: false, code: 'SEPARES', message: 'Vous êtes séparés : l\'accès à sa famille est bloqué.' });
    }
    const unionDays = lien.jours;
    const fullAccess = niveau === 'complet';

    const arbresConjoint = await FamilyTree.findAll({
      where: {
        [Op.or]: [
          { rootMember: spouseNumeroH },
          { members: { [Op.contains]: [spouseNumeroH] } }
        ],
        isActive: true
      }
    });
    const spouseTree = await arbrePrincipal(spouseNumeroH)
      || arbresConjoint.sort((x, y) => (y.members || []).length - (x.members || []).length)[0] || null;

    if (!spouseTree) {
      return res.status(404).json({ success: false, message: 'Arbre du conjoint non trouvé.' });
    }

    const members = await getTreeMembers(spouseTree);
    const deceasedMembers = await getTreeDeceasedMembers(spouseTree);
    res.json({
      success: true,
      // « visit » : l'arbre, ses membres et sa galerie ; « full » (après un an) :
      // en plus le groupe de messages de sa famille
      accessLevel: fullAccess ? 'full' : 'visit',
      unionDays,
      daysUntilFullAccess: fullAccess ? 0 : JOURS_ACCES_COMPLET_CONJOINT - unionDays,
      tree: {
        id: spouseTree.id,
        rootMember: spouseTree.rootMember,
        members,
        deceasedMembers,
        memberCount: members.length,
        // Code de sang : seulement après un an, et si l'arbre est activé
        familyCode: fullAccess && spouseTree.arbreActive ? (spouseTree.familyCode || null) : null,
        familyName: spouseTree.familyName || null
      }
    });
  } catch (error) {
    console.error('Erreur spouse-tree:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// @route   GET /api/family-tree/arbre-de/:numeroH
// @desc    Arbre de la famille d'un parent (ex. : l'enfant ouvre l'arbre de sa
//          mère depuis sa case). Seulement si l'on est membre de cet arbre.
router.get('/arbre-de/:numeroH', async (req, res) => {
  try {
    const moi = req.user.numeroH;
    const cible = String(req.params.numeroH || '').trim();
    const arbres = await FamilyTree.findAll({ where: { members: { [Op.contains]: [cible] }, isActive: true } });
    const principal = await arbrePrincipal(cible);
    const candidats = principal ? [principal, ...arbres.filter((a) => a.id !== principal.id)] : arbres;
    // Membre de cet arbre, ou enfant confirmé de cette personne (arbres faits
    // avant « une famille = un arbre » : l'enfant n'y est pas encore membre)
    let tree = candidats.find((a) => (a.members || []).includes(moi));
    if (!tree && candidats.length && await ParentChildLink.findOne({ where: { childNumeroH: moi, parentNumeroH: cible, status: 'active', isActive: true } })) {
      tree = principal || candidats.sort((x, y) => (y.members || []).length - (x.members || []).length)[0];
    }
    if (!tree) return res.status(403).json({ success: false, message: 'Vous ne faites pas partie de cet arbre.' });
    const members = await getTreeMembers(tree);
    const deceasedMembers = await getTreeDeceasedMembers(tree);
    res.json({
      success: true,
      accessLevel: 'full',
      tree: {
        id: tree.id,
        members,
        deceasedMembers,
        memberCount: members.length,
        familyCode: tree.arbreActive ? (tree.familyCode || null) : null,
        familyName: tree.familyName || null
      }
    });
  } catch (error) {
    console.error('arbre-de:', error);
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

