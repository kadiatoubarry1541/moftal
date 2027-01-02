import express from 'express';
import rateLimit from 'express-rate-limit';
import { Op, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import { authenticate } from '../middleware/auth.js';
import { abonnementAJour } from '../middleware/gestionAccessGuard.js';
import ProfessionalAccount, { STATUTS_VISIBLES } from '../models/ProfessionalAccount.js';
import { attraperErreursAsync } from '../utils/routerAsync.js';
import { cleLimite, validationLimite } from '../utils/cleLimite.js';
import { adresseSql, avecAdresseLogo, empreinteSql } from '../utils/logoPublic.js';
import { prevenirAdmins } from '../utils/prevenirAdmins.js';
import { ensureConfreres, lireLien, prevenirConfrere as prevenir } from '../services/confreres.js';
import { ensureCommandesConfreres } from '../services/commandesConfreres.js';
import commandesConfreres from './commandesConfreres.js';
import { UUID_RE, estJoignable } from '../services/conversationsPro.js';

/** Réseau « Mes confrères » : règles et protection des données dans services/confreres.js. */
const router = attraperErreursAsync(express.Router());
router.use(authenticate);

const PAR_PAGE = 20;
const ATTENTE_APRES_REFUS_JOURS = 30;
const limite = (max, heures = 0.25) => rateLimit({
  windowMs: heures * 3600 * 1000, max, keyGenerator: cleLimite, validate: validationLimite,
  message: { success: false, message: 'Trop de demandes, réessayez plus tard.' },
});
const non = (res, status, message, plus) => res.status(status).json({ success: false, message, ...plus });

/** Tout ce qu'un confrère voit d'un établissement. Ne rien ajouter ici sans l'accord de la propriétaire. */
const FICHE = ['id', 'name', 'type', 'city', 'country',
  [literal(empreinteSql('"photo"')), 'logoEmpreinte'], [literal(adresseSql('"photo"')), 'logoAdresse']];
const fiche = (compte) => {
  const { id, name, type, city, country, photo } = avecAdresseLogo(compte.toJSON());
  return { id, nom: name, type, ville: city || '', pays: country || '', logo: photo };
};

/** L'établissement de la personne connectée (le sien, approuvé, non bloqué). */
router.param('compteId', async (req, res, next, id) => {
  try {
    const compte = UUID_RE.test(id) ? await ProfessionalAccount.findByPk(id, { attributes: { exclude: ['photo', 'photoFacade', 'justificatifDocument'] } }) : null;
    if (!compte || compte.ownerNumeroH !== req.user.numeroH) return non(res, 403, 'Accès refusé.');
    if (!estJoignable(compte)) return non(res, 403, "Le réseau s'ouvre quand votre établissement est approuvé par l'administrateur.");
    await ensureConfreres();
    await ensureCommandesConfreres();
    if (!(await abonnementAJour(compte))) {
      const [{ n }] = await sequelize.query(
        `SELECT (SELECT COUNT(*) FROM confreres_pro WHERE vers_compte = :id AND statut = 'pending')::int
              + (SELECT COUNT(*) FROM commandes_confreres WHERE vendeur = :id AND statut = 'envoyee')::int AS n`,
        { replacements: { id }, type: 'SELECT' }
      );
      return non(res, 402, 'Votre abonnement est terminé : réglez-le pour retrouver vos confrères. Tout est gardé.', { code: 'IMPAYE', enAttente: n });
    }
    req.compte = compte;
    next();
  } catch (e) { next(e); }
});

// Commandes d'un confrère à l'autre (après la vérification de l'établissement ci-dessus)
router.use('/:compteId/commandes', commandesConfreres);

// GET /api/confreres/:compteId — mes confrères, les demandes, et suis-je visible ?
router.get('/:compteId', async (req, res) => {
  const moi = req.compte.id;
  const liens = await sequelize.query(
    `SELECT id, de_compte AS de, vers_compte AS vers, statut, bloque_par AS "bloquePar",
            EXISTS (SELECT 1 FROM confreres_catalogues k WHERE k.professional_account_id IN (de_compte, vers_compte) AND k.professional_account_id <> :moi) AS catalogue
       FROM confreres_pro WHERE :moi IN (de_compte, vers_compte) AND statut IN ('pending', 'accepted', 'blocked') ORDER BY updated_at DESC`,
    { replacements: { moi }, type: 'SELECT' }
  );
  const autre = (l) => (l.de === moi ? l.vers : l.de);
  const comptes = new Map((await ProfessionalAccount.findAll({
    where: { id: { [Op.in]: liens.map(autre) }, status: 'approved', isActive: true }, attributes: FICHE,
  })).map((c) => [c.id, fiche(c)]));
  const listes = { confreres: [], recues: [], envoyees: [], bloques: [] };
  for (const l of liens) {
    const etablissement = comptes.get(autre(l));
    if (!etablissement) continue;
    const ou = l.statut === 'accepted' ? 'confreres' : l.statut === 'pending' ? (l.vers === moi ? 'recues' : 'envoyees') : l.bloquePar === moi ? 'bloques' : null;
    if (ou) listes[ou].push({ lienId: l.id, ...etablissement, ...(ou === 'confreres' ? { catalogue: l.catalogue } : {}) });
  }
  const [retire] = await sequelize.query('SELECT 1 FROM confreres_retires WHERE professional_account_id = :moi', { replacements: { moi }, type: 'SELECT' });
  const [{ n: commandes }] = await sequelize.query(
    "SELECT COUNT(*)::int AS n FROM commandes_confreres WHERE vendeur = :moi AND statut = 'envoyee'", { replacements: { moi }, type: 'SELECT' });
  res.json({ success: true, commandesAVoir: commandes, compte: { id: moi, nom: req.compte.name, type: req.compte.type, ville: req.compte.city || '' }, visible: !retire, ...listes });
});

// GET /api/confreres/:compteId/annuaire?type=&nom=&ville=&page= — chercher un confrère
router.get('/:compteId/annuaire', limite(150), async (req, res) => {
  const moi = req.compte;
  const texte = (v) => String(v || '').trim().slice(0, 80).replace(/[\\%_]/g, '\\$&');
  const types = String(req.query.type || '').split(',').filter(Boolean).slice(0, 10); // « clinic,health_worker » = tout le secteur
  const [nom, ville] = [texte(req.query.nom), texte(req.query.ville)];
  const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), 500);
  if (types.some((t) => !ProfessionalAccount.rawAttributes.type.values.includes(t))) return non(res, 400, 'Métier inconnu.');
  const id = sequelize.escape(moi.id);
  const comptes = await ProfessionalAccount.findAll({
    where: {
      status: 'approved', isActive: true, subscriptionStatus: { [Op.in]: STATUTS_VISIBLES },
      ownerNumeroH: { [Op.ne]: req.user.numeroH },
      ...(types.length ? { type: { [Op.in]: types } } : {}),
      ...(nom ? { name: { [Op.iLike]: `%${nom}%` } } : {}),
      ...(ville ? { city: { [Op.iLike]: `%${ville}%` } } : {}),
      [Op.and]: [
        literal('NOT EXISTS (SELECT 1 FROM confreres_retires r WHERE r.professional_account_id = "ProfessionalAccount"."id")'),
        literal(`NOT EXISTS (SELECT 1 FROM confreres_pro b WHERE b.statut = 'blocked' AND "ProfessionalAccount"."id" IN (b.de_compte, b.vers_compte) AND ${id} IN (b.de_compte, b.vers_compte))`),
      ],
    },
    attributes: FICHE,
    // D'abord ceux de ma ville
    order: [[literal(`CASE WHEN lower("city") = lower(${sequelize.escape(moi.city || '')}) THEN 0 ELSE 1 END`), 'ASC'], ['name', 'ASC'], ['id', 'ASC']],
    limit: PAR_PAGE + 1, offset: (page - 1) * PAR_PAGE,
  });
  const visibles = comptes.slice(0, PAR_PAGE);
  const liens = visibles.length ? await sequelize.query(
    `SELECT id, de_compte AS de, vers_compte AS vers, statut FROM confreres_pro
      WHERE :moi IN (de_compte, vers_compte) AND (de_compte IN (:ids) OR vers_compte IN (:ids))`,
    { replacements: { moi: moi.id, ids: visibles.map((c) => c.id) }, type: 'SELECT' }
  ) : [];
  const relation = new Map(liens.map((l) => {
    const recu = l.vers === moi.id;
    const etat = l.statut === 'accepted' ? 'confrere' : l.statut === 'pending' ? (recu ? 'recue' : 'envoyee') : null;
    return [recu ? l.de : l.vers, { lienId: l.id, etat }];
  }));
  res.json({
    success: true, suite: comptes.length > PAR_PAGE,
    etablissements: visibles.map((c) => ({ ...fiche(c), lienId: null, etat: null, ...relation.get(c.id) })),
  });
});

