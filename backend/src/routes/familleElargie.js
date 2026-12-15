// Famille élargie : on ajoute soi-même ses grands-parents, oncles, tantes,
// cousins, cousines, neveux et nièces. Chaque personne vivante ajoutée reçoit
// la demande et la confirme (ou la refuse) ; rien n'apparaît sans son accord.
// Les défunts, eux, se déclarent par « Ajouter un défunt » et entrent
// directement dans l'arbre.
import express from 'express';
import { authenticate } from '../middleware/auth.js';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import { sequelize } from '../config/database.js';
import { relationsConfirmees, familleDeSang, ensureLiensDeclares } from '../utils/liensFamille.js';

const router = express.Router();
router.use(authenticate);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Relations proposées : genre attendu de la personne ajoutée, et si le côté (père / mère) est demandé. */
const RELATIONS = {
  'grand-pere': { genre: 'HOMME', cote: true, libelle: 'grand-père' },
  'grand-mere': { genre: 'FEMME', cote: true, libelle: 'grand-mère' },
  oncle: { genre: 'HOMME', cote: true, libelle: 'oncle' },
  tante: { genre: 'FEMME', cote: true, libelle: 'tante' },
  cousin: { genre: 'HOMME', cote: true, libelle: 'cousin' },
  cousine: { genre: 'FEMME', cote: true, libelle: 'cousine' },
  neveu: { genre: 'HOMME', cote: false, libelle: 'neveu' },
  niece: { genre: 'FEMME', cote: false, libelle: 'nièce' },
};

/** Ce que je suis pour l'autre, vu depuis lui (« vous êtes son… »). */
export function relationInverse(relation, monGenre) {
  const femme = String(monGenre || '').toUpperCase() === 'FEMME';
  if (relation === 'grand-pere' || relation === 'grand-mere') return femme ? 'petite-fille' : 'petit-fils';
  if (relation === 'oncle' || relation === 'tante') return femme ? 'niece' : 'neveu';
  if (relation === 'neveu' || relation === 'niece') return femme ? 'tante' : 'oncle';
  if (relation === 'cousin' || relation === 'cousine') return femme ? 'cousine' : 'cousin';
  return relation;
}

const LIBELLES = {
  'grand-pere': 'grand-père', 'grand-mere': 'grand-mère', oncle: 'oncle', tante: 'tante',
  cousin: 'cousin', cousine: 'cousine', neveu: 'neveu', niece: 'nièce',
  'petit-fils': 'petit-fils', 'petite-fille': 'petite-fille',
};
const libelle = (r) => LIBELLES[r] || r;
const nomDe = (u) => [u?.prenom, u?.nomFamille].filter(Boolean).join(' ') || u?.numeroH || '';
const personne = (u) => (u ? { numeroH: u.numeroH, prenom: u.prenom, nomFamille: u.nomFamille, genre: u.genre, photo: u.photo, type: u.type } : null);

async function lienEntre(a, b) {
  const [l] = await sequelize.query(
    `SELECT * FROM liens_famille_declares WHERE is_active = true AND status IN ('pending', 'active')
       AND ((demandeur_numero_h = :a AND cible_numero_h = :b) OR (demandeur_numero_h = :b AND cible_numero_h = :a)) LIMIT 1`,
    { replacements: { a, b }, type: sequelize.QueryTypes.SELECT });
  return l || null;
}

/** Vérifie qu'un lien déclaré est possible entre `moi` et `cible` (null si oui, sinon le message). */
async function refusLien(moi, cible) {
  const r = await relationsConfirmees(moi, cible);
  if (Object.values(r).some(Boolean)) {
    return 'Cette personne est déjà votre parent, enfant, grand-parent, frère, sœur ou conjoint(e) dans l\'arbre.';
  }
  if ((await familleDeSang(moi)).has(cible)) {
    return 'Cette personne est déjà de votre famille dans l\'arbre : elle y apparaît déjà.';
  }
  return null;
}

