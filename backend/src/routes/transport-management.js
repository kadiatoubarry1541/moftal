import express from 'express';
import { authenticate } from '../middleware/auth.js';
import { sequelize } from '../config/database.js';
import { enforceGestionAccess } from '../middleware/gestionAccessGuard.js';
import { ajouterRouteRapport } from '../utils/routeRapport.js';
import { ajouterRoutesModifier } from '../utils/routeModifier.js';
import { avecAccesEmployes, ajouterRoutesAccesEmployes } from '../utils/accesEmployes.js';
import { ajouterRouteParametres } from '../utils/routeParametres.js';

const router = express.Router();

// Employés autorisés par le propriétaire (voir utils/accesEmployes.js)
const verifyTenant = avecAccesEmployes(verifyTenantProprietaire);

async function verifyTenantProprietaire(req, res, next) {
  const { tenantCode } = req.params;
  const role = req.user?.role || '';
  const isAdminUser = !!(req.user?.isMasterAdmin || role === 'admin' || role === 'super-admin');
  try {
    if (isAdminUser) {
      const [tenant] = await sequelize.query(
        `SELECT * FROM management_tenants WHERE tenant_code=:code LIMIT 1`,
        { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT }
      );
      req.tenant = tenant || { tenant_code: tenantCode, name: 'Transport Admin', type: 'transport', owner_numero_h: 'ADMIN-G7', is_active: true };
      return next();
    }
    const [tenant] = await sequelize.query(
      `SELECT * FROM management_tenants WHERE tenant_code=:code AND owner_numero_h=:n LIMIT 1`,
      { replacements: { code: tenantCode, n: req.userId }, type: sequelize.QueryTypes.SELECT }
    );
    if (!tenant) return res.status(403).json({ success: false, message: 'Accès refusé à cet espace transport.' });
    req.tenant = tenant;
    return enforceGestionAccess(req, res, next);
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
}

// ─── INFO ─────────────────────────────────────────────────────────────────────
router.get('/:tenantCode/info', authenticate, verifyTenant, (req, res) => {
  res.json({ success: true, tenant: req.tenant });
});
ajouterRouteParametres(router, [authenticate, verifyTenant]);

// ─── DASHBOARD ────────────────────────────────────────────────────────────────
router.get('/:tenantCode/dashboard', authenticate, verifyTenant, async (req, res) => {
  try {
    const code = req.params.tenantCode;
    const q = (sql, rep) => sequelize.query(sql, { replacements: rep, type: sequelize.QueryTypes.SELECT })
      .then(r => r[0]).catch(() => ({ c: 0, t: 0 }));

    const [vehicles, drivers, tripsToday, caMonth, reservations, annonces, recentTrips] = await Promise.all([
      q(`SELECT COUNT(*) as c FROM transport_vehicles WHERE tenant_code=:code AND statut='actif'`, { code }),
      q(`SELECT COUNT(*) as c FROM transport_drivers WHERE tenant_code=:code AND statut='disponible'`, { code }),
      q(`SELECT COUNT(*) as c FROM transport_trips WHERE tenant_code=:code AND DATE(date_depart)=CURRENT_DATE`, { code }),
      // Mêmes recettes que le rapport du mois : réservations confirmées + livraisons faites
      q(`SELECT COALESCE(SUM(montant),0) as t FROM (
           SELECT montant, created_at FROM transport_bookings WHERE tenant_code=:code AND statut='confirme'
           UNION ALL SELECT montant, created_at FROM transport_deliveries WHERE tenant_code=:code AND statut='livre'
         ) r WHERE created_at >= date_trunc('month', CURRENT_DATE) AND created_at < date_trunc('month', CURRENT_DATE) + interval '1 month'`, { code }),
      q(`SELECT COUNT(*) as c FROM transport_bookings WHERE tenant_code=:code AND statut='en_attente'`, { code }),
      q(`SELECT COUNT(*) as c FROM transport_announcements WHERE tenant_code=:code`, { code }),
      sequelize.query(
        `SELECT t.*, d.nom as chauffeur_nom FROM transport_trips t LEFT JOIN transport_drivers d ON t.driver_id=d.id AND d.tenant_code=t.tenant_code WHERE t.tenant_code=:code ORDER BY t.date_depart DESC LIMIT 5`,
        { replacements: { code }, type: sequelize.QueryTypes.SELECT }
      ).catch(() => []),
    ]);

    res.json({
      success: true,
      vehiculesActifs: +(vehicles.c || 0),
      chauffeursDisponibles: +(drivers.c || 0),
      trajetsAujourdhui: +(tripsToday.c || 0),
      caMonth: +(caMonth.t || 0),
      reservationsEnAttente: +(reservations.c || 0),
      totalAnnonces: +(annonces.c || 0),
      recentTrips,
    });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── VÉHICULES ────────────────────────────────────────────────────────────────
router.get('/:tenantCode/vehicles', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(
      `SELECT v.*, d.nom as chauffeur_nom, d.prenom as chauffeur_prenom FROM transport_vehicles v LEFT JOIN transport_drivers d ON v.driver_id=d.id AND d.tenant_code=v.tenant_code WHERE v.tenant_code=:code ORDER BY v.created_at DESC`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, vehicles: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/vehicles', authenticate, verifyTenant, async (req, res) => {
  try {
    const { immatriculation, type_vehicule, marque, capacite, driver_id, description } = req.body;
    const code = req.params.tenantCode;
    await sequelize.query(
      `INSERT INTO transport_vehicles (tenant_code,immatriculation,type_vehicule,marque,capacite,driver_id,description) VALUES(:code,:immat,:type,:marque,:cap,:driver,:desc)`,
      { replacements: { code, immat: immatriculation, type: type_vehicule, marque: marque || null, cap: +capacite || 4, driver: driver_id || null, desc: description || null } }
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.patch('/:tenantCode/vehicles/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const { statut, driver_id } = req.body;
    const sets = []; const rep = { id: req.params.id, code: req.params.tenantCode };
    if (statut    !== undefined) { sets.push('statut=:statut');       rep.statut    = statut; }
    if (driver_id !== undefined) { sets.push('driver_id=:driver_id'); rep.driver_id = driver_id || null; }
    if (sets.length) await sequelize.query(`UPDATE transport_vehicles SET ${sets.join(',')} WHERE id=:id AND tenant_code=:code`, { replacements: rep });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/vehicles/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`DELETE FROM transport_vehicles WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── CHAUFFEURS ───────────────────────────────────────────────────────────────
router.get('/:tenantCode/drivers', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(
      `SELECT * FROM transport_drivers WHERE tenant_code=:code ORDER BY created_at DESC`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, drivers: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/drivers', authenticate, verifyTenant, async (req, res) => {
  try {
    const { nom, prenom, telephone, permis, type_permis, salaire, notes } = req.body;
    await sequelize.query(
      `INSERT INTO transport_drivers (tenant_code,nom,prenom,telephone,permis,type_permis,salaire,notes) VALUES(:code,:nom,:prenom,:tel,:permis,:typepermis,:salaire,:notes)`,
      { replacements: { code: req.params.tenantCode, nom, prenom: prenom || null, tel: telephone || null, permis: permis || null, typepermis: type_permis || null, salaire: +salaire || 0, notes: notes || null } }
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.patch('/:tenantCode/drivers/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const { statut } = req.body;
    await sequelize.query(`UPDATE transport_drivers SET statut=:statut WHERE id=:id AND tenant_code=:code`, { replacements: { statut, id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/drivers/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`DELETE FROM transport_drivers WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── TRAJETS ──────────────────────────────────────────────────────────────────
router.get('/:tenantCode/trips', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(
      `SELECT t.*, d.nom as chauffeur_nom, v.immatriculation as vehicule_immat FROM transport_trips t LEFT JOIN transport_drivers d ON t.driver_id=d.id AND d.tenant_code=t.tenant_code LEFT JOIN transport_vehicles v ON t.vehicle_id=v.id AND v.tenant_code=t.tenant_code WHERE t.tenant_code=:code ORDER BY t.date_depart DESC`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, trips: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/trips', authenticate, verifyTenant, async (req, res) => {
  try {
    const { lieu_depart, lieu_arrivee, date_depart, heure_depart, prix, places_total, driver_id, vehicle_id, notes } = req.body;
    const places = +places_total || 4;
    await sequelize.query(
      `INSERT INTO transport_trips (tenant_code,lieu_depart,lieu_arrivee,date_depart,heure_depart,prix,places_total,places_restantes,driver_id,vehicle_id,notes) VALUES(:code,:dep,:arr,:date,:heure,:prix,:places,:places,:driver,:vehicle,:notes)`,
      { replacements: { code: req.params.tenantCode, dep: lieu_depart, arr: lieu_arrivee, date: date_depart, heure: heure_depart || null, prix: +prix || 0, places, driver: driver_id || null, vehicle: vehicle_id || null, notes: notes || null } }
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.patch('/:tenantCode/trips/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const { statut } = req.body;
    await sequelize.query(`UPDATE transport_trips SET statut=:statut WHERE id=:id AND tenant_code=:code`, { replacements: { statut, id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/trips/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const [resa] = await sequelize.query(
      `SELECT 1 FROM transport_bookings b JOIN transport_trips t ON t.id=b.trip_id
        WHERE b.trip_id=:id AND b.tenant_code=:code AND b.statut<>'annule' AND t.statut NOT IN ('annule','termine','arrive') AND t.date_depart>=CURRENT_DATE LIMIT 1`,
      { replacements: { id: req.params.id, code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    if (resa) return res.status(400).json({ success: false, message: "Des passagers ont réservé ce trajet : annulez d'abord leurs réservations." });
    await sequelize.query(`DELETE FROM transport_trips WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── RÉSERVATIONS ─────────────────────────────────────────────────────────────
router.get('/:tenantCode/bookings', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(
      `SELECT b.*, t.lieu_depart, t.lieu_arrivee, t.date_depart FROM transport_bookings b LEFT JOIN transport_trips t ON b.trip_id=t.id AND t.tenant_code=b.tenant_code WHERE b.tenant_code=:code ORDER BY b.created_at DESC`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, bookings: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Retire des places au trajet ; renvoie le message de refus s'il n'en reste pas assez
async function prendrePlaces(transaction, code, tripId, places) {
  const [trajet] = await sequelize.query(
    `SELECT places_restantes, statut FROM transport_trips WHERE id=:id AND tenant_code=:code FOR UPDATE`,
    { replacements: { id: tripId, code }, type: sequelize.QueryTypes.SELECT, transaction }
  );
  if (!trajet) return 'Trajet introuvable.';
  if (trajet.statut === 'annule') return 'Ce trajet est annulé.';
  const reste = +trajet.places_restantes || 0;
  if (places > reste) return reste ? `Il ne reste que ${reste} place(s) sur ce trajet.` : 'Ce trajet est complet.';
  await sequelize.query(
    `UPDATE transport_trips SET places_restantes=places_restantes-:p WHERE id=:id AND tenant_code=:code`,
    { replacements: { p: places, id: tripId, code }, transaction }
  );
  return null;
}

router.post('/:tenantCode/bookings', authenticate, verifyTenant, async (req, res) => {
  try {
    const { trip_id, client_nom, client_telephone, places, montant, notes } = req.body;
    const p = Math.round(+places) || 1;
    const code = req.params.tenantCode;
    if (!String(client_nom || '').trim()) return res.status(400).json({ success: false, message: 'Nom du client requis.' });
    // Places retirées et réservation : ensemble, ou rien (jamais plus de places que le véhicule)
    const refus = await sequelize.transaction(async (t) => {
      if (trip_id) {
        const erreur = await prendrePlaces(t, code, trip_id, p);
        if (erreur) return erreur;
      }
      await sequelize.query(
        `INSERT INTO transport_bookings (tenant_code,trip_id,client_nom,client_telephone,places,montant,notes) VALUES(:code,:trip,:nom,:tel,:places,:montant,:notes)`,
        { replacements: { code, trip: trip_id || null, nom: client_nom, tel: client_telephone || null, places: p, montant: +montant || 0, notes: notes || null }, transaction: t }
      );
      return null;
    });
    if (refus) return res.status(409).json({ success: false, message: refus });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.patch('/:tenantCode/bookings/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const { statut } = req.body;
    if (!['en_attente', 'confirme', 'annule'].includes(statut)) return res.status(400).json({ success: false, message: 'Statut invalide.' });
    const code = req.params.tenantCode;
    // Réservation annulée : ses places reviennent au trajet ; rétablie : elles sont reprises
    const refus = await sequelize.transaction(async (t) => {
      const [avant] = await sequelize.query(
        `SELECT statut, trip_id, places FROM transport_bookings WHERE id=:id AND tenant_code=:code FOR UPDATE`,
        { replacements: { id: req.params.id, code }, type: sequelize.QueryTypes.SELECT, transaction: t }
      );
      if (!avant) return 'Réservation introuvable.';
      if (avant.trip_id && statut === 'annule' && avant.statut !== 'annule') {
        await sequelize.query(
          `UPDATE transport_trips SET places_restantes=LEAST(places_total, places_restantes+:p) WHERE id=:id AND tenant_code=:code`,
          { replacements: { p: +avant.places || 1, id: avant.trip_id, code }, transaction: t }
        );
      } else if (avant.trip_id && statut !== 'annule' && avant.statut === 'annule') {
        const erreur = await prendrePlaces(t, code, avant.trip_id, +avant.places || 1);
        if (erreur) return erreur;
      }
      await sequelize.query(`UPDATE transport_bookings SET statut=:statut WHERE id=:id AND tenant_code=:code`, { replacements: { statut, id: req.params.id, code }, transaction: t });
      return null;
    });
    if (refus) return res.status(409).json({ success: false, message: refus });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Réservation supprimée : ses places reviennent au trajet (sauf si déjà annulée)
router.delete('/:tenantCode/bookings/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const code = req.params.tenantCode;
    const trouvee = await sequelize.transaction(async (t) => {
      const [lignes] = await sequelize.query(
        `DELETE FROM transport_bookings WHERE id=:id AND tenant_code=:code RETURNING statut, trip_id, places`,
        { replacements: { id: req.params.id, code }, transaction: t }
      );
      const resa = lignes?.[0];
      if (!resa) return false;
      if (resa.trip_id && resa.statut !== 'annule') {
        await sequelize.query(
          `UPDATE transport_trips SET places_restantes=LEAST(places_total, places_restantes+:p) WHERE id=:id AND tenant_code=:code`,
          { replacements: { p: +resa.places || 1, id: resa.trip_id, code }, transaction: t }
        );
      }
      return true;
    });
    if (!trouvee) return res.status(404).json({ success: false, message: 'Réservation introuvable.' });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── ANNONCES ─────────────────────────────────────────────────────────────────
router.get('/:tenantCode/announcements', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(
      `SELECT * FROM transport_announcements WHERE tenant_code=:code ORDER BY created_at DESC`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, announcements: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/announcements', authenticate, verifyTenant, async (req, res) => {
  try {
    const { titre, contenu, type } = req.body;
    await sequelize.query(
      `INSERT INTO transport_announcements (tenant_code,titre,contenu,type) VALUES(:code,:titre,:contenu,:type)`,
      { replacements: { code: req.params.tenantCode, titre, contenu, type: type || 'general' } }
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/announcements/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`DELETE FROM transport_announcements WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── LIVRAISONS ───────────────────────────────────────────────────────────────
router.get('/:tenantCode/deliveries', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(
      `SELECT d.*, dr.nom as chauffeur_nom, v.immatriculation as vehicule_immat FROM transport_deliveries d LEFT JOIN transport_drivers dr ON d.driver_id=dr.id AND dr.tenant_code=d.tenant_code LEFT JOIN transport_vehicles v ON d.vehicle_id=v.id AND v.tenant_code=d.tenant_code WHERE d.tenant_code=:code ORDER BY d.created_at DESC`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, deliveries: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/deliveries', authenticate, verifyTenant, async (req, res) => {
  try {
    const { client_nom, client_telephone, adresse_collecte, adresse_livraison, description, poids, montant, driver_id, vehicle_id, notes } = req.body;
    await sequelize.query(
      `INSERT INTO transport_deliveries (tenant_code,client_nom,client_telephone,adresse_collecte,adresse_livraison,description,poids,montant,driver_id,vehicle_id,notes) VALUES(:code,:nom,:tel,:collecte,:livraison,:desc,:poids,:montant,:driver,:vehicle,:notes)`,
      { replacements: { code: req.params.tenantCode, nom: client_nom, tel: client_telephone || null, collecte: adresse_collecte, livraison: adresse_livraison, desc: description || null, poids: +poids || 0, montant: +montant || 0, driver: driver_id || null, vehicle: vehicle_id || null, notes: notes || null } }
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.patch('/:tenantCode/deliveries/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const { statut } = req.body;
    await sequelize.query(`UPDATE transport_deliveries SET statut=:statut WHERE id=:id AND tenant_code=:code`, { replacements: { statut, id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/deliveries/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`DELETE FROM transport_deliveries WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});


// ── Modifier une fiche ──
ajouterRoutesModifier(router, [authenticate, verifyTenant], {
  'vehicles': { table: 'transport_vehicles', colonnes: ['immatriculation', 'type_vehicule', 'marque', 'capacite', 'description'], obligatoires: ['immatriculation'] },
  'drivers': { table: 'transport_drivers', colonnes: ['nom', 'prenom', 'telephone', 'permis', 'type_permis', 'salaire', 'notes'], obligatoires: ['nom'] },
  'trips': { table: 'transport_trips', colonnes: ['lieu_depart', 'lieu_arrivee', 'date_depart', 'heure_depart', 'prix', 'places_total', 'notes'],
    obligatoires: ['lieu_depart', 'lieu_arrivee', 'date_depart', 'places_total'],
    // Les places déjà réservées restent réservées quand le nombre de places change
    enPlus: { places_total: 'places_restantes=GREATEST(0, COALESCE(places_restantes,0) + CAST(:places_total AS INTEGER) - COALESCE(places_total,0))' },
    verifier: async ({ id, code, places_total }) => {
      if (places_total === undefined) return null;
      const [t] = await sequelize.query('SELECT places_total - places_restantes AS prises FROM transport_trips WHERE id=:id AND tenant_code=:code',
        { replacements: { id, code }, type: sequelize.QueryTypes.SELECT });
      return t && +places_total < +t.prises ? `${t.prises} place(s) sont déjà réservées sur ce trajet.` : null;
    } },
  'bookings': { table: 'transport_bookings', colonnes: ['client_nom', 'client_telephone', 'montant', 'notes'], obligatoires: ['client_nom'] },
  'deliveries': { table: 'transport_deliveries', colonnes: ['client_nom', 'client_telephone', 'adresse_collecte', 'adresse_livraison', 'description', 'poids', 'montant', 'notes'],
    obligatoires: ['client_nom', 'adresse_collecte', 'adresse_livraison'] },
  'announcements': { table: 'transport_announcements', colonnes: ['titre', 'contenu', 'type'], obligatoires: ['titre', 'contenu'] },
});

// ── Rapport du mois (recettes, dépenses, bénéfice) ──
ajouterRouteRapport(router, [authenticate, verifyTenant], {
  recettes: [
    { label: 'Réservations', table: 'transport_bookings', montant: 'montant', date: 'created_at', where: "statut = 'confirme'" },
    { label: 'Livraisons', table: 'transport_deliveries', montant: 'montant', date: 'created_at', where: "statut = 'livre'" },
  ],
});

// ── Accès des employés (géré par le propriétaire uniquement) ──
ajouterRoutesAccesEmployes(router, [authenticate, verifyTenantProprietaire]);

export default router;