// POST /api/confreres/:compteId/demandes { vers } — demander la mise en relation
router.post('/:compteId/demandes', limite(40, 24), async (req, res) => {
  const moi = req.compte;
  const vers = String(req.body?.vers || '').toLowerCase();
  const cible = UUID_RE.test(vers) ? await ProfessionalAccount.findByPk(vers, { attributes: ['id', 'name', 'ownerNumeroH', 'status', 'isActive', 'subscriptionStatus'] }) : null;
  const introuvable = () => non(res, 404, 'Cet établissement ne reçoit pas de demandes.');
  if (!estJoignable(cible)) return introuvable();
  if (cible.ownerNumeroH === req.user.numeroH) return non(res, 400, "C'est votre propre établissement.");

  const replacements = { moi: moi.id, vers };
  const [retire] = await sequelize.query('SELECT 1 FROM confreres_retires WHERE professional_account_id = :vers', { replacements, type: 'SELECT' });
  // Il a demandé de son côté : les deux sont d'accord
  const accepte = await sequelize.query(
    `UPDATE confreres_pro SET statut = 'accepted', updated_at = NOW()
      WHERE de_compte = :vers AND vers_compte = :moi AND statut = 'pending' RETURNING id`,
    { replacements, type: 'SELECT' }
  );
  if (accepte.length) {
    await prevenir(vers, `« ${moi.name} » a accepté : vous pouvez maintenant vous écrire.`);
    return res.json({ success: true, etat: 'confrere', lienId: accepte[0].id });
  }
  if (retire) return introuvable();
  // Nouvelle demande, ou relation retirée / refusée avant. Celui qui a été refusé
  // attend un mois ; celui qui avait refusé peut demander tout de suite.
  const [lien] = await sequelize.query(
    `INSERT INTO confreres_pro (de_compte, vers_compte) VALUES (:moi, :vers)
     ON CONFLICT (LEAST(de_compte, vers_compte), GREATEST(de_compte, vers_compte)) DO UPDATE
        SET de_compte = :moi, vers_compte = :vers, statut = 'pending', bloque_par = NULL, updated_at = NOW()
      WHERE confreres_pro.statut = 'ended'
         OR (confreres_pro.statut = 'refused' AND (confreres_pro.vers_compte = :moi
             OR confreres_pro.updated_at < NOW() - INTERVAL '${ATTENTE_APRES_REFUS_JOURS} days'))
     RETURNING id`,
    { replacements, type: 'SELECT' }
  );
  if (!lien) {
    const [deja] = await sequelize.query(
      'SELECT id, statut FROM confreres_pro WHERE :moi IN (de_compte, vers_compte) AND :vers IN (de_compte, vers_compte)',
      { replacements, type: 'SELECT' }
    );
    if (deja?.statut === 'pending') return res.json({ success: true, etat: 'envoyee', lienId: deja.id });
    if (deja?.statut === 'accepted') return res.json({ success: true, etat: 'confrere', lienId: deja.id });
    if (deja?.statut === 'refused') return non(res, 409, "Cet établissement n'a pas accepté votre demande. Vous pourrez redemander plus tard.");
    return introuvable(); // bloqué : on ne le dit pas
  }
  await prevenir(vers, `« ${moi.name} » souhaite vous ajouter à ses confrères.`);
  res.status(201).json({ success: true, etat: 'envoyee', lienId: lien.id });
});

