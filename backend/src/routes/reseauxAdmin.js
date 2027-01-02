// Admin → Imams : valider, refuser ou retirer un imam. Les autres professionnels ont
// « Mes confrères » (routes/confreres.js) : leur compte approuvé suffit.
import express from 'express';
import { sequelize } from '../config/database.js';
import { authenticate, requireAdmin } from '../middleware/auth.js';
import { attraperErreursAsync } from '../utils/routerAsync.js';
import { notifier } from '../utils/notifier.js';
import { imamsValides, MAX_IMAMS_PAR_MOSQUEE } from '../utils/reseauxValides.js';

const router = attraperErreursAsync(express.Router());
router.use(authenticate, requireAdmin);

// Fixés dans le code : jamais choisis par la personne qui appelle
const SOURCES = {
  imam: { table: 'imam_network_profiles', nom: 'nom_mosquee', type: "'imam'" },
  pro: { table: 'pro_network_profiles', nom: 'nom_structure', type: 'p.pro_type', filtre: "AND p.pro_type = 'imam'" },
};

router.get('/', async (req, res) => {
  const inscriptions = [];
  for (const [source, s] of Object.entries(SOURCES)) {
    const [lignes] = await sequelize.query(
      `SELECT p.id, p.numero_h, ${s.type} AS type, p.${s.nom} AS nom, p.adresse, p.quartier, p.ville, p.pays, p.bio, p.statut, p.motif, p.created_at,
              TRIM(CONCAT(u.prenom, ' ', u.nom_famille)) AS personne, u.photo, u.tel1 AS telephone
         FROM ${s.table} p LEFT JOIN users u ON u.numero_h = p.numero_h
        WHERE p.is_active = true ${s.filtre || ''} ORDER BY p.created_at DESC`);
    inscriptions.push(...lignes.map((l) => ({ ...l, source })));
  }
  for (const i of inscriptions) {
    if (i.type === 'imam' && i.statut === 'pending') i.dejaImams = await imamsValides(i, i.numero_h);
  }
  res.json({ success: true, maximum: MAX_IMAMS_PAR_MOSQUEE, inscriptions });
});

router.put('/:source/:id', async (req, res) => {
  const s = Object.hasOwn(SOURCES, req.params.source) ? SOURCES[req.params.source] : null;
  const { decision, exception } = req.body || {};
  if (!s) return res.status(404).json({ success: false, message: 'Inscription introuvable.' });
  if (!['approved', 'rejected'].includes(decision)) return res.status(400).json({ success: false, message: 'Décision invalide.' });
  const ok = decision === 'approved';
  const motif = ok ? null : String(req.body.reason || '').trim().slice(0, 500) || null;
  const r = await sequelize.transaction(async (transaction) => {
    // Une seule décision à la fois : deux accords simultanés ne dépassent jamais la limite
    await sequelize.query("SELECT pg_advisory_xact_lock(hashtext('validation_reseaux'))", { transaction });
    const [[p]] = await sequelize.query(
      `SELECT p.numero_h, ${s.type} AS type, p.${s.nom} AS nom, p.quartier, p.ville, p.pays FROM ${s.table} p WHERE p.id = :id AND p.is_active = true ${s.filtre || ''}`,
      { replacements: { id: req.params.id }, transaction });
    if (!p) return { code: 404, message: 'Inscription introuvable.' };
    if (ok && p.type === 'imam' && exception !== true) {
      const deja = await imamsValides(p, p.numero_h, transaction);
      if (deja.length >= MAX_IMAMS_PAR_MOSQUEE) {
        return { code: 409, limite: true, imams: deja, message: `Cette mosquée a déjà ${deja.length} imams : ${deja.join(', ')}.` };
      }
    }
    await sequelize.query(`UPDATE ${s.table} SET statut = :decision, motif = :motif, updated_at = NOW() WHERE id = :id`,
      { replacements: { decision, motif, id: req.params.id }, transaction });
    return { p };
  });
  if (!r.p) { const { code, ...reste } = r; return res.status(code).json({ success: false, ...reste }); }
  await notifier(r.p.numero_h, r.p.type === 'imam' ? 'imam_connection' : 'pro_connection',
    ok ? `Votre inscription (${r.p.nom}) est validée : les membres peuvent maintenant vous trouver dans le réseau.`
      : `Votre inscription (${r.p.nom}) n'est pas validée.${motif ? ` Motif : ${motif}` : ''}`);
  res.json({ success: true, message: ok ? 'Inscription validée.' : 'Inscription refusée.' });
});

export default router;
