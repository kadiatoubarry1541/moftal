import { uneSeuleFois } from '../utils/uneSeuleFois.js';
import express from 'express';
import { syncAccountFromTenant } from '../utils/tenantSync.js';
import { authenticate } from '../middleware/auth.js';
import { sequelize } from '../config/database.js';
import { enforceGestionAccess } from '../middleware/gestionAccessGuard.js';
import { attraperErreursAsync } from '../utils/routerAsync.js';
import { noterEncaissement, preparerEncaissements, tableEncaissements } from '../utils/encaissements.js';
import { ajouterRouteRapport } from '../utils/routeRapport.js';
import { avecAccesEmployes, ajouterRoutesAccesEmployes } from '../utils/accesEmployes.js';
import { numeroHComplet } from './schoolCoursBibliotheque.js';
import { photoDepuisFormulaire } from '../services/fichiersBase.js';
import { trouverOuPreparerPersonne, nommerComptePrepare } from '../services/comptesProvisoires.js';
import { notifierMembreEtablissement } from '../utils/notificationsEtablissement.js';
import { prochainNumero } from '../utils/prochainNumero.js';
import { enregistrerParametres } from '../utils/routeParametres.js';

const router = attraperErreursAsync(express.Router());

// Employés autorisés par le propriétaire (voir utils/accesEmployes.js)
const verifyTenant = avecAccesEmployes(verifyTenantProprietaire);

export async function ensureStaffExtraColumns() {
  return uneSeuleFois('clinic-management:ensureStaffExtraColumns', async () => {
  await sequelize.query(`ALTER TABLE clinic_staff ADD COLUMN IF NOT EXISTS numero_h VARCHAR(50);`);
  });
}