// Ce que chaque action permet : depuis quel statut, et de quel côté
const ACTIONS = {
  accepter: { de: ['pending'], vers: 'accepted', peut: (l, moi) => l.vers === moi },
  refuser: { de: ['pending'], vers: 'refused', peut: (l, moi) => l.vers === moi },
  annuler: { de: ['pending'], vers: 'ended', peut: (l, moi) => l.de === moi },
  retirer: { de: ['accepted'], vers: 'ended', peut: () => true },
  bloquer: { de: ['pending', 'accepted'], vers: 'blocked', peut: () => true },
  debloquer: { de: ['blocked'], vers: 'ended', peut: (l, moi) => l.bloquePar === moi },
};

// POST /api/confreres/:compteId/liens/:lienId/signaler { motif } — prévenir l'administrateur
router.post('/:compteId/liens/:lienId/signaler', limite(10, 24), async (req, res) => {
  const moi = req.compte;
  const lien = UUID_RE.test(req.params.lienId) ? await lireLien(req.params.lienId) : null;
  if (!lien || ![lien.de, lien.vers].includes(moi.id)) return non(res, 404, 'Établissement introuvable.');
  const motif = String(req.body?.motif || '').trim().slice(0, 500);
  if (!motif) return non(res, 400, 'Dites en quelques mots ce qui ne va pas.');
  const autre = await ProfessionalAccount.findByPk(lien.de === moi.id ? lien.vers : lien.de, { attributes: ['name', 'ownerNumeroH'] });
  await prevenirAdmins(`« ${moi.name} » signale son confrère « ${autre?.name || 'établissement supprimé'} » : ${motif}`, '🚩 Confrère signalé');
  res.json({ success: true, message: "Merci. L'administrateur de Moftal est prévenu." });
});

