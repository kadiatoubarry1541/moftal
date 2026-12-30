import { refusDateRendezVous } from '../utils/dateRendezVous.js';
import express from 'express';
import { fillTenantsFromAccounts } from '../utils/tenantSync.js';
import { notifierMembreEtablissement } from '../utils/notificationsEtablissement.js';
import { authenticate } from '../middleware/auth.js';
import { sansContacts } from '../utils/contactsPro.js';
import { sequelize } from '../config/database.js';
import { texteCourt, telephoneValide, dateValide } from '../utils/champsFormulaire.js';
import { ensurePharmacyTable, ensureAppointmentRequestsTable, ensureTenantExtraColumns, ensureReviewsTable, preparerEnvoisPatient, ensureExamsTable } from './clinic-management.js';

const router = express.Router();

// La clinique est prévenue d'une nouvelle demande de rendez-vous (cloche + téléphone)
async function prevenirClinique(tenantCode, message) {
  const [t] = await sequelize.query('SELECT owner_numero_h FROM management_tenants WHERE tenant_code=:code LIMIT 1',
    { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT });
  if (t?.owner_numero_h) await notifierMembreEtablissement(tenantCode, t.owner_numero_h, 'demande_rdv', message, { titre: '📅 Nouvelle demande de rendez-vous', url: `/gestion-clinique/${tenantCode}` });
}

// ─── ROUTES PUBLIQUES (sans auth) ──────────────────────────────────────────