// Vérifie que le tenant appartient à l'utilisateur connecté (propriétaire, membre du
// personnel relié à son compte Moftal, ou admin plateforme). req.myRole indique le
// rôle utilisé côté frontend pour limiter les sections visibles (droits par rôle).
async function verifyTenantProprietaire(req, res, next) {
  const { tenantCode } = req.params;
  const role = req.user?.role || '';
  const isAdminUser = !!(req.user?.isMasterAdmin || role === 'admin' || role === 'super-admin');
  try {
    if (isAdminUser) {
      const [tenant] = await sequelize.query(`SELECT * FROM management_tenants WHERE tenant_code = :code LIMIT 1`, { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT });
      req.tenant = tenant || { tenant_code: tenantCode, name: 'Clinique Admin', type: 'clinic', owner_numero_h: 'ADMIN-G7', is_active: true };
      req.myRole = 'Admin';
      req.estProprietaireClinique = true;
      return next();
    }
    const [tenant] = await sequelize.query(`SELECT * FROM management_tenants WHERE tenant_code = :code AND owner_numero_h = :n LIMIT 1`, { replacements: { code: tenantCode, n: req.userId }, type: sequelize.QueryTypes.SELECT });
    if (tenant) {
      req.tenant = tenant;
      req.myRole = 'Admin';
      req.estProprietaireClinique = true;
      return enforceGestionAccess(req, res, next);
    }
    // Pas le propriétaire : vérifier si connecté en tant que membre du personnel
    await ensureStaffExtraColumns();
    const [staffMember] = await sequelize.query(
      `SELECT s.*, t.* FROM clinic_staff s JOIN management_tenants t ON t.tenant_code = s.tenant_code
       WHERE s.tenant_code = :code AND LOWER(TRIM(s.numero_h)) = LOWER(TRIM(:n)) AND s.is_active = true LIMIT 1`,
      { replacements: { code: tenantCode, n: String(req.userId || '') }, type: sequelize.QueryTypes.SELECT }
    );
    if (!staffMember) return res.status(403).json({ success: false, message: 'Accès refusé à cet espace clinique.' });
    req.tenant = staffMember;
    // Le rôle « Admin » est réservé au propriétaire : un membre du personnel garde son
    // rôle métier (jamais les droits du propriétaire, même si sa fiche dit « Admin »).
    const roleStaff = staffMember.role && staffMember.role !== 'Admin' ? staffMember.role : 'Autre';
    req.myRole = roleStaff;
    req.estPersonnelClinique = true;
    return enforceGestionAccess(req, res, next);
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// Actions réservées au propriétaire (ou à l'admin plateforme) : paramètres de
// l'établissement (nom, logo, contact) et gestion des accès employés.
// Un membre du personnel (clinic_staff) garde l'accès au travail courant de la clinique.
// Un co-responsable (accès « total », utils/accesEmployes.js) compte comme propriétaire.
function exigerProprietaire(req, res, next) {
  if (req.estProprietaireClinique && !req.estPersonnelClinique && (!req.employe || req.employe.niveau === 'total')) return next();
  return res.status(403).json({ success: false, message: "Seul le propriétaire de l'établissement peut faire cette action." });
}

// Gestion du personnel : refusée aux membres du personnel (clinic_staff), quel que
// soit le rôle inscrit sur leur fiche ; le propriétaire et ses employés à accès
// complet (utils/accesEmployes.js) la gardent.
function refuserPersonnel(req, res, next) {
  if (req.estPersonnelClinique) {
    return res.status(403).json({ success: false, message: "Seul le propriétaire de l'établissement peut gérer le personnel." });
  }
  return next();
}

// GET /api/clinic-mgmt/:tenantCode/info
router.get('/:tenantCode/info', authenticate, verifyTenant, async (req, res) => {
  res.json({ success: true, tenant: req.tenant, myRole: req.myRole });
});

// Ajoute les colonnes horaires/téléphone d'urgence si elles n'existent pas encore
export async function ensureTenantExtraColumns() {
  return uneSeuleFois('clinic-management:ensureTenantExtraColumns', async () => {
  await sequelize.query(`
    ALTER TABLE management_tenants ADD COLUMN IF NOT EXISTS horaires TEXT;
    ALTER TABLE management_tenants ADD COLUMN IF NOT EXISTS phone_urgence VARCHAR(50);
    ALTER TABLE management_tenants ADD COLUMN IF NOT EXISTS valeurs JSONB;
  `);
  });
}

// PUT /api/clinic-mgmt/:tenantCode/settings — mise à jour nom, logo, contact
router.put('/:tenantCode/settings', authenticate, verifyTenant, exigerProprietaire, enregistrerParametres);

// GET /api/clinic-mgmt/:tenantCode/dashboard
router.get('/:tenantCode/dashboard', authenticate, verifyTenant, async (req, res) => {
  try {
    const code = req.params.tenantCode;
    await ensureInvoicesTable();
    await preparerEncaissements();
    const q = (sql, rep) => sequelize.query(sql, { replacements: rep, type: sequelize.QueryTypes.SELECT }).then(r => r[0]).catch(() => ({ c: 0, t: 0 }));
    // Mêmes recettes que le rapport du mois : paiements + factures encaissées
    const recettes = (depuis) => q(`SELECT COALESCE(SUM(montant),0) as t FROM (
        SELECT montant FROM clinic_payments_mgmt WHERE tenant_code=:code AND COALESCE(date_paiement, created_at) >= ${depuis}
        UNION ALL
        SELECT montant FROM ${tableEncaissements('clinic_invoices', 'COALESCE(f.date_facture, f.created_at)')} WHERE tenant_code=:code AND date_encaisse >= ${depuis}
      ) r`, { code });
    const [pCount, sCount, aToday, aPending, revenue, rToday, pToday, urgences, recentPats] = await Promise.all([
      q(`SELECT COUNT(*) as c FROM clinic_patients WHERE tenant_code=:code`, { code }),
      q(`SELECT COUNT(*) as c FROM clinic_staff WHERE tenant_code=:code AND is_active=true`, { code }),
      q(`SELECT COUNT(*) as c FROM clinic_appointments_mgmt WHERE tenant_code=:code AND date_rdv=CURRENT_DATE`, { code }),
      q(`SELECT COUNT(*) as c FROM clinic_appointments_mgmt WHERE tenant_code=:code AND statut='pending'`, { code }),
      recettes("DATE_TRUNC('month',CURRENT_DATE)"),
      recettes('CURRENT_DATE'),
      q(`SELECT COUNT(*) as c FROM clinic_patients WHERE tenant_code=:code AND DATE(created_at)=CURRENT_DATE`, { code }),
      q(`SELECT COUNT(*) as c FROM clinic_appointments_mgmt WHERE tenant_code=:code AND service='Urgences' AND statut NOT IN ('done','cancelled')`, { code }),
      sequelize.query(`SELECT * FROM clinic_patients WHERE tenant_code=:code ORDER BY created_at DESC LIMIT 6`, { replacements: { code }, type: sequelize.QueryTypes.SELECT }).catch(() => []),
    ]);
    res.json({ success: true, stats: {
      patients: +(pCount.c||0), staff: +(sCount.c||0),
      appointmentsToday: +(aToday.c||0), appointmentsPending: +(aPending.c||0),
      revenueMonth: +(revenue.t||0), revenueToday: +(rToday.t||0),
      patientsToday: +(pToday.c||0), urgences: +(urgences.c||0)
    }, recentPatients: recentPats });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── PATIENTS ───────────────────────────────────────────────────────────────

router.get('/:tenantCode/patients', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureInvoicesTable();
    const { search, groupe_sanguin } = req.query;
    let q = `SELECT p.*, COALESCE(d.solde_du,0) as solde_du FROM clinic_patients p
      LEFT JOIN (
        SELECT patient_id, SUM(total - COALESCE(montant_paye,0)) as solde_du
        FROM clinic_invoices WHERE tenant_code=:code AND statut != 'paye' GROUP BY patient_id
      ) d ON d.patient_id = p.id
      WHERE p.tenant_code=:code`;
    if (search) q += ` AND (p.nom ILIKE :s OR p.prenom ILIKE :s OR p.numero_matricule ILIKE :s OR p.telephone ILIKE :s)`;
    if (groupe_sanguin) q += ` AND p.groupe_sanguin = :gs`;
    q += ` ORDER BY p.nom`;
    const patients = await sequelize.query(q, { replacements: { code: req.params.tenantCode, s: `%${search || ''}%`, gs: groupe_sanguin || '' }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, patients });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Numéro de patient : suit le plus grand numéro déjà donné (jamais le nombre de
// patients, qui redonnerait un numéro existant après une suppression). Le verrou
// empêche deux enregistrements simultanés de prendre le même numéro.
export async function prochainMatricule(code, transaction) {
  await sequelize.query(`SELECT pg_advisory_xact_lock(hashtext('clinic_patients:' || :code))`, { replacements: { code }, transaction });
  const prefixe = `PAT-${code.slice(-4)}-`;
  const [row] = await sequelize.query(
    `SELECT COALESCE(MAX(CAST(SUBSTRING(numero_matricule FROM '([0-9]+)$') AS INTEGER)), 0) AS n
     FROM clinic_patients WHERE tenant_code=:code AND numero_matricule LIKE :motif`,
    { replacements: { code, motif: `${prefixe}%` }, type: sequelize.QueryTypes.SELECT, transaction }
  );
  return `${prefixe}${String(+row.n + 1).padStart(4, '0')}`;
}

// Photo du patient : facultative, enregistrée dans la base (table fichiers), montrée sur sa carte
let photoPatientPrete = null;
const preparerPhotoPatient = () => (photoPatientPrete ||= sequelize.query(
  `ALTER TABLE clinic_patients ADD COLUMN IF NOT EXISTS photo_url TEXT`
).catch((e) => { photoPatientPrete = null; throw e; }));

router.post('/:tenantCode/patients', authenticate, verifyTenant, async (req, res) => {
  try {
    const { nom, prenom, date_naissance, sexe, telephone, adresse, groupe_sanguin, allergies, numero_h } = req.body;
    const code = req.params.tenantCode;
    await preparerPhotoPatient();
    const photo = await photoDepuisFormulaire(req.body.photo_url, { proprietaire: code, usage: 'photo-patient' });
    // Vérifier doublon numeroH dans cette clinique
    if (numero_h) {
      const [existing] = await sequelize.query(
        `SELECT id FROM clinic_patients WHERE tenant_code=:code AND numero_h=:nh LIMIT 1`,
        { replacements: { code, nh: numero_h }, type: sequelize.QueryTypes.SELECT }
      );
      if (existing) return res.status(400).json({ success: false, message: 'Ce numéro Moftal est déjà enregistré dans cette clinique.' });
    }
    const rows = await sequelize.transaction(async (transaction) => {
      const mat = await prochainMatricule(code, transaction);
      const [r] = await sequelize.query(
        `INSERT INTO clinic_patients (tenant_code,nom,prenom,date_naissance,sexe,telephone,adresse,groupe_sanguin,allergies,numero_matricule,numero_h,photo_url)
         VALUES(:code,:nom,:prenom,:dob,:sexe,:tel,:adr,:gs,:alg,:mat,:nh,:photo) RETURNING *`,
        { replacements: { code, nom, prenom, dob: date_naissance || null, sexe, tel: telephone, adr: adresse, gs: groupe_sanguin, alg: allergies, mat, nh: numero_h || null, photo }, type: sequelize.QueryTypes.INSERT, transaction }
      );
      return r;
    });
    res.json({ success: true, patient: rows[0] });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/patients/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const { nom, prenom, date_naissance, sexe, telephone, adresse, groupe_sanguin, allergies } = req.body;
    await preparerPhotoPatient();
    // Une photo vide n'efface jamais la photo enregistrée
    const photo = await photoDepuisFormulaire(req.body.photo_url, { proprietaire: req.params.tenantCode, usage: 'photo-patient' });
    await sequelize.query(
      `UPDATE clinic_patients SET nom=:nom,prenom=:prenom,date_naissance=:dob,sexe=:sexe,telephone=:tel,adresse=:adr,groupe_sanguin=:gs,allergies=:alg,
         photo_url=COALESCE(:photo,photo_url) WHERE id=:id AND tenant_code=:code`,
      { replacements: { nom, prenom, dob: date_naissance ? String(date_naissance).slice(0, 10) : null, sexe, tel: telephone, adr: adresse, gs: groupe_sanguin, alg: allergies, photo, id: req.params.id, code: req.params.tenantCode } }
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/patients/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`DELETE FROM clinic_patients WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});


// ─── ENVOI AU PATIENT (carte, ordonnance, bilan) ─────────────────────────────
// Rien n'est obligatoire : le professionnel choisit ce qu'il envoie. Le patient
// le reçoit dans sa cloche (et sur son téléphone) et le retrouve dans son
// espace patient, rubrique « Documents reçus ».
let envoisPrets = null;
export const preparerEnvoisPatient = () => (envoisPrets ||= sequelize.query(`
  CREATE TABLE IF NOT EXISTS clinic_envois (
    id          SERIAL PRIMARY KEY,
    tenant_code VARCHAR(50) NOT NULL,
    patient_id  INTEGER NOT NULL,
    numero_h    VARCHAR(60) NOT NULL,
    type        VARCHAR(20) NOT NULL,
    ref_id      INTEGER,
    created_at  TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS clinic_envois_patient ON clinic_envois (tenant_code, numero_h);
`).catch((e) => { envoisPrets = null; throw e; }));

const LIBELLES_ENVOI = { carte: 'votre carte patient', ordonnance: 'une ordonnance', examen: 'un résultat d\'examen (bilan)' };

router.post('/:tenantCode/patients/:id/envoyer', authenticate, verifyTenant, async (req, res) => {
  try {
    const code = req.params.tenantCode;
    const type = String(req.body?.type || '');
    if (!LIBELLES_ENVOI[type]) return res.status(400).json({ success: false, message: 'Document inconnu.' });
    await preparerEnvoisPatient();
    const [patient] = await sequelize.query(
      `SELECT * FROM clinic_patients WHERE id=:id AND tenant_code=:code LIMIT 1`,
      { replacements: { id: req.params.id, code }, type: sequelize.QueryTypes.SELECT }
    );
    if (!patient) return res.status(404).json({ success: false, message: 'Patient introuvable.' });

    // Le document envoyé doit être celui de CE patient, dans CETTE clinique
    let refId = null;
    if (type !== 'carte') {
      const table = type === 'ordonnance' ? 'clinic_prescriptions' : 'clinic_exams';
      if (type === 'examen') await ensureExamsTable();
      const [doc] = await sequelize.query(
        `SELECT id FROM ${table} WHERE id=:rid AND tenant_code=:code AND patient_id=:pid LIMIT 1`,
        { replacements: { rid: parseInt(req.body.ref_id, 10) || 0, code, pid: patient.id }, type: sequelize.QueryTypes.SELECT }
      );
      if (!doc) return res.status(404).json({ success: false, message: 'Document introuvable pour ce patient.' });
      refId = doc.id;
    }

    // Son compte Moftal : celui déjà relié, sinon par son téléphone (compte préparé s'il n'en a pas)
    let nh = String(patient.numero_h || '').trim();
    if (!nh) {
      if (!String(patient.telephone || '').trim()) {
        return res.status(400).json({ success: false, message: 'Ajoutez d\'abord le téléphone du patient sur sa fiche : c\'est là qu\'il recevra ses documents.' });
      }
      const trouve = await trouverOuPreparerPersonne(patient.telephone);
      if (!trouve.personne) return res.status(trouve.statut || 400).json({ success: false, message: trouve.erreur || 'Téléphone du patient invalide.' });
      nh = trouve.personne.numero_h;
      const [autre] = await sequelize.query(
        `SELECT id FROM clinic_patients WHERE tenant_code=:code AND LOWER(TRIM(numero_h))=LOWER(TRIM(:nh)) AND id<>:id LIMIT 1`,
        { replacements: { code, nh, id: patient.id }, type: sequelize.QueryTypes.SELECT }
      );
      if (autre) return res.status(409).json({ success: false, message: 'Ce téléphone est déjà celui d\'un autre patient de votre clinique.' });
      await sequelize.query(`UPDATE clinic_patients SET numero_h=:nh WHERE id=:id AND tenant_code=:code`, { replacements: { nh, id: patient.id, code } });
    }

    await sequelize.query(
      `INSERT INTO clinic_envois (tenant_code, patient_id, numero_h, type, ref_id) VALUES (:code, :pid, :nh, :type, :rid)`,
      { replacements: { code, pid: patient.id, nh, type, rid: refId } }
    );
    const nomClinique = req.tenant?.name || 'Votre clinique';
    const recu = await notifierMembreEtablissement(code, nh, 'clinic_patient',
      `${nomClinique} vous a envoyé ${LIBELLES_ENVOI[type]}. Ouvrez votre espace patient pour le voir.`,
      { titre: `🩺 ${nomClinique}`, url: `/clinique/${code}/espace-patient` });
    if (!recu) return res.status(500).json({ success: false, message: 'Le document est enregistré, mais la notification n\'a pas pu partir. Réessayez.' });
    res.json({ success: true, numero_h: nh });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── PERSONNEL ──────────────────────────────────────────────────────────────

router.get('/:tenantCode/staff', authenticate, verifyTenant, async (req, res) => {
  try {
    const staff = await sequelize.query(`SELECT * FROM clinic_staff WHERE tenant_code=:code AND is_active=true ORDER BY nom`, { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, staff });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/staff', authenticate, verifyTenant, refuserPersonnel, async (req, res) => {
  try {
    await ensureStaffExtraColumns();
    const { nom, prenom, role, service, specialite, telephone, email, numero_h } = req.body;
    const code = req.params.tenantCode;
    // NuméroH complet du compte Moftal (ex. saisie sans le compteur final) pour que
    // ce membre du personnel puisse ensuite se connecter à la gestion.
    let nh = numero_h ? await numeroHComplet(numero_h) : null;
    if (!String(nom || '').trim() || !String(prenom || '').trim() || !role) {
      return res.status(400).json({ success: false, message: 'Nom, prénom et rôle obligatoires.' });
    }
    // Sans NuméroH : le téléphone (ou l'e-mail) suffit. La personne qui n'a pas de
    // compte Moftal en reçoit un, préparé à son nom : elle choisit son mot de
    // passe à sa première connexion, par le lien de l'application.
    if (!nh && String(telephone || email || '').trim()) {
      const trouve = await trouverOuPreparerPersonne(String(telephone || email).trim());
      if (!trouve.personne) return res.status(trouve.statut || 400).json({ success: false, message: trouve.erreur || 'Téléphone ou e-mail invalide.' });
      nh = trouve.personne.numero_h;
      await nommerComptePrepare(nh, prenom, nom);
    }
    // Jamais deux fois la même personne dans le personnel (même téléphone ou même compte)
    const tel9 = String(telephone || '').replace(/[^0-9]/g, '').slice(-9);
    const [doublon] = await sequelize.query(
      `SELECT prenom, nom FROM clinic_staff WHERE tenant_code=:code AND is_active=true
         AND ((:tel <> '' AND RIGHT(REGEXP_REPLACE(COALESCE(telephone,''), '[^0-9]', '', 'g'), 9) = :tel)
           OR (:nh <> '' AND LOWER(TRIM(COALESCE(numero_h,''))) = LOWER(TRIM(:nh)))) LIMIT 1`,
      { replacements: { code, tel: tel9.length >= 8 ? tel9 : '', nh: nh || '' }, type: sequelize.QueryTypes.SELECT }
    );
    if (doublon) return res.status(409).json({ success: false, message: `Cette personne est déjà dans votre personnel (${[doublon.prenom, doublon.nom].filter(Boolean).join(' ')}) : une personne n'est jamais enregistrée deux fois.` });
    // Numéro suivant le plus grand déjà donné (le compte des lignes redonnait un
    // matricule déjà pris après une suppression)
    const mat = await prochainNumero('clinic_staff', code, `STAFF-${code.slice(-4)}-`, 3);
    const [rows] = await sequelize.query(
      `INSERT INTO clinic_staff (tenant_code,nom,prenom,role,service,specialite,telephone,email,matricule,numero_h) VALUES(:code,:nom,:prenom,:role,:svc,:spec,:tel,:email,:mat,:nh) RETURNING *`,
      { replacements: { code, nom, prenom, role, svc: service, spec: specialite, tel: telephone, email, mat, nh: nh || null }, type: sequelize.QueryTypes.INSERT }
    );
    res.json({ success: true, staff: rows[0] });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/staff/:id', authenticate, verifyTenant, refuserPersonnel, async (req, res) => {
  try {
    await ensureStaffExtraColumns();
    const code = req.params.tenantCode;
    const texte = (v) => String(v ?? '').trim();
    const f = Object.fromEntries(['nom', 'prenom', 'role', 'service', 'specialite', 'telephone', 'email'].map((c) => [c, texte(req.body?.[c]) || null]));
    if (!f.nom || !f.prenom || !f.role) return res.status(400).json({ success: false, message: 'Nom, prénom et rôle obligatoires.' });
    const [avant] = await sequelize.query(`SELECT numero_h, telephone, email FROM clinic_staff WHERE id=:id AND tenant_code=:code AND is_active=true`,
      { replacements: { id: req.params.id, code }, type: sequelize.QueryTypes.SELECT });
    if (!avant) return res.status(404).json({ success: false, message: 'Membre du personnel introuvable.' });
    // Téléphone ou e-mail corrigé : si la personne n'a pas encore son vrai compte
    // Moftal, sa fiche est reliée au compte du nouveau contact (sinon elle ne pourrait
    // pas se connecter). Un vrai compte déjà relié n'est jamais remplacé.
    let nh = avant.numero_h || null;
    const change = texte(avant.telephone) !== texte(f.telephone) || texte(avant.email) !== texte(f.email);
    if ((!nh || (change && nh.startsWith('TMP-'))) && (f.telephone || f.email)) {
      const trouve = await trouverOuPreparerPersonne(f.telephone || f.email);
      if (!trouve.personne) return res.status(trouve.statut || 400).json({ success: false, message: trouve.erreur || 'Téléphone ou e-mail invalide.' });
      nh = trouve.personne.numero_h;
      await nommerComptePrepare(nh, f.prenom, f.nom);
    }
    const tel9 = texte(f.telephone).replace(/[^0-9]/g, '').slice(-9);
    const [doublon] = await sequelize.query(
      `SELECT prenom, nom FROM clinic_staff WHERE tenant_code=:code AND is_active=true AND id<>:id
         AND ((:tel <> '' AND RIGHT(REGEXP_REPLACE(COALESCE(telephone,''), '[^0-9]', '', 'g'), 9) = :tel)
           OR (:nh <> '' AND LOWER(TRIM(COALESCE(numero_h,''))) = LOWER(TRIM(:nh)))) LIMIT 1`,
      { replacements: { code, id: req.params.id, tel: tel9.length >= 8 ? tel9 : '', nh: nh || '' }, type: sequelize.QueryTypes.SELECT }
    );
    if (doublon) return res.status(409).json({ success: false, message: `Ce contact est déjà celui de ${[doublon.prenom, doublon.nom].filter(Boolean).join(' ')} dans votre personnel.` });
    const [rows] = await sequelize.query(
      `UPDATE clinic_staff SET nom=:nom,prenom=:prenom,role=:role,service=:service,specialite=:specialite,telephone=:telephone,email=:email,numero_h=:nh
        WHERE id=:id AND tenant_code=:code RETURNING *`,
      { replacements: { ...f, nh, id: req.params.id, code } }
    );
    res.json({ success: true, staff: rows[0] });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/staff/:id', authenticate, verifyTenant, refuserPersonnel, async (req, res) => {
  try {
    await sequelize.query(`UPDATE clinic_staff SET is_active=false WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── RENDEZ-VOUS ────────────────────────────────────────────────────────────

router.get('/:tenantCode/appointments', authenticate, verifyTenant, async (req, res) => {
  try {
    const { statut } = req.query;
    let q = `SELECT a.*,p.nom as p_nom,p.prenom as p_prenom,p.telephone as p_tel,s.nom as s_nom,s.prenom as s_prenom FROM clinic_appointments_mgmt a LEFT JOIN clinic_patients p ON a.patient_id=p.id AND p.tenant_code=a.tenant_code LEFT JOIN clinic_staff s ON a.staff_id=s.id AND s.tenant_code=a.tenant_code WHERE a.tenant_code=:code`;
    if (statut) q += ` AND a.statut=:statut`;
    q += ` ORDER BY a.date_rdv DESC, a.heure`;
    const appts = await sequelize.query(q, { replacements: { code: req.params.tenantCode, statut }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, appointments: appts });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/appointments', authenticate, verifyTenant, async (req, res) => {
  try {
    const { patient_id, staff_id, service, date_rdv, heure, motif, force } = req.body;
    const code = req.params.tenantCode;
    // Agenda médecin : empêcher la double réservation au même créneau, sauf si l'utilisateur confirme explicitement (force)
    if (staff_id && date_rdv && heure && !force) {
      const [clash] = await sequelize.query(
        `SELECT a.id, p.nom as p_nom, p.prenom as p_prenom FROM clinic_appointments_mgmt a LEFT JOIN clinic_patients p ON a.patient_id=p.id AND p.tenant_code=a.tenant_code
         WHERE a.tenant_code=:code AND a.staff_id=:sid AND a.date_rdv=:date AND a.heure=:heure AND a.statut NOT IN ('cancelled') LIMIT 1`,
        { replacements: { code, sid: staff_id, date: date_rdv, heure }, type: sequelize.QueryTypes.SELECT }
      );
      if (clash) return res.status(409).json({ success: false, message: `Ce médecin a déjà un rendez-vous à cette heure (${clash.p_prenom || ''} ${clash.p_nom || ''}).`, conflict: true });
    }
    const [rows] = await sequelize.query(
      `INSERT INTO clinic_appointments_mgmt (tenant_code,patient_id,staff_id,service,date_rdv,heure,motif) VALUES(:code,:pid,:sid,:svc,:date,:heure,:motif) RETURNING *`,
      { replacements: { code, pid: patient_id, sid: staff_id || null, svc: service, date: date_rdv, heure, motif }, type: sequelize.QueryTypes.INSERT }
    );
    res.json({ success: true, appointment: rows[0] });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/appointments/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const { statut, notes } = req.body;
    // Changer le statut ne doit pas effacer les notes déjà écrites
    await sequelize.query(`UPDATE clinic_appointments_mgmt SET statut=COALESCE(:statut,statut),notes=COALESCE(:notes,notes) WHERE id=:id AND tenant_code=:code`, { replacements: { statut: statut || null, notes: notes ?? null, id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── ORDONNANCES ─────────────────────────────────────────────────────────────

router.get('/:tenantCode/prescriptions', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(
      `SELECT p.*,pt.nom as p_nom,pt.prenom as p_prenom,s.nom as s_nom FROM clinic_prescriptions p LEFT JOIN clinic_patients pt ON p.patient_id=pt.id AND pt.tenant_code=p.tenant_code LEFT JOIN clinic_staff s ON p.staff_id=s.id AND s.tenant_code=p.tenant_code WHERE p.tenant_code=:code ORDER BY p.created_at DESC`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, prescriptions: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/prescriptions', authenticate, verifyTenant, async (req, res) => {
  try {
    const { patient_id, staff_id, medicaments, diagnostic, notes } = req.body;
    if (!patient_id) return res.status(400).json({ success: false, message: 'Choisissez le patient.' });
    if (!(Array.isArray(medicaments) && medicaments.length) && !String(diagnostic || '').trim()) return res.status(400).json({ success: false, message: 'Ajoutez au moins un médicament ou un diagnostic.' });
    const code = req.params.tenantCode;
    const num = await prochainNumero('clinic_prescriptions', code, `ORD-${new Date().getFullYear()}-`, 4);
    const [rows] = await sequelize.query(
      `INSERT INTO clinic_prescriptions (tenant_code,patient_id,staff_id,medicaments,diagnostic,notes,numero_ordo,pharma_statut)
       VALUES(:code,:pid,:sid,:meds::jsonb,:diag,:notes,:num,'en_attente') RETURNING *`,
      { replacements: { code, pid: patient_id, sid: staff_id || null, meds: JSON.stringify(medicaments || []), diag: diagnostic, notes, num }, type: sequelize.QueryTypes.INSERT }
    );
    res.json({ success: true, prescription: rows[0] });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── DOSSIERS MÉDICAUX ───────────────────────────────────────────────────────

router.get('/:tenantCode/records', authenticate, verifyTenant, async (req, res) => {
  try {
    const { patient_id } = req.query;
    let q = `SELECT r.*,p.nom as p_nom,p.prenom as p_prenom,s.nom as s_nom FROM clinic_medical_records r LEFT JOIN clinic_patients p ON r.patient_id=p.id AND p.tenant_code=r.tenant_code LEFT JOIN clinic_staff s ON r.staff_id=s.id AND s.tenant_code=r.tenant_code WHERE r.tenant_code=:code`;
    if (patient_id) q += ` AND r.patient_id=:pid`;
    q += ` ORDER BY r.date_visite DESC`;
    const rows = await sequelize.query(q, { replacements: { code: req.params.tenantCode, pid: patient_id }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, records: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/records', authenticate, verifyTenant, async (req, res) => {
  try {
    const { patient_id, staff_id, type_consultation, diagnostic, traitement, poids, tension, temperature } = req.body;
    if (!patient_id) return res.status(400).json({ success: false, message: 'Choisissez le patient.' });
    const [rows] = await sequelize.query(
      `INSERT INTO clinic_medical_records (tenant_code,patient_id,staff_id,type_consultation,diagnostic,traitement,poids,tension,temperature) VALUES(:code,:pid,:sid,:type,:diag,:trait,:poids,:tension,:temp) RETURNING *`,
      { replacements: { code: req.params.tenantCode, pid: patient_id, sid: staff_id || null, type: type_consultation, diag: diagnostic, trait: traitement, poids: poids || null, tension, temp: temperature || null }, type: sequelize.QueryTypes.INSERT }
    );
    res.json({ success: true, record: rows[0] });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── EXAMENS : LABORATOIRE & IMAGERIE MÉDICALE ─────────────────────────────

export async function ensureExamsTable() {
  return uneSeuleFois('clinic-management:ensureExamsTable', async () => {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS clinic_exams (
      id SERIAL PRIMARY KEY,
      tenant_code VARCHAR(50) NOT NULL,
      patient_id INTEGER,
      staff_id INTEGER,
      categorie VARCHAR(20) NOT NULL DEFAULT 'laboratoire',
      type_examen VARCHAR(150),
      resultat TEXT,
      fichier TEXT,
      statut VARCHAR(20) DEFAULT 'en_attente',
      date_prescription DATE DEFAULT CURRENT_DATE,
      date_resultat DATE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  });
}

router.get('/:tenantCode/exams', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureExamsTable();
    const { categorie, patient_id } = req.query;
    let q = `SELECT e.*,p.nom as p_nom,p.prenom as p_prenom,s.nom as s_nom,s.prenom as s_prenom
      FROM clinic_exams e LEFT JOIN clinic_patients p ON e.patient_id=p.id AND p.tenant_code=e.tenant_code LEFT JOIN clinic_staff s ON e.staff_id=s.id AND s.tenant_code=e.tenant_code
      WHERE e.tenant_code=:code`;
    if (categorie) q += ` AND e.categorie=:cat`;
    if (patient_id) q += ` AND e.patient_id=:pid`;
    q += ` ORDER BY e.created_at DESC`;
    const rows = await sequelize.query(q, { replacements: { code: req.params.tenantCode, cat: categorie, pid: patient_id }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, exams: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/exams', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureExamsTable();
    const { patient_id, staff_id, categorie, type_examen, date_prescription } = req.body;
    if (!patient_id || !type_examen) return res.status(400).json({ success: false, message: 'Patient et type d\'examen requis.' });
    const [rows] = await sequelize.query(
      `INSERT INTO clinic_exams (tenant_code,patient_id,staff_id,categorie,type_examen,date_prescription) VALUES(:code,:pid,:sid,:cat,:type,:date) RETURNING *`,
      { replacements: { code: req.params.tenantCode, pid: patient_id, sid: staff_id || null, cat: categorie || 'laboratoire', type: type_examen, date: date_prescription || null }, type: sequelize.QueryTypes.INSERT }
    );
    res.json({ success: true, exam: rows[0] });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/exams/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureExamsTable();
    const { resultat, fichier, statut, date_resultat } = req.body;
    if (fichier && fichier.length > 8 * 1024 * 1024) return res.status(400).json({ success: false, message: 'Fichier trop volumineux (max ~6 Mo).' });
    await sequelize.query(
      `UPDATE clinic_exams SET resultat=COALESCE(:resultat,resultat),fichier=COALESCE(:fichier,fichier),statut=COALESCE(:statut,statut),date_resultat=COALESCE(:date,date_resultat) WHERE id=:id AND tenant_code=:code`,
      { replacements: { resultat: resultat ?? null, fichier: fichier ?? null, statut: statut || null, date: date_resultat || null, id: req.params.id, code: req.params.tenantCode } }
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/exams/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`DELETE FROM clinic_exams WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── CARNET DE VACCINATION ──────────────────────────────────────────────────

async function ensureVaccinationsTable() {
  return uneSeuleFois('clinic-management:ensureVaccinationsTable', async () => {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS clinic_vaccinations (
      id SERIAL PRIMARY KEY,
      tenant_code VARCHAR(50) NOT NULL,
      patient_id INTEGER NOT NULL,
      staff_id INTEGER,
      vaccin VARCHAR(150) NOT NULL,
      dose VARCHAR(50),
      date_administration DATE DEFAULT CURRENT_DATE,
      prochain_rappel DATE,
      notes TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  });
}

router.get('/:tenantCode/vaccinations', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureVaccinationsTable();
    const { patient_id } = req.query;
    let q = `SELECT v.*,p.nom as p_nom,p.prenom as p_prenom,s.nom as s_nom
      FROM clinic_vaccinations v LEFT JOIN clinic_patients p ON v.patient_id=p.id AND p.tenant_code=v.tenant_code LEFT JOIN clinic_staff s ON v.staff_id=s.id AND s.tenant_code=v.tenant_code
      WHERE v.tenant_code=:code`;
    if (patient_id) q += ` AND v.patient_id=:pid`;
    q += ` ORDER BY v.date_administration DESC`;
    const rows = await sequelize.query(q, { replacements: { code: req.params.tenantCode, pid: patient_id }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, vaccinations: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/vaccinations', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureVaccinationsTable();
    const { patient_id, staff_id, vaccin, dose, date_administration, prochain_rappel, notes } = req.body;
    if (!patient_id || !vaccin) return res.status(400).json({ success: false, message: 'Patient et vaccin requis.' });
    const [rows] = await sequelize.query(
      `INSERT INTO clinic_vaccinations (tenant_code,patient_id,staff_id,vaccin,dose,date_administration,prochain_rappel,notes) VALUES(:code,:pid,:sid,:vac,:dose,:date,:rappel,:notes) RETURNING *`,
      { replacements: { code: req.params.tenantCode, pid: patient_id, sid: staff_id || null, vac: vaccin, dose: dose || null, date: date_administration || null, rappel: prochain_rappel || null, notes: notes || null }, type: sequelize.QueryTypes.INSERT }
    );
    res.json({ success: true, vaccination: rows[0] });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/vaccinations/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`DELETE FROM clinic_vaccinations WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── PAIEMENTS ───────────────────────────────────────────────────────────────

router.get('/:tenantCode/payments', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(
      `SELECT p.*,pt.nom as p_nom,pt.prenom as p_prenom FROM clinic_payments_mgmt p LEFT JOIN clinic_patients pt ON p.patient_id=pt.id AND pt.tenant_code=p.tenant_code WHERE p.tenant_code=:code ORDER BY p.created_at DESC`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, payments: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/payments', authenticate, verifyTenant, async (req, res) => {
  try {
    const { patient_id, montant, motif, mode_paiement } = req.body;
    const recu = `REC-${Date.now()}`;
    const [rows] = await sequelize.query(
      `INSERT INTO clinic_payments_mgmt (tenant_code,patient_id,montant,motif,mode_paiement,recu_numero) VALUES(:code,:pid,:montant,:motif,:mode,:recu) RETURNING *`,
      { replacements: { code: req.params.tenantCode, pid: patient_id || null, montant, motif, mode: mode_paiement || 'especes', recu }, type: sequelize.QueryTypes.INSERT }
    );
    res.json({ success: true, payment: rows[0] });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Paiement saisi par erreur : supprimé (il sort aussi des recettes du mois)
router.delete('/:tenantCode/payments/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const [rows] = await sequelize.query(`DELETE FROM clinic_payments_mgmt WHERE id=:id AND tenant_code=:code RETURNING id`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    if (!rows.length) return res.status(404).json({ success: false, message: 'Paiement introuvable.' });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── FACTURES ────────────────────────────────────────────────────────────────

async function ensureInvoicesTable() {
  return uneSeuleFois('clinic-management:ensureInvoicesTable', async () => {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS clinic_invoices (
      id SERIAL PRIMARY KEY,
      tenant_code VARCHAR(50) NOT NULL,
      patient_id INTEGER,
      staff_id INTEGER,
      numero_facture VARCHAR(60),
      lignes JSONB DEFAULT '[]',
      sous_total NUMERIC(12,2) DEFAULT 0,
      remise NUMERIC(12,2) DEFAULT 0,
      total NUMERIC(12,2) DEFAULT 0,
      montant_paye NUMERIC(12,2) DEFAULT 0,
      statut VARCHAR(20) DEFAULT 'impaye',
      mode_paiement VARCHAR(50) DEFAULT 'especes',
      notes TEXT,
      date_facture DATE DEFAULT CURRENT_DATE,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    ALTER TABLE clinic_invoices ADD COLUMN IF NOT EXISTS montant_paye NUMERIC(12,2) DEFAULT 0;
    -- Anciennes factures créées « payées » : leur montant payé était resté à 0
    UPDATE clinic_invoices SET montant_paye = total WHERE statut = 'paye' AND COALESCE(montant_paye, 0) = 0 AND total > 0;
  `);
  });
}

router.get('/:tenantCode/invoices', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureInvoicesTable();
    const rows = await sequelize.query(
      `SELECT i.*,p.nom as p_nom,p.prenom as p_prenom,p.telephone as p_tel,s.nom as s_nom,s.prenom as s_prenom FROM clinic_invoices i LEFT JOIN clinic_patients p ON i.patient_id=p.id AND p.tenant_code=i.tenant_code LEFT JOIN clinic_staff s ON i.staff_id=s.id AND s.tenant_code=i.tenant_code WHERE i.tenant_code=:code ORDER BY i.created_at DESC`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, invoices: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/invoices', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureInvoicesTable();
    const { patient_id, staff_id, lignes, sous_total, remise, total, statut, mode_paiement, notes, date_facture } = req.body;
    if (!(Array.isArray(lignes) && lignes.length) && !(Number(total) > 0)) return res.status(400).json({ success: false, message: 'Ajoutez au moins une ligne à la facture.' });
    const code = req.params.tenantCode;
    await preparerEncaissements();
    // Le serveur recalcule les totaux à partir des lignes
    const st = Array.isArray(lignes) && lignes.length ? lignes.reduce((s, l) => s + (+l?.prix_unitaire || 0) * (+l?.quantite || 1), 0) : (+sous_total || +total || 0);
    const tot = Math.max(0, st - (+remise || 0));
    const etat = statut === 'paye' ? 'paye' : 'impaye';
    const paye = etat === 'paye' ? tot : 0;
    const num = await prochainNumero('clinic_invoices', code, `FAC-${new Date().getFullYear()}-`, 4);
    const [rows] = await sequelize.query(
      `INSERT INTO clinic_invoices (tenant_code,patient_id,staff_id,numero_facture,lignes,sous_total,remise,total,montant_paye,statut,mode_paiement,notes,date_facture) VALUES(:code,:pid,:sid,:num,:lignes::jsonb,:st,:rem,:tot,:paye,:statut,:mode,:notes,:date) RETURNING *`,
      { replacements: { code, pid: patient_id || null, sid: staff_id || null, num, lignes: JSON.stringify(lignes || []), st, rem: remise || 0, tot, paye, statut: etat, mode: mode_paiement || 'especes', notes: notes || null, date: date_facture || null }, type: sequelize.QueryTypes.INSERT }
    );
    if (paye) await noterEncaissement(undefined, { code, source: 'clinic_invoices', id: rows[0].id, avant: 0, apres: paye });
    res.json({ success: true, invoice: rows[0] });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/invoices/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureInvoicesTable();
    const code = req.params.tenantCode;
    const { statut, mode_paiement, montant_paye } = req.body;
    if (montant_paye == null && !['paye', 'impaye', 'partiel'].includes(statut)) return res.status(400).json({ success: false, message: 'Statut invalide.' });
    await preparerEncaissements();
    // Paiement et date du versement : enregistrés ensemble, ou rien
    const facture = await sequelize.transaction(async (t) => {
      const [avant] = await sequelize.query(
        `SELECT * FROM clinic_invoices WHERE id=:id AND tenant_code=:code FOR UPDATE`,
        { replacements: { id: req.params.id, code }, type: sequelize.QueryTypes.SELECT, transaction: t }
      );
      if (!avant) return null;
      const total = +avant.total || 0;
      // Acompte : montant déjà payé en tout. « Payée » : le total. « Impayée » : rien.
      const paye = montant_paye != null && montant_paye !== '' ? Math.min(total, Math.max(0, +montant_paye || 0))
        : statut === 'paye' ? total : statut === 'impaye' ? 0 : +avant.montant_paye || 0;
      const etat = paye >= total && (paye > 0 || statut === 'paye') ? 'paye' : paye > 0 ? 'partiel' : 'impaye';
      const [[apres]] = await sequelize.query(
        `UPDATE clinic_invoices SET statut=:etat,montant_paye=:paye,mode_paiement=COALESCE(:mode, mode_paiement, 'especes') WHERE id=:id AND tenant_code=:code RETURNING *`,
        { replacements: { etat, paye, mode: mode_paiement || null, id: req.params.id, code }, transaction: t }
      );
      await noterEncaissement(t, { code, source: 'clinic_invoices', id: avant.id, avant: avant.montant_paye, dateAvant: avant.date_facture || avant.created_at, apres: paye });
      return apres;
    });
    if (!facture) return res.status(404).json({ success: false, message: 'Facture introuvable.' });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── PHARMACIE : STOCK ──────────────────────────────────────────────────────

export async function ensurePharmacyTable() {
  return uneSeuleFois('clinic-management:ensurePharmacyTable', async () => {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS clinic_pharmacy_stock (
      id               SERIAL PRIMARY KEY,
      tenant_code      VARCHAR(50) NOT NULL,
      nom              VARCHAR(255) NOT NULL,
      forme            VARCHAR(50)  DEFAULT 'comprimé',
      dosage           VARCHAR(100),
      quantite         INTEGER      DEFAULT 0,
      quantite_min     INTEGER      DEFAULT 5,
      prix_unitaire    NUMERIC(12,0) DEFAULT 0,
      date_expiration  DATE,
      created_at       TIMESTAMPTZ  DEFAULT NOW(),
      updated_at       TIMESTAMPTZ  DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS clinic_pharmacy_dispensing (
      id              SERIAL PRIMARY KEY,
      tenant_code     VARCHAR(50) NOT NULL,
      prescription_id INTEGER REFERENCES clinic_prescriptions(id) ON DELETE SET NULL,
      patient_id      INTEGER REFERENCES clinic_patients(id) ON DELETE SET NULL,
      staff_id        INTEGER REFERENCES clinic_staff(id) ON DELETE SET NULL,
      medicaments_dispensed JSONB DEFAULT '[]',
      notes           TEXT,
      dispense_at     TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  });
}

// GET stock
router.get('/:tenantCode/pharmacy/stock', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensurePharmacyTable();
    const rows = await sequelize.query(
      `SELECT * FROM clinic_pharmacy_stock WHERE tenant_code=:code ORDER BY nom`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, stock: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// POST ajouter médicament
router.post('/:tenantCode/pharmacy/stock', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensurePharmacyTable();
    const { nom, forme, dosage, quantite, quantite_min, prix_unitaire, date_expiration } = req.body;
    if (!nom) return res.status(400).json({ success: false, message: 'Nom du médicament obligatoire.' });
    const [rows] = await sequelize.query(
      `INSERT INTO clinic_pharmacy_stock (tenant_code,nom,forme,dosage,quantite,quantite_min,prix_unitaire,date_expiration)
       VALUES(:code,:nom,:forme,:dosage,:qte,:min,:prix,:exp) RETURNING *`,
      { replacements: { code: req.params.tenantCode, nom, forme: forme || 'comprimé', dosage: dosage || null, qte: +quantite || 0, min: quantite_min === undefined || quantite_min === null || quantite_min === '' ? 5 : +quantite_min || 0, prix: +prix_unitaire || 0, exp: date_expiration || null }, type: sequelize.QueryTypes.INSERT }
    );
    res.json({ success: true, item: rows[0] });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// PUT modifier stock
router.put('/:tenantCode/pharmacy/stock/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensurePharmacyTable();
    const { nom, forme, dosage, quantite, quantite_min, prix_unitaire, date_expiration } = req.body;
    await sequelize.query(
      `UPDATE clinic_pharmacy_stock SET nom=:nom,forme=:forme,dosage=:dosage,quantite=:qte,quantite_min=:min,prix_unitaire=:prix,date_expiration=:exp,updated_at=NOW()
       WHERE id=:id AND tenant_code=:code`,
      { replacements: { nom, forme, dosage: dosage || null, qte: +quantite || 0, min: quantite_min === undefined || quantite_min === null || quantite_min === '' ? 5 : +quantite_min || 0, prix: +prix_unitaire || 0, exp: date_expiration || null, id: req.params.id, code: req.params.tenantCode } }
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// DELETE supprimer médicament
router.delete('/:tenantCode/pharmacy/stock/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`DELETE FROM clinic_pharmacy_stock WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── PHARMACIE : ORDONNANCES EN ATTENTE ────────────────────────────────────

// GET ordonnances en attente de dispensation
router.get('/:tenantCode/pharmacy/pending', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensurePharmacyTable();
    const rows = await sequelize.query(
      `SELECT p.*,pt.nom as p_nom,pt.prenom as p_prenom,pt.numero_matricule as p_matricule,s.nom as s_nom,s.prenom as s_prenom
       FROM clinic_prescriptions p
       LEFT JOIN clinic_patients pt ON p.patient_id=pt.id AND pt.tenant_code=p.tenant_code
       LEFT JOIN clinic_staff s ON p.staff_id=s.id AND s.tenant_code=p.tenant_code
       WHERE p.tenant_code=:code AND (p.pharma_statut IS NULL OR p.pharma_statut='en_attente')
       ORDER BY p.created_at DESC`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, prescriptions: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// GET historique dispensation
router.get('/:tenantCode/pharmacy/history', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensurePharmacyTable();
    const rows = await sequelize.query(
      `SELECT d.*,
              p.nom as p_nom,p.prenom as p_prenom,
              s.nom as s_nom,s.prenom as s_prenom,
              pr.numero_ordo,pr.diagnostic
       FROM clinic_pharmacy_dispensing d
       LEFT JOIN clinic_patients p ON d.patient_id=p.id AND p.tenant_code=d.tenant_code
       LEFT JOIN clinic_staff s ON d.staff_id=s.id AND s.tenant_code=d.tenant_code
       LEFT JOIN clinic_prescriptions pr ON d.prescription_id=pr.id AND pr.tenant_code=d.tenant_code
       WHERE d.tenant_code=:code ORDER BY d.dispense_at DESC LIMIT 2000`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, history: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// GET stats pharmacie
router.get('/:tenantCode/pharmacy/stats', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensurePharmacyTable();
    const code = req.params.tenantCode;
    const q = (sql, rep) => sequelize.query(sql, { replacements: rep, type: sequelize.QueryTypes.SELECT }).then(r => r[0]).catch(() => ({ c: 0 }));
    const [pending, dispensedToday, rupture, totalStock, expiringSoon] = await Promise.all([
      q(`SELECT COUNT(*) as c FROM clinic_prescriptions WHERE tenant_code=:code AND (pharma_statut IS NULL OR pharma_statut='en_attente')`, { code }),
      q(`SELECT COUNT(*) as c FROM clinic_pharmacy_dispensing WHERE tenant_code=:code AND DATE(dispense_at)=CURRENT_DATE`, { code }),
      q(`SELECT COUNT(*) as c FROM clinic_pharmacy_stock WHERE tenant_code=:code AND quantite<=quantite_min`, { code }),
      q(`SELECT COUNT(*) as c FROM clinic_pharmacy_stock WHERE tenant_code=:code`, { code }),
      q(`SELECT COUNT(*) as c FROM clinic_pharmacy_stock WHERE tenant_code=:code AND date_expiration IS NOT NULL AND date_expiration <= CURRENT_DATE + INTERVAL '30 days'`, { code }),
    ]);
    res.json({ success: true, stats: { pending: +(pending.c||0), dispensedToday: +(dispensedToday.c||0), rupture: +(rupture.c||0), totalStock: +(totalStock.c||0), expiringSoon: +(expiringSoon.c||0) } });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// POST dispenser une ordonnance
router.post('/:tenantCode/pharmacy/dispense/:prescriptionId', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensurePharmacyTable();
    const { prescriptionId } = req.params;
    const { notes, stock_movements } = req.body; // stock_movements: [{stock_id, quantite_deduite}]
    const code = req.params.tenantCode;

    const [prescription] = await sequelize.query(
      `SELECT * FROM clinic_prescriptions WHERE id=:id AND tenant_code=:code LIMIT 1`,
      { replacements: { id: prescriptionId, code }, type: sequelize.QueryTypes.SELECT }
    );
    if (!prescription) return res.status(404).json({ success: false, message: 'Ordonnance introuvable.' });

    if (prescription.pharma_statut === 'dispense') return res.status(400).json({ success: false, message: 'Cette ordonnance a déjà été dispensée.' });

    // Sorties de stock + dispensation + statut de l'ordonnance : tout ou rien.
    await sequelize.transaction(async (transaction) => {
      // Déduire le stock pour chaque médicament
      if (Array.isArray(stock_movements)) {
        for (const mv of stock_movements) {
          if (mv.stock_id && +mv.quantite_deduite > 0) {
            await sequelize.query(
              `UPDATE clinic_pharmacy_stock SET quantite=GREATEST(0,quantite-:q),updated_at=NOW() WHERE id=:id AND tenant_code=:code`,
              { replacements: { q: +mv.quantite_deduite, id: mv.stock_id, code }, transaction }
            );
          }
        }
      }

      // Créer l'entrée de dispensation
      await sequelize.query(
        `INSERT INTO clinic_pharmacy_dispensing (tenant_code,prescription_id,patient_id,staff_id,medicaments_dispensed,notes)
         VALUES(:code,:pid,:patid,:sid,:meds::jsonb,:notes)`,
        { replacements: { code, pid: prescriptionId, patid: prescription.patient_id || null, sid: prescription.staff_id || null, meds: JSON.stringify(prescription.medicaments || []), notes: notes || null }, transaction }
      );

      // Marquer l'ordonnance comme dispensée
      await sequelize.query(
        `UPDATE clinic_prescriptions SET pharma_statut='dispense' WHERE id=:id AND tenant_code=:code`,
        { replacements: { id: prescriptionId, code }, transaction }
      );
    });

    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── HOSPITALISATION : CHAMBRES/LITS & ADMISSIONS ──────────────────────────

async function ensureHospitalisationTables() {
  return uneSeuleFois('clinic-management:ensureHospitalisationTables', async () => {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS clinic_beds (
      id SERIAL PRIMARY KEY,
      tenant_code VARCHAR(50) NOT NULL,
      numero VARCHAR(50) NOT NULL,
      type_chambre VARCHAR(50) DEFAULT 'commune',
      statut VARCHAR(20) DEFAULT 'libre',
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS clinic_admissions (
      id SERIAL PRIMARY KEY,
      tenant_code VARCHAR(50) NOT NULL,
      patient_id INTEGER NOT NULL,
      bed_id INTEGER,
      staff_id INTEGER,
      motif_admission TEXT,
      date_admission TIMESTAMPTZ DEFAULT NOW(),
      date_sortie TIMESTAMPTZ,
      statut VARCHAR(20) DEFAULT 'en_cours',
      notes_sortie TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  });
}

router.get('/:tenantCode/beds', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureHospitalisationTables();
    const rows = await sequelize.query(`SELECT * FROM clinic_beds WHERE tenant_code=:code ORDER BY numero`, { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, beds: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/beds', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureHospitalisationTables();
    const { numero, type_chambre } = req.body;
    if (!numero) return res.status(400).json({ success: false, message: 'Numéro de chambre/lit requis.' });
    const [rows] = await sequelize.query(
      `INSERT INTO clinic_beds (tenant_code,numero,type_chambre) VALUES(:code,:num,:type) RETURNING *`,
      { replacements: { code: req.params.tenantCode, num: numero, type: type_chambre || 'commune' }, type: sequelize.QueryTypes.INSERT }
    );
    res.json({ success: true, bed: rows[0] });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/beds/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const numero = String(req.body?.numero || '').trim();
    if (!numero) return res.status(400).json({ success: false, message: 'Numéro de chambre/lit requis.' });
    const [rows] = await sequelize.query(
      `UPDATE clinic_beds SET numero=:num, type_chambre=COALESCE(:type, type_chambre) WHERE id=:id AND tenant_code=:code RETURNING *`,
      { replacements: { id: req.params.id, code: req.params.tenantCode, num: numero, type: req.body.type_chambre || null } }
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Élément introuvable.' });
    res.json({ success: true, bed: rows[0] });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/beds/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const [lit] = await sequelize.query(`SELECT statut FROM clinic_beds WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT });
    if (lit?.statut === 'occupe') return res.status(400).json({ success: false, message: 'Ce lit est occupé : faites d\'abord sortir le patient.' });
    await sequelize.query(`DELETE FROM clinic_beds WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.get('/:tenantCode/admissions', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureHospitalisationTables();
    const { statut } = req.query;
    let q = `SELECT a.*,p.nom as p_nom,p.prenom as p_prenom,s.nom as s_nom,b.numero as bed_numero
      FROM clinic_admissions a LEFT JOIN clinic_patients p ON a.patient_id=p.id AND p.tenant_code=a.tenant_code LEFT JOIN clinic_staff s ON a.staff_id=s.id AND s.tenant_code=a.tenant_code LEFT JOIN clinic_beds b ON a.bed_id=b.id AND b.tenant_code=a.tenant_code
      WHERE a.tenant_code=:code`;
    if (statut) q += ` AND a.statut=:statut`;
    q += ` ORDER BY a.date_admission DESC`;
    const rows = await sequelize.query(q, { replacements: { code: req.params.tenantCode, statut }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, admissions: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/admissions', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureHospitalisationTables();
    const { patient_id, bed_id, staff_id, motif_admission } = req.body;
    const code = req.params.tenantCode;
    if (!patient_id) return res.status(400).json({ success: false, message: 'Patient requis.' });
    // Le lit est réservé avec l'admission : deux personnes ne peuvent pas le donner en même temps
    const admission = await sequelize.transaction(async (t) => {
      if (bed_id) {
        const [lits] = await sequelize.query(`UPDATE clinic_beds SET statut='occupe' WHERE id=:id AND tenant_code=:code AND statut<>'occupe' RETURNING id`, { replacements: { id: bed_id, code }, transaction: t });
        if (!lits.length) return null;
      }
      const [rows] = await sequelize.query(
      `INSERT INTO clinic_admissions (tenant_code,patient_id,bed_id,staff_id,motif_admission) VALUES(:code,:pid,:bid,:sid,:motif) RETURNING *`,
      { replacements: { code, pid: patient_id, bid: bed_id || null, sid: staff_id || null, motif: motif_admission || null }, type: sequelize.QueryTypes.INSERT, transaction: t }
      );
      return rows[0];
    });
    if (!admission) return res.status(409).json({ success: false, message: 'Ce lit est déjà occupé ou n\'existe plus.' });
    res.json({ success: true, admission });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Sortie du patient (libère le lit)
router.put('/:tenantCode/admissions/:id/discharge', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureHospitalisationTables();
    const code = req.params.tenantCode;
    const { notes_sortie } = req.body;
    const [admission] = await sequelize.query(`SELECT * FROM clinic_admissions WHERE id=:id AND tenant_code=:code LIMIT 1`, { replacements: { id: req.params.id, code }, type: sequelize.QueryTypes.SELECT });
    if (!admission) return res.status(404).json({ success: false, message: 'Admission introuvable.' });
    // Déjà sorti (double clic) : le lit a pu être donné à un autre patient
    if (admission.statut === 'sorti') return res.status(400).json({ success: false, message: 'Ce patient est déjà sorti.' });
    await sequelize.query(`UPDATE clinic_admissions SET statut='sorti',date_sortie=NOW(),notes_sortie=:notes WHERE id=:id AND tenant_code=:code`, { replacements: { notes: notes_sortie || null, id: req.params.id, code } });
    if (admission.bed_id) await sequelize.query(`UPDATE clinic_beds SET statut='libre' WHERE id=:id AND tenant_code=:code`, { replacements: { id: admission.bed_id, code } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── AVIS PATIENTS ──────────────────────────────────────────────────────────

export async function ensureReviewsTable() {
  return uneSeuleFois('clinic-management:ensureReviewsTable', async () => {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS clinic_reviews (
      id SERIAL PRIMARY KEY,
      tenant_code VARCHAR(50) NOT NULL,
      nom_patient VARCHAR(150),
      numero_h VARCHAR(50),
      note INTEGER NOT NULL,
      commentaire TEXT,
      statut VARCHAR(20) DEFAULT 'en_attente',
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  });
}

router.get('/:tenantCode/reviews', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureReviewsTable();
    const rows = await sequelize.query(`SELECT * FROM clinic_reviews WHERE tenant_code=:code ORDER BY created_at DESC`, { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, reviews: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/reviews/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureReviewsTable();
    const { statut } = req.body; // 'approuve' | 'rejete'
    await sequelize.query(`UPDATE clinic_reviews SET statut=:statut WHERE id=:id AND tenant_code=:code`, { replacements: { statut, id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/reviews/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`DELETE FROM clinic_reviews WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── DEMANDES DE RDV EN LIGNE (vitrine publique, visiteurs non-patients) ────

export async function ensureAppointmentRequestsTable() {
  return uneSeuleFois('clinic-management:ensureAppointmentRequestsTable', async () => {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS clinic_appointment_requests (
      id SERIAL PRIMARY KEY,
      tenant_code VARCHAR(50) NOT NULL,
      nom VARCHAR(150) NOT NULL,
      telephone VARCHAR(50) NOT NULL,
      service VARCHAR(100),
      date_souhaitee DATE,
      motif TEXT,
      statut VARCHAR(20) DEFAULT 'nouvelle',
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  });
}

// GET les demandes reçues depuis la vitrine
router.get('/:tenantCode/appointment-requests', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureAppointmentRequestsTable();
    const rows = await sequelize.query(
      `SELECT * FROM clinic_appointment_requests WHERE tenant_code=:code ORDER BY created_at DESC`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, requests: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Convertir une demande en patient (si besoin) + rendez-vous
router.put('/:tenantCode/appointment-requests/:id/convert', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureAppointmentRequestsTable();
    const code = req.params.tenantCode;
    const [reqRow] = await sequelize.query(`SELECT * FROM clinic_appointment_requests WHERE id=:id AND tenant_code=:code LIMIT 1`, { replacements: { id: req.params.id, code }, type: sequelize.QueryTypes.SELECT });
    if (!reqRow) return res.status(404).json({ success: false, message: 'Demande introuvable.' });

    if (reqRow.statut === 'converti') return res.status(400).json({ success: false, message: 'Cette demande a déjà été convertie en rendez-vous.' });

    // Patient (si besoin) + rendez-vous + statut de la demande : tout ou rien.
    // Sans date souhaitée, le rendez-vous est posé à aujourd'hui (modifiable ensuite).
    const resultat = await sequelize.transaction(async (transaction) => {
      // La demande est « prise » d'un coup : un double appui ne crée pas deux rendez-vous
      const [prises] = await sequelize.query(`UPDATE clinic_appointment_requests SET statut='converti' WHERE id=:id AND tenant_code=:code AND statut IS DISTINCT FROM 'converti' RETURNING id`, { replacements: { id: req.params.id, code }, transaction });
      if (!prises.length) return null;
      let [patient] = await sequelize.query(`SELECT * FROM clinic_patients WHERE tenant_code=:code AND telephone=:tel LIMIT 1`, { replacements: { code, tel: reqRow.telephone }, type: sequelize.QueryTypes.SELECT, transaction });
      if (!patient) {
        const mat = await prochainMatricule(code, transaction);
        const nameParts = (reqRow.nom || '').trim().split(/\s+/);
        const prenom = nameParts.shift() || reqRow.nom;
        const nom = nameParts.join(' ') || '—';
        const [rows] = await sequelize.query(
          `INSERT INTO clinic_patients (tenant_code,nom,prenom,telephone,numero_matricule) VALUES(:code,:nom,:prenom,:tel,:mat) RETURNING *`,
          { replacements: { code, nom, prenom, tel: reqRow.telephone, mat }, type: sequelize.QueryTypes.INSERT, transaction }
        );
        patient = rows[0];
      }

      const [apptRows] = await sequelize.query(
        `INSERT INTO clinic_appointments_mgmt (tenant_code,patient_id,service,date_rdv,motif) VALUES(:code,:pid,:svc,COALESCE(CAST(:date AS DATE), CURRENT_DATE),:motif) RETURNING *`,
        { replacements: { code, pid: patient.id, svc: reqRow.service || null, date: reqRow.date_souhaitee || null, motif: reqRow.motif || null }, type: sequelize.QueryTypes.INSERT, transaction }
      );

      return { patient, appointment: apptRows[0] };
    });

    if (!resultat) return res.status(400).json({ success: false, message: 'Cette demande a déjà été convertie en rendez-vous.' });
    res.json({ success: true, ...resultat });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/appointment-requests/:id/reject', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureAppointmentRequestsTable();
    // Une demande déjà acceptée ne se refuse plus : sa fiche existe
    const [refusees] = await sequelize.query(`UPDATE clinic_appointment_requests SET statut='rejetee' WHERE id=:id AND tenant_code=:code AND statut IS DISTINCT FROM 'converti' RETURNING id`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    if (!refusees.length) return res.status(409).json({ success: false, message: 'Demande introuvable ou déjà traitée.' });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});


// ── Rapport du mois (recettes, dépenses, bénéfice) ──
ajouterRouteRapport(router, [authenticate, verifyTenant], {
  recettes: [
    { label: 'Paiements enregistrés', table: 'clinic_payments_mgmt', montant: 'montant', date: 'COALESCE(date_paiement, created_at)' },
    { label: 'Factures encaissées', table: tableEncaissements('clinic_invoices', 'COALESCE(f.date_facture, f.created_at)'), montant: 'montant', date: 'date_encaisse' },
  ],
});

// ── Accès des employés (géré par le propriétaire uniquement) ──
ajouterRoutesAccesEmployes(router, [authenticate, verifyTenantProprietaire, exigerProprietaire]);

export default router;