/**
 * POST /api/famille-elargie/demande
 * Body : { numeroH, relation, cote } — relation de la personne ajoutée pour moi
 * (grand-pere, grand-mere, oncle, tante, cousin, cousine, neveu, niece),
 * cote : 'pere' ou 'mere' (côté de la famille) pour les grands-parents, oncles,
 * tantes, cousins et cousines.
 */
router.post('/demande', async (req, res) => {
  try {
    await ensureLiensDeclares();
    const moi = req.user;
    const relation = String(req.body.relation || '').trim();
    const regle = RELATIONS[relation];
    if (!regle) return res.status(400).json({ success: false, message: 'Choisissez le lien de parenté.' });
    const cote = req.body.cote === 'pere' || req.body.cote === 'mere' ? req.body.cote : null;
    if (regle.cote && !cote) {
      return res.status(400).json({ success: false, message: 'Précisez le côté : famille de votre père ou de votre mère.' });
    }
    const saisie = String(req.body.numeroH || '').trim();
    if (!saisie) return res.status(400).json({ success: false, message: 'Le NuméroH de la personne est obligatoire.' });
    const cible = await User.findByNumeroH(saisie);
    if (!cible) return res.status(404).json({ success: false, message: 'Aucun compte trouvé avec ce NuméroH. Pour un défunt, utilisez « Ajouter un défunt ».' });
    if (cible.numeroH === moi.numeroH) return res.status(400).json({ success: false, message: 'Vous ne pouvez pas vous ajouter vous-même.' });
    if (cible.type === 'defunt' || cible.isActive === false) {
      return res.status(400).json({ success: false, message: 'Cette personne est décédée ou son compte est fermé : déclarez-la avec « Ajouter un défunt ».' });
    }
    const genre = String(cible.genre || '').toUpperCase();
    if (genre && genre !== regle.genre) {
      return res.status(400).json({ success: false, message: `Cette personne est ${genre === 'FEMME' ? 'une femme' : 'un homme'} : elle ne peut pas être votre ${regle.libelle}.` });
    }
    const refus = await refusLien(moi.numeroH, cible.numeroH);
    if (refus) return res.status(400).json({ success: false, message: refus });
    const existant = await lienEntre(moi.numeroH, cible.numeroH);
    if (existant) {
      return res.status(400).json({ success: false, message: existant.status === 'active' ? 'Vous êtes déjà liés.' : 'Une demande est déjà en attente entre vous deux.' });
    }

    const [lien] = await sequelize.query(
      `INSERT INTO liens_famille_declares (demandeur_numero_h, cible_numero_h, relation, cote, status)
       VALUES (:moi, :cible, :relation, :cote, 'pending') RETURNING *`,
      { replacements: { moi: moi.numeroH, cible: cible.numeroH, relation, cote }, type: sequelize.QueryTypes.SELECT });

    try {
      await Notification.createNotification({
        recipientNumeroH: cible.numeroH,
        type: 'famille_request',
        title: 'Demande de lien familial',
        message: `${nomDe(moi)} vous ajoute à son arbre comme ${libelle(relation)}. Touchez pour confirmer ou refuser.`,
        relatedId: lien?.id,
      });
    } catch (e) { console.error('Notif famille_request:', e.message); }

    res.json({ success: true, message: `Demande envoyée à ${nomDe(cible)}. Le lien apparaîtra dans votre arbre dès sa confirmation.`, lien });
  } catch (error) {
    console.error('Erreur demande famille élargie:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/** GET /api/famille-elargie/recues — demandes reçues en attente de ma réponse. */
router.get('/recues', async (req, res) => {
  try {
    await ensureLiensDeclares();
    const moi = req.user;
    const liens = await sequelize.query(
      `SELECT * FROM liens_famille_declares WHERE cible_numero_h = :me AND status = 'pending' AND is_active = true ORDER BY created_at DESC`,
      { replacements: { me: moi.numeroH }, type: sequelize.QueryTypes.SELECT });
    const demandeurs = new Map((await User.findAll({
      where: { numeroH: [...new Set(liens.map((l) => l.demandeur_numero_h))] },
      attributes: ['numeroH', 'prenom', 'nomFamille', 'genre', 'photo', 'type'],
    })).map((u) => [u.numeroH, u]));
    res.json({
      success: true,
      demandes: liens.map((l) => ({
        id: l.id,
        relation: l.relation,
        // Ce que JE serais pour la personne qui demande
        vousEtes: libelle(l.relation),
        pourVous: libelle(relationInverse(l.relation, demandeurs.get(l.demandeur_numero_h)?.genre)),
        cote: l.cote,
        demandeur: personne(demandeurs.get(l.demandeur_numero_h)),
        createdAt: l.created_at,
      })),
    });
  } catch (error) {
    console.error('Erreur demandes famille élargie reçues:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/** GET /api/famille-elargie/envoyees — mes demandes en attente. */
router.get('/envoyees', async (req, res) => {
  try {
    await ensureLiensDeclares();
    const liens = await sequelize.query(
      `SELECT * FROM liens_famille_declares WHERE demandeur_numero_h = :me AND status = 'pending' AND is_active = true ORDER BY created_at DESC`,
      { replacements: { me: req.user.numeroH }, type: sequelize.QueryTypes.SELECT });
    const cibles = new Map((await User.findAll({
      where: { numeroH: [...new Set(liens.map((l) => l.cible_numero_h))] },
      attributes: ['numeroH', 'prenom', 'nomFamille', 'genre', 'photo', 'type'],
    })).map((u) => [u.numeroH, u]));
    res.json({ success: true, demandes: liens.map((l) => ({ id: l.id, relation: l.relation, cote: l.cote, personne: personne(cibles.get(l.cible_numero_h)) })) });
  } catch (error) {
    console.error('Erreur demandes famille élargie envoyées:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/**
 * GET /api/famille-elargie/mes-liens — liens confirmés, avec la relation de
 * l'autre personne POUR MOI (ex. : il m'a ajouté comme son oncle → il est mon neveu).
 */
router.get('/mes-liens', async (req, res) => {
  try {
    await ensureLiensDeclares();
    const me = req.user.numeroH;
    const liens = await sequelize.query(
      `SELECT * FROM liens_famille_declares WHERE status = 'active' AND is_active = true
         AND (demandeur_numero_h = :me OR cible_numero_h = :me) ORDER BY confirmed_at ASC`,
      { replacements: { me }, type: sequelize.QueryTypes.SELECT });
    const autres = [...new Set(liens.map((l) => (l.demandeur_numero_h === me ? l.cible_numero_h : l.demandeur_numero_h)))];
    const users = new Map((await User.findAll({
      where: { numeroH: autres },
      attributes: ['numeroH', 'prenom', 'nomFamille', 'genre', 'photo', 'type', 'dateNaissance'],
    })).map((u) => [u.numeroH, u]));
    res.json({
      success: true,
      liens: liens.map((l) => {
        const jeDemande = l.demandeur_numero_h === me;
        const autre = users.get(jeDemande ? l.cible_numero_h : l.demandeur_numero_h);
        return {
          id: l.id,
          // relation de l'autre pour moi ; le côté n'a de sens que pour celui qui l'a choisi
          relation: jeDemande ? l.relation : relationInverse(l.relation, autre?.genre),
          cote: jeDemande ? l.cote : null,
          personne: autre ? { ...personne(autre), dateNaissance: autre.dateNaissance, decede: autre.type === 'defunt' } : null,
        };
      }).filter((l) => l.personne),
    });
  } catch (error) {
    console.error('Erreur liens famille élargie:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

async function lienRecu(req, res) {
  await ensureLiensDeclares();
  const { id } = req.params;
  if (!UUID_RE.test(String(id || ''))) { res.status(404).json({ success: false, message: 'Demande non trouvée' }); return null; }
  const [l] = await sequelize.query(`SELECT * FROM liens_famille_declares WHERE id = :id AND is_active = true LIMIT 1`,
    { replacements: { id }, type: sequelize.QueryTypes.SELECT });
  if (!l) { res.status(404).json({ success: false, message: 'Demande non trouvée' }); return null; }
  if (l.status !== 'pending') { res.status(400).json({ success: false, message: 'Cette demande n\'est plus en attente.' }); return null; }
  // Seule la personne ajoutée répond (jamais quelqu'un à sa place)
  if (l.cible_numero_h !== req.user.numeroH) { res.status(403).json({ success: false, message: 'Seule la personne ajoutée peut répondre à cette demande.' }); return null; }
  return l;
}

/** POST /api/famille-elargie/:id/confirmer */
router.post('/:id/confirmer', async (req, res) => {
  try {
    const l = await lienRecu(req, res); if (!l) return;
    // Revérifié à la confirmation : les liens ont pu changer depuis la demande
    const refus = await refusLien(l.demandeur_numero_h, l.cible_numero_h);
    if (refus) return res.status(400).json({ success: false, message: refus });
    await sequelize.query(`UPDATE liens_famille_declares SET status = 'active', confirmed_at = NOW(), updated_at = NOW() WHERE id = :id`,
      { replacements: { id: l.id } });
    try {
      await Notification.createNotification({
        recipientNumeroH: l.demandeur_numero_h,
        type: 'famille_request',
        title: 'Lien familial confirmé',
        message: `${nomDe(req.user)} a confirmé : il / elle est votre ${libelle(l.relation)}. Il / elle apparaît maintenant dans votre arbre.`,
        relatedId: l.id,
      });
    } catch { /* non bloquant */ }
    res.json({ success: true, message: 'Lien confirmé : vous apparaissez maintenant dans l\'arbre de l\'autre personne, et elle dans le vôtre.' });
  } catch (error) {
    console.error('Erreur confirmation famille élargie:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/** POST /api/famille-elargie/:id/refuser */
router.post('/:id/refuser', async (req, res) => {
  try {
    const l = await lienRecu(req, res); if (!l) return;
    await sequelize.query(`UPDATE liens_famille_declares SET status = 'rejected', updated_at = NOW() WHERE id = :id`,
      { replacements: { id: l.id } });
    res.json({ success: true, message: 'Demande refusée.' });
  } catch (error) {
    console.error('Erreur refus famille élargie:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/** DELETE /api/famille-elargie/:id — retirer un lien ou annuler sa demande (l'une ou l'autre personne). Rien n'est effacé : le lien est désactivé. */
router.delete('/:id', async (req, res) => {
  try {
    await ensureLiensDeclares();
    const { id } = req.params;
    if (!UUID_RE.test(String(id || ''))) return res.status(404).json({ success: false, message: 'Lien non trouvé' });
    const [l] = await sequelize.query(`SELECT * FROM liens_famille_declares WHERE id = :id AND is_active = true LIMIT 1`,
      { replacements: { id }, type: sequelize.QueryTypes.SELECT });
    if (!l) return res.status(404).json({ success: false, message: 'Lien non trouvé' });
    if (![l.demandeur_numero_h, l.cible_numero_h].includes(req.user.numeroH)) {
      return res.status(403).json({ success: false, message: 'Vous ne faites pas partie de ce lien.' });
    }
    await sequelize.query(`UPDATE liens_famille_declares SET is_active = false, updated_at = NOW() WHERE id = :id`, { replacements: { id } });
    res.json({ success: true, message: 'Lien retiré.' });
  } catch (error) {
    console.error('Erreur retrait famille élargie:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

export default router;