// POST /api/confreres/:compteId/liens/:lienId/:action — accepter, refuser, retirer, bloquer…
router.post('/:compteId/liens/:lienId/:action', limite(200), async (req, res) => {
  const moi = req.compte;
  const action = Object.hasOwn(ACTIONS, req.params.action) ? ACTIONS[req.params.action] : null;
  const lien = action && UUID_RE.test(req.params.lienId) ? await lireLien(req.params.lienId) : null;
  if (!lien || ![lien.de, lien.vers].includes(moi.id) || !action.peut(lien, moi.id)) return non(res, 404, 'Demande introuvable.');
  const fait = await sequelize.query(
    `UPDATE confreres_pro SET statut = :nouveau, bloque_par = :bloquePar, updated_at = NOW()
      WHERE id = :id AND de_compte = :de AND statut IN (:avant) RETURNING id`,
    { replacements: { nouveau: action.vers, bloquePar: action.vers === 'blocked' ? moi.id : null, id: lien.id, de: lien.de, avant: action.de }, type: 'SELECT' }
  );
  if (!fait.length) return non(res, 409, 'Cette demande a déjà changé. Actualisez la page.');
  // Refus, retrait, blocage : l'autre n'est pas prévenu
  if (action.vers === 'accepted') await prevenir(lien.de, `« ${moi.name} » a accepté : vous pouvez maintenant vous écrire.`);
  res.json({ success: true });
});

// PUT /api/confreres/:compteId/visibilite { visible } — apparaître ou non dans la recherche
router.put('/:compteId/visibilite', limite(60), async (req, res) => {
  if (typeof req.body?.visible !== 'boolean') return non(res, 400, 'Choix manquant.');
  await sequelize.query(req.body.visible
    ? 'DELETE FROM confreres_retires WHERE professional_account_id = :id'
    : 'INSERT INTO confreres_retires (professional_account_id) VALUES (:id) ON CONFLICT DO NOTHING',
  { replacements: { id: req.compte.id } });
  res.json({ success: true, visible: req.body.visible });
});

export default router;