// GET /api/clinic-public/:tenantCode — infos publiques de la clinique
router.get('/:tenantCode', async (req, res) => {
  try {
    const { tenantCode } = req.params;
    // Le site client s'alimente de la gestion interne (et du compte pro si vide)
    await fillTenantsFromAccounts(tenantCode).catch(() => {});
    await ensureTenantExtraColumns();
    const [tenant] = await sequelize.query(
      `SELECT tenant_code, type, name, logo_url, address, phone, email, description, horaires, phone_urgence, valeurs
       FROM management_tenants
       WHERE tenant_code = :code AND type = 'clinic' AND is_active = true
       LIMIT 1`,
      { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    if (!tenant) return res.status(404).json({ success: false, message: 'Clinique introuvable.' });
    res.json({ success: true, clinic: sansContacts(tenant) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// GET /api/clinic-public/:tenantCode/staff — médecins et personnel public
router.get('/:tenantCode/staff', async (req, res) => {
  try {
    const { tenantCode } = req.params;
    const staff = await sequelize.query(
      `SELECT id, nom, prenom, role, service, specialite
       FROM clinic_staff
       WHERE tenant_code = :code AND is_active = true
       ORDER BY role, nom`,
      { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, staff });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// GET /api/clinic-public/:tenantCode/services — liste des services disponibles
router.get('/:tenantCode/services', async (req, res) => {
  try {
    const { tenantCode } = req.params;
    const rows = await sequelize.query(
      `SELECT DISTINCT service FROM clinic_staff
       WHERE tenant_code = :code AND is_active = true AND service IS NOT NULL
       ORDER BY service`,
      { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    const services = rows.map(r => r.service).filter(Boolean);
    res.json({ success: true, services });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// GET /api/clinic-public/:tenantCode/pharmacy-status — la clinique a-t-elle une pharmacie active ?
// Ne renvoie qu'un oui/non (aucun détail de stock, réservé à la Gestion Interne).
router.get('/:tenantCode/pharmacy-status', async (req, res) => {
  try {
    const { tenantCode } = req.params;
    await ensurePharmacyTable();
    const [row] = await sequelize.query(
      `SELECT COUNT(*) as c FROM clinic_pharmacy_stock WHERE tenant_code = :code`,
      { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, hasPharmacy: Number(row?.c || 0) > 0 });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// ─── ESPACE PATIENT (auth requis + doit être enregistré dans cette clinique) ─

// GET /api/clinic-public/:tenantCode/my-portal — vérifier si patient enregistré + données
router.get('/:tenantCode/my-portal', authenticate, async (req, res) => {
  try {
    const { tenantCode } = req.params;
    const numeroH = req.userId;

    // Vérifier si la clinique existe et est active
    const [tenant] = await sequelize.query(
      `SELECT tenant_code, name, logo_url, address, phone, email
       FROM management_tenants WHERE tenant_code = :code AND is_active = true LIMIT 1`,
      { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    if (!tenant) return res.status(404).json({ success: false, message: 'Clinique introuvable.' });

    // Vérifier si ce patient est enregistré dans cette clinique
    const [patient] = await sequelize.query(
      `SELECT * FROM clinic_patients WHERE tenant_code = :code AND LOWER(TRIM(numero_h)) = LOWER(TRIM(:nh)) LIMIT 1`,
      { replacements: { code: tenantCode, nh: numeroH }, type: sequelize.QueryTypes.SELECT }
    );
    if (!patient) {
      return res.status(403).json({
        success: false,
        message: 'Vous n\'êtes pas enregistré dans cette clinique. Contactez l\'accueil pour vous inscrire.',
        not_registered: true
      });
    }

    // Charger les données patient en parallèle
    const [appointments, prescriptions, records, exams, vaccinations] = await Promise.all([
      sequelize.query(
        `SELECT a.*, s.nom as s_nom, s.prenom as s_prenom, s.role as s_role
         FROM clinic_appointments_mgmt a
         LEFT JOIN clinic_staff s ON a.staff_id = s.id
         WHERE a.tenant_code = :code AND a.patient_id = :pid
         ORDER BY a.date_rdv DESC LIMIT 20`,
        { replacements: { code: tenantCode, pid: patient.id }, type: sequelize.QueryTypes.SELECT }
      ).catch(() => []),
      sequelize.query(
        `SELECT p.*, s.nom as s_nom, s.prenom as s_prenom
         FROM clinic_prescriptions p
         LEFT JOIN clinic_staff s ON p.staff_id = s.id
         WHERE p.tenant_code = :code AND p.patient_id = :pid
         ORDER BY p.created_at DESC LIMIT 20`,
        { replacements: { code: tenantCode, pid: patient.id }, type: sequelize.QueryTypes.SELECT }
      ).catch(() => []),
      sequelize.query(
        `SELECT r.*, s.nom as s_nom, s.prenom as s_prenom
         FROM clinic_medical_records r
         LEFT JOIN clinic_staff s ON r.staff_id = s.id
         WHERE r.tenant_code = :code AND r.patient_id = :pid
         ORDER BY r.created_at DESC LIMIT 20`,
        { replacements: { code: tenantCode, pid: patient.id }, type: sequelize.QueryTypes.SELECT }
      ).catch(() => []),
      sequelize.query(
        `SELECT id, categorie, type_examen, resultat, statut, date_prescription, date_resultat FROM clinic_exams
         WHERE tenant_code = :code AND patient_id = :pid ORDER BY created_at DESC LIMIT 20`,
        { replacements: { code: tenantCode, pid: patient.id }, type: sequelize.QueryTypes.SELECT }
      ).catch(() => []),
      sequelize.query(
        `SELECT id, vaccin, dose, date_administration, prochain_rappel FROM clinic_vaccinations
         WHERE tenant_code = :code AND patient_id = :pid ORDER BY date_administration DESC LIMIT 30`,
        { replacements: { code: tenantCode, pid: patient.id }, type: sequelize.QueryTypes.SELECT }
      ).catch(() => []),
    ]);

    // Documents que la clinique lui a envoyés (carte, ordonnance, bilan), du plus récent au plus ancien
    await preparerEnvoisPatient().catch(() => {});
    const envois = await sequelize.query(
      `SELECT e.id, e.type, e.ref_id, e.created_at,
              CASE WHEN e.type = 'ordonnance' THEN (SELECT row_to_json(o) FROM (SELECT p.id, p.numero_ordo, p.medicaments, p.diagnostic, p.notes, p.created_at, s.prenom AS s_prenom, s.nom AS s_nom
                     FROM clinic_prescriptions p LEFT JOIN clinic_staff s ON s.id = p.staff_id WHERE p.id = e.ref_id AND p.tenant_code = e.tenant_code) o)
                   WHEN e.type = 'examen' THEN (SELECT row_to_json(x) FROM (SELECT id, categorie, type_examen, resultat, statut, date_prescription, date_resultat, (fichier IS NOT NULL AND fichier <> '') AS a_fichier
                     FROM clinic_exams WHERE id = e.ref_id AND tenant_code = e.tenant_code) x)
              END AS document
         FROM clinic_envois e
        WHERE e.tenant_code = :code AND e.patient_id = :pid
        ORDER BY e.created_at DESC LIMIT 50`,
      { replacements: { code: tenantCode, pid: patient.id }, type: sequelize.QueryTypes.SELECT }
    ).catch(() => []);

    res.json({ success: true, clinic: tenant, patient, appointments, prescriptions, records, exams, vaccinations, envois });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// GET /api/clinic-public/:tenantCode/my-portal/exams/:id/fichier — le fichier d'un de SES examens
router.get('/:tenantCode/my-portal/exams/:id/fichier', authenticate, async (req, res) => {
  try {
    await ensureExamsTable();
    const [x] = await sequelize.query(
      `SELECT x.fichier FROM clinic_exams x JOIN clinic_patients p ON p.id = x.patient_id AND p.tenant_code = x.tenant_code
        WHERE x.id = :id AND x.tenant_code = :code AND LOWER(TRIM(p.numero_h)) = LOWER(TRIM(:nh)) LIMIT 1`,
      { replacements: { id: parseInt(req.params.id, 10) || 0, code: req.params.tenantCode, nh: req.userId }, type: sequelize.QueryTypes.SELECT }
    );
    if (!x?.fichier) return res.status(404).json({ success: false, message: 'Fichier introuvable.' });
    res.json({ success: true, fichier: x.fichier });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// POST /api/clinic-public/:tenantCode/request-appointment — patient demande un RDV
router.post('/:tenantCode/request-appointment', authenticate, async (req, res) => {
  try {
    const { tenantCode } = req.params;
    const numeroH = req.userId;
    const { service, date_rdv, heure, motif } = req.body;

    const [patient] = await sequelize.query(
      `SELECT * FROM clinic_patients WHERE tenant_code = :code AND LOWER(TRIM(numero_h)) = LOWER(TRIM(:nh)) LIMIT 1`,
      { replacements: { code: tenantCode, nh: numeroH }, type: sequelize.QueryTypes.SELECT }
    );
    if (!patient) return res.status(403).json({ success: false, message: 'Non enregistré dans cette clinique.' });

    if (!date_rdv) return res.status(400).json({ success: false, message: 'Date du rendez-vous requise.' });
    const refusDate = refusDateRendezVous(date_rdv);
    if (refusDate) return res.status(400).json({ success: false, message: refusDate });

    const [rows] = await sequelize.query(
      `INSERT INTO clinic_appointments_mgmt (tenant_code, patient_id, service, date_rdv, heure, motif, statut)
       VALUES (:code, :pid, :svc, :date, :heure, :motif, 'pending')
       RETURNING *`,
      { replacements: { code: tenantCode, pid: patient.id, svc: service || null, date: date_rdv, heure: heure || null, motif: motif || null }, type: sequelize.QueryTypes.INSERT }
    );
    await prevenirClinique(tenantCode, `${[patient.prenom, patient.nom].filter(Boolean).join(' ')} — ${service || 'rendez-vous'} le ${String(date_rdv).slice(0, 10).split('-').reverse().join('/')}`);
    res.json({ success: true, appointment: rows[0] });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// POST /api/clinic-public/:tenantCode/quick-request — demande de RDV pour un visiteur
// qui n'est pas encore patient enregistré (pas d'authentification requise)
router.post('/:tenantCode/quick-request', async (req, res) => {
  try {
    const { tenantCode } = req.params;
    await ensureAppointmentRequestsTable();
    const nom = texteCourt(req.body?.nom, 150);
    const telephone = texteCourt(req.body?.telephone, 50);
    const service = texteCourt(req.body?.service, 100);
    const date_souhaitee = texteCourt(req.body?.date_souhaitee, 30);
    const motif = texteCourt(req.body?.motif, 2000);
    if (!nom || !telephone) return res.status(400).json({ success: false, message: 'Nom et téléphone requis.' });
    const refusDate = refusDateRendezVous(date_souhaitee);
    if (refusDate) return res.status(400).json({ success: false, message: refusDate });
    if (!telephoneValide(telephone)) return res.status(400).json({ success: false, message: 'Numéro de téléphone invalide.' });
    if (date_souhaitee && !dateValide(date_souhaitee)) return res.status(400).json({ success: false, message: 'Date invalide.' });
    // Seulement pour une clinique qui existe et est active (pas de demandes vers un code inventé)
    const [clinique] = await sequelize.query(
      `SELECT tenant_code FROM management_tenants WHERE tenant_code = :code AND is_active = true LIMIT 1`,
      { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    if (!clinique) return res.status(404).json({ success: false, message: 'Clinique introuvable.' });
    const [rows] = await sequelize.query(
      `INSERT INTO clinic_appointment_requests (tenant_code, nom, telephone, service, date_souhaitee, motif)
       VALUES (:code, :nom, :tel, :svc, :date, :motif) RETURNING *`,
      { replacements: { code: tenantCode, nom, tel: telephone, svc: service || null, date: date_souhaitee || null, motif: motif || null }, type: sequelize.QueryTypes.INSERT }
    );
    await prevenirClinique(tenantCode, `${nom} (${telephone}) — ${service || 'rendez-vous'}`);
    res.json({ success: true, request: rows[0] });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// ─── AVIS PATIENTS (publics) ────────────────────────────────────────────────

// GET les avis approuvés + note moyenne, visibles sur la vitrine
router.get('/:tenantCode/reviews', async (req, res) => {
  try {
    const { tenantCode } = req.params;
    await ensureReviewsTable();
    const reviews = await sequelize.query(
      `SELECT nom_patient, note, commentaire, created_at FROM clinic_reviews WHERE tenant_code=:code AND statut='approuve' ORDER BY created_at DESC LIMIT 30`,
      { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    const [avg] = await sequelize.query(
      `SELECT AVG(note)::numeric(10,1) as moyenne, COUNT(*) as total FROM clinic_reviews WHERE tenant_code=:code AND statut='approuve'`,
      { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, reviews, moyenne: +(avg?.moyenne || 0), total: +(avg?.total || 0) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// POST un nouvel avis (authentification requise pour éviter le spam, un patient Moftal)
router.post('/:tenantCode/reviews', authenticate, async (req, res) => {
  try {
    const { tenantCode } = req.params;
    await ensureReviewsTable();
    const { nom_patient, note, commentaire } = req.body;
    const n = +note;
    if (!n || n < 1 || n > 5) return res.status(400).json({ success: false, message: 'Note invalide (1 à 5).' });
    const [rows] = await sequelize.query(
      `INSERT INTO clinic_reviews (tenant_code, nom_patient, numero_h, note, commentaire) VALUES (:code, :nom, :nh, :note, :com) RETURNING *`,
      { replacements: { code: tenantCode, nom: nom_patient || null, nh: req.userId, note: n, com: commentaire || null }, type: sequelize.QueryTypes.INSERT }
    );
    res.json({ success: true, review: rows[0], message: 'Merci ! Votre avis sera visible après validation.' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

export default router;
