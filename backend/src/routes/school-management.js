import express from 'express';
import { notifierMembreEtablissement, ajouterRouteNotificationsApp } from '../utils/notificationsEtablissement.js';
import { ajouterRoutesPhotosSite } from './photosSiteEtablissement.js';
import { trouverOuPreparerPersonne, nommerComptePrepare } from '../services/comptesProvisoires.js';
import { syncAccountFromTenant } from '../utils/tenantSync.js';
import { authenticate } from '../middleware/auth.js';
import { sequelize } from '../config/database.js';
import { enforceGestionAccess } from '../middleware/gestionAccessGuard.js';
import { ensureTenantExtraColumns } from './clinic-management.js';
import { attraperErreursAsync } from '../utils/routerAsync.js';
import { noterEncaissement, preparerEncaissements, tableEncaissements } from '../utils/encaissements.js';
import { ajouterRouteRapport } from '../utils/routeRapport.js';
import { avecAccesEmployes, ajouterRoutesAccesEmployes, accesDuPersonnel, definirAccesPersonnel, retirerAccesPersonnel, employesDansLePersonnel } from '../utils/accesEmployes.js';
import { ajouterRoutesCoursEtBibliotheque, personnelRelie, nomPersonnel, preparerColonnesSite, champsSitePersonnel, enregistrerDroitsEnseignant, preparerDroitsEnseignant, numeroHComplet } from './schoolCoursBibliotheque.js';
import { photoDepuisFormulaire } from '../services/fichiersBase.js';
import { prochainNumero } from '../utils/prochainNumero.js';

const router = attraperErreursAsync(express.Router());

// Employés autorisés par le propriétaire (voir utils/accesEmployes.js)
const verifyTenant = avecAccesEmployes(verifyTenantProprietaire);
const verifyMember = avecAccesEmployes(verifyMemberProprietaire);

async function ensureStaffPhotoColumn() {
  await sequelize.query(`ALTER TABLE school_staff ADD COLUMN IF NOT EXISTS photo_url TEXT;`);
}

// Colonnes que la page de gestion envoie et affiche : niveau de l'élève (sert à
// former les classes et l'appel), matière et NuméroH du personnel, statut de
// présence (présent / absent / retard), échéance des frais.
let colonnesEcolePretes = false;
async function ensureSchoolColumns() {
  if (colonnesEcolePretes) return;
  await sequelize.query(`
    ALTER TABLE school_students   ADD COLUMN IF NOT EXISTS niveau VARCHAR(80);
    ALTER TABLE school_students   ADD COLUMN IF NOT EXISTS numero_h VARCHAR(60);
    ALTER TABLE school_students   ADD COLUMN IF NOT EXISTS parent_numero_h VARCHAR(60);
    ALTER TABLE school_students   ADD COLUMN IF NOT EXISTS photo_url TEXT;
    ALTER TABLE school_staff      ADD COLUMN IF NOT EXISTS specialite VARCHAR(120);
    ALTER TABLE school_staff      ADD COLUMN IF NOT EXISTS matiere VARCHAR(120);
    ALTER TABLE school_staff      ADD COLUMN IF NOT EXISTS numero_h VARCHAR(60);
    ALTER TABLE school_staff      ADD COLUMN IF NOT EXISTS photo_url TEXT;
    ALTER TABLE school_attendance ADD COLUMN IF NOT EXISTS statut VARCHAR(20);
    ALTER TABLE school_fees       ADD COLUMN IF NOT EXISTS echeance DATE;
    ALTER TABLE school_grades     ADD COLUMN IF NOT EXISTS annee_scolaire VARCHAR(20);
  `);
  await preparerDroitsEnseignant();
  await migrerAnneeScolaire();
  colonnesEcolePretes = true;
}

// Année scolaire (septembre → août) d'une date SQL, ex. « 2025-2026 »
const ANNEE_DE = (col) => `CASE WHEN EXTRACT(MONTH FROM ${col}) >= 9
  THEN EXTRACT(YEAR FROM ${col})::int || '-' || (EXTRACT(YEAR FROM ${col})::int + 1)
  ELSE (EXTRACT(YEAR FROM ${col})::int - 1) || '-' || EXTRACT(YEAR FROM ${col})::int END`;

// Les notes et bulletins appartiennent à une année scolaire : le « Trim 1 » de
// cette année ne se mélange plus à celui de l'année dernière, et le bulletin
// d'une nouvelle année ne remplace plus celui de l'année précédente.
async function migrerAnneeScolaire() {
  await sequelize.query(`
    UPDATE school_grades SET annee_scolaire = ${ANNEE_DE('created_at')} WHERE annee_scolaire IS NULL OR annee_scolaire = '';
    UPDATE school_bulletins SET annee_scolaire = ${ANNEE_DE('created_at')} WHERE annee_scolaire IS NULL OR annee_scolaire = '';
    DO $$ DECLARE c text; BEGIN
      SELECT con.conname INTO c FROM pg_constraint con
       WHERE con.conrelid = 'school_bulletins'::regclass AND con.contype = 'u'
         AND (SELECT array_agg(a.attname::text ORDER BY a.attname) FROM pg_attribute a
               WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) = ARRAY['periode','student_id','tenant_code'];
      IF c IS NOT NULL THEN EXECUTE 'ALTER TABLE school_bulletins DROP CONSTRAINT ' || quote_ident(c); END IF;
    END $$;
    CREATE UNIQUE INDEX IF NOT EXISTS school_bulletins_eleve_periode_annee
      ON school_bulletins (tenant_code, student_id, periode, annee_scolaire);
  `);
}

// Année scolaire en cours (elle commence en septembre)
function anneeScolaireEnCours() {
  const d = new Date();
  const y = d.getFullYear();
  return d.getMonth() >= 8 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}
const anneeValide = (v) => (/^\d{4}-\d{4}$/.test(String(v || '').trim()) ? String(v).trim() : null);
router.use(async (req, res, next) => {
  try { await ensureSchoolColumns(); } catch (e) { console.warn('⚠️ ensureSchoolColumns:', e.message); }
  next();
});

// ─── UNICITÉ ET LIENS (téléphone du personnel, matricule, enseignants d'une classe) ──
// Un numéro de téléphone = une seule personne : on compare les 9 derniers chiffres
// (« 620 00 00 00 », « +224620000000 » et « 00224 620000000 » sont le même numéro).
const chiffresTel = (v) => String(v || '').replace(/[^0-9]/g, '').slice(-9);

/** Fiche du personnel actif qui a déjà ce téléphone (ou ce NuméroH), sauf `saufId`. */
async function personnelEnDouble(code, { telephone, numeroH }, saufId = null) {
  const tel = chiffresTel(telephone);
  const nh = String(numeroH || '').trim();
  if (tel.length < 8 && !nh) return null;
  const [doublon] = await sequelize.query(
    `SELECT id, prenom, nom FROM school_staff
      WHERE tenant_code = :code AND is_active = true AND (:sauf::int IS NULL OR id <> :sauf::int)
        AND ((:tel <> '' AND RIGHT(REGEXP_REPLACE(COALESCE(telephone, ''), '[^0-9]', '', 'g'), 9) = :tel)
          OR (:nh <> '' AND LOWER(COALESCE(numero_h, '')) = LOWER(:nh)))
      LIMIT 1`,
    { replacements: { code, sauf: saufId ? Number(saufId) : null, tel: tel.length >= 8 ? tel : '', nh }, type: sequelize.QueryTypes.SELECT }
  );
  return doublon || null;
}
const messageDoublonPersonnel = (d) =>
  `Ce numéro est déjà celui de ${[d.prenom, d.nom].filter(Boolean).join(' ') || 'une personne'} dans votre personnel : une personne n'est jamais enregistrée deux fois. Modifiez sa fiche plutôt que d'en créer une nouvelle.`;

/** Matricule déjà porté par un autre élève de l'établissement ? */
async function matriculePris(code, matricule, saufId = null) {
  const [r] = await sequelize.query(
    `SELECT id, prenom, nom FROM school_students WHERE tenant_code = :code AND LOWER(numero_matricule) = LOWER(:m)
       AND (:sauf::int IS NULL OR id <> :sauf::int) LIMIT 1`,
    { replacements: { code, m: matricule, sauf: saufId ? Number(saufId) : null }, type: sequelize.QueryTypes.SELECT }
  );
  return r || null;
}

/** Matricule automatique, jamais déjà utilisé dans l'établissement. */
async function nouveauMatricule(code) {
  const [cnt] = await sequelize.query(`SELECT COUNT(*) as c FROM school_students WHERE tenant_code=:code`, { replacements: { code }, type: sequelize.QueryTypes.SELECT });
  let n = +cnt.c + 1;
  for (;;) {
    const mat = `ELV-${code.slice(-4)}-${new Date().getFullYear()}-${String(n).padStart(4, '0')}`;
    if (!(await matriculePris(code, mat))) return mat;
    n += 1;
  }
}

// Plusieurs enseignants par classe (le professeur principal en fait partie)
let enseignantsClassesPrets = false;
export async function ensureEnseignantsClasses() {
  if (enseignantsClassesPrets) return;
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS school_classroom_teachers (
      id           SERIAL PRIMARY KEY,
      tenant_code  VARCHAR(50) NOT NULL,
      classroom_id INTEGER NOT NULL REFERENCES school_classrooms(id) ON DELETE CASCADE,
      staff_id     INTEGER NOT NULL REFERENCES school_staff(id) ON DELETE CASCADE,
      created_at   TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE (classroom_id, staff_id)
    );
  `);
  enseignantsClassesPrets = true;
}

/** Remplace la liste des enseignants d'une classe (seulement le personnel de l'établissement). */
async function enregistrerEnseignantsClasse(code, classroomId, ids, principalId) {
  await ensureEnseignantsClasses();
  const liste = [...new Set([...(Array.isArray(ids) ? ids : []), principalId].map((x) => parseInt(x, 10)).filter((x) => x > 0))];
  await sequelize.query(`DELETE FROM school_classroom_teachers WHERE tenant_code=:code AND classroom_id=:cid`, { replacements: { code, cid: classroomId } });
  if (!liste.length) return;
  await sequelize.query(
    `INSERT INTO school_classroom_teachers (tenant_code, classroom_id, staff_id)
       SELECT :code, :cid, s.id FROM school_staff s WHERE s.tenant_code = :code AND s.id IN (:ids)
     ON CONFLICT (classroom_id, staff_id) DO NOTHING`,
    { replacements: { code, cid: classroomId, ids: liste } }
  );
}

// ─── LIENS PARENT ↔ ÉLÈVES ───────────────────────────────────────────────────
// Un parent peut suivre plusieurs enfants du même établissement : chaque lien
// est une ligne de school_member_students. L'ancienne colonne
// school_members.linked_student_id reste remplie (dernier enfant relié) et ses
// valeurs existantes sont recopiées une fois dans la table de liens.
let liensEcolePrets = false;
export async function ensureLiensParentsEcole() {
  if (liensEcolePrets) return;
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS school_member_students (
      id          SERIAL PRIMARY KEY,
      tenant_code VARCHAR(50) NOT NULL,
      numero_h    VARCHAR(50) NOT NULL,
      student_id  INTEGER NOT NULL REFERENCES school_students(id) ON DELETE CASCADE,
      created_at  TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(tenant_code, numero_h, student_id)
    );
    INSERT INTO school_member_students (tenant_code, numero_h, student_id)
      SELECT m.tenant_code, m.numero_h, m.linked_student_id
      FROM school_members m
      JOIN school_students s ON s.id = m.linked_student_id AND s.tenant_code = m.tenant_code
      WHERE m.linked_student_id IS NOT NULL AND m.is_active = true
    ON CONFLICT (tenant_code, numero_h, student_id) DO NOTHING;
  `);
  liensEcolePrets = true;
}

// Élèves de l'établissement suivis par ce membre actif : enfants reliés par la
// direction, ou fiche élève portant son NuméroH (élève / parent).
export async function elevesLiesEcole(code, numeroH) {
  if (!code || !numeroH) return [];
  await ensureLiensParentsEcole();
  return sequelize.query(
    `SELECT s.id, s.prenom, s.nom, s.niveau, c.nom AS classe
     FROM school_students s
     LEFT JOIN school_classrooms c ON c.id = s.classroom_id AND c.tenant_code = s.tenant_code
     WHERE s.tenant_code = :code
       AND EXISTS (SELECT 1 FROM school_members m WHERE m.tenant_code = :code AND m.numero_h = :nh AND m.is_active = true)
       AND (s.id IN (SELECT l.student_id FROM school_member_students l WHERE l.tenant_code = :code AND l.numero_h = :nh)
            OR s.numero_h = :nh OR s.parent_numero_h = :nh)
     ORDER BY s.prenom, s.nom`,
    { replacements: { code, nh: numeroH }, type: sequelize.QueryTypes.SELECT }
  );
}

// Membres actifs reliés à un élève (pour les notifications de bulletin)
async function membresLiesAEleve(code, studentId) {
  await ensureLiensParentsEcole();
  return sequelize.query(
    `SELECT DISTINCT m.numero_h FROM school_members m
     WHERE m.tenant_code = :code AND m.is_active = true
       AND m.numero_h IN (SELECT l.numero_h FROM school_member_students l WHERE l.tenant_code = :code AND l.student_id = :sid)`,
    { replacements: { code, sid: studentId }, type: sequelize.QueryTypes.SELECT }
  );
}

// NuméroH de l'élève ou du parent saisi sur la fiche élève : la personne devient
// membre de l'établissement et l'élève est relié à son compte, sinon elle ne
// pourrait pas ouvrir l'espace parent / élève.
async function relierComptesFiche(code, tenantName, studentId, comptes, par) {
  await ensureLiensParentsEcole();
  const avertissements = [];
  for (const { saisie, role } of comptes) {
    const v = String(saisie || '').trim();
    if (!v) continue;
    const trouve = await trouverOuPreparerPersonne(await numeroHComplet(v)).catch(() => ({}));
    const p = trouve?.personne;
    if (!p) { avertissements.push(`NuméroH « ${v} » introuvable : ${role === 'parent' ? 'le parent' : "l'élève"} n'a pas été relié(e).`); continue; }
    // Déjà relié(e) à cet élève : rien à refaire (pas de notification à chaque modification)
    const [deja] = await sequelize.query(
      `SELECT 1 AS ok FROM school_member_students l JOIN school_members m ON m.tenant_code=l.tenant_code AND m.numero_h=l.numero_h AND m.is_active=true
        WHERE l.tenant_code=:code AND l.numero_h=:n AND l.student_id=:sid LIMIT 1`,
      { replacements: { code, n: p.numero_h, sid: studentId }, type: sequelize.QueryTypes.SELECT }
    );
    if (deja) continue;
    await sequelize.query(
      `INSERT INTO school_members (tenant_code,numero_h,role,linked_student_id,nom_display,added_by)
       VALUES(:code,:n,:role,:sid,:nom,:by)
       ON CONFLICT(tenant_code,numero_h) DO UPDATE SET linked_student_id=COALESCE(school_members.linked_student_id,EXCLUDED.linked_student_id),is_active=true`,
      { replacements: { code, n: p.numero_h, role, sid: studentId, nom: [p.prenom, p.nom].filter(Boolean).join(' '), by: par } }
    );
    await sequelize.query(
      `INSERT INTO school_member_students (tenant_code,numero_h,student_id) VALUES(:code,:n,:sid)
       ON CONFLICT (tenant_code,numero_h,student_id) DO NOTHING`,
      { replacements: { code, n: p.numero_h, sid: studentId } }
    );
    // Notification enregistrée pour la personne et dans le journal de l'établissement (règle 4)
    await notifierMembreEtablissement(code, p.numero_h, 'school_member', `Vous avez été ajouté(e) à l'établissement "${tenantName}" (rôle : ${role}).`, { url: `/gestion-ecole/${code}` });
  }
  return avertissements;
}

// Classe choisie sur la fiche : elle doit appartenir à CET établissement
async function classeDeLEcole(code, classroomId) {
  if (classroomId === undefined || classroomId === null || classroomId === '') return null;
  const [c] = await sequelize.query(
    `SELECT id FROM school_classrooms WHERE id=:id AND tenant_code=:code LIMIT 1`,
    { replacements: { id: parseInt(classroomId, 10) || 0, code }, type: sequelize.QueryTypes.SELECT }
  );
  return c ? c.id : null;
}

async function verifyTenantProprietaire(req, res, next) {
  const { tenantCode } = req.params;
  const role = req.user?.role || '';
  const isAdminUser = !!(req.user?.isMasterAdmin || role === 'admin' || role === 'super-admin');
  try {
    if (isAdminUser) {
      const [tenant] = await sequelize.query(`SELECT * FROM management_tenants WHERE tenant_code = :code LIMIT 1`, { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT });
      req.tenant = tenant || { tenant_code: tenantCode, name: 'École Admin', type: 'school', owner_numero_h: 'ADMIN-G7', is_active: true };
      return next();
    }
    const [tenant] = await sequelize.query(`SELECT * FROM management_tenants WHERE tenant_code = :code AND owner_numero_h = :n LIMIT 1`, { replacements: { code: tenantCode, n: req.userId }, type: sequelize.QueryTypes.SELECT });
    if (!tenant) return res.status(403).json({ success: false, message: 'Accès refusé à cet espace école.' });
    req.tenant = tenant;
    return enforceGestionAccess(req, res, next);
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
}

// GET /info
router.get('/:tenantCode/info', authenticate, verifyTenant, async (req, res) => {
  res.json({ success: true, tenant: req.tenant });
});

// PUT /:tenantCode/settings — mise à jour nom, logo, contact
router.put('/:tenantCode/settings', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureTenantExtraColumns();
    const { name, logo_url, address, phone, email, description, horaires, phone_urgence } = req.body;
    const code = req.params.tenantCode;
    await sequelize.query(
      `UPDATE management_tenants SET
        name          = COALESCE(:name, name),
        logo_url      = COALESCE(NULLIF(:logo, ''), logo_url),
        address       = :address,
        phone         = :phone,
        email         = :email,
        description   = :desc,
        horaires      = :horaires,
        phone_urgence = :phone_urgence
       WHERE tenant_code = :code`,
      { replacements: { name: name || null, hasLogo: logo_url !== undefined, logo: logo_url || null, address: address || null, phone: phone || null, email: email || null, desc: description || null, horaires: horaires || null, phone_urgence: phone_urgence || null, code } }
    );
    const [updated] = await sequelize.query(
      `SELECT * FROM management_tenants WHERE tenant_code = :code LIMIT 1`,
      { replacements: { code }, type: sequelize.QueryTypes.SELECT }
    );
    await syncAccountFromTenant(req.params.tenantCode);
    res.json({ success: true, tenant: updated });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// GET /dashboard
router.get('/:tenantCode/dashboard', authenticate, verifyTenant, async (req, res) => {
  try {
    const code = req.params.tenantCode;
    await preparerEncaissements();
    const q = (sql, rep) => sequelize.query(sql, { replacements: rep, type: sequelize.QueryTypes.SELECT }).then(r => r[0]).catch(() => ({ c: 0, t: 0 }));
    const [stu, sta, cls, fees, recent, pres, encaisse, impayes] = await Promise.all([
      q(`SELECT COUNT(*) as c FROM school_students WHERE tenant_code=:code AND statut='actif'`, { code }),
      q(`SELECT COUNT(*) as c FROM school_staff WHERE tenant_code=:code AND is_active=true`, { code }),
      q(`SELECT COUNT(*) as c FROM school_classrooms WHERE tenant_code=:code`, { code }),
      q(`SELECT COALESCE(SUM(montant-COALESCE(montant_paye,0)),0) as t FROM school_fees WHERE tenant_code=:code AND est_paye=false`, { code }),
      sequelize.query(`SELECT * FROM school_students WHERE tenant_code=:code ORDER BY created_at DESC LIMIT 6`, { replacements: { code }, type: sequelize.QueryTypes.SELECT }).catch(() => []),
      q(`SELECT COUNT(*) as c FROM school_attendance WHERE tenant_code=:code AND date_presence=CURRENT_DATE AND est_present=true`, { code }),
      q(`SELECT COALESCE(SUM(montant),0) as t FROM ${tableEncaissements('school_fees', 'f.date_paiement')} WHERE tenant_code=:code AND date_encaisse>=date_trunc('month',CURRENT_DATE)`, { code }),
      q(`SELECT COUNT(*) as c FROM school_fees WHERE tenant_code=:code AND est_paye=false`, { code }),
    ]);
    // Noms lus par la page de gestion (totalStudents…), plus l'ancien format « stats »
    res.json({
      success: true,
      totalStudents: +(stu.c||0), totalStaff: +(sta.c||0), totalClassrooms: +(cls.c||0),
      presentToday: +(pres.c||0), feesCollected: +(encaisse.t||0), unpaidFees: +(impayes.c||0),
      stats: { students: +(stu.c||0), staff: +(sta.c||0), classrooms: +(cls.c||0), feesPending: +(fees.t||0) },
      recentStudents: recent,
    });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── ÉLÈVES ──────────────────────────────────────────────────────────────────

router.get('/:tenantCode/students', authenticate, verifyTenant, async (req, res) => {
  try {
    const { search, classroom_id } = req.query;
    let q = `SELECT s.*,c.nom as classe FROM school_students s LEFT JOIN school_classrooms c ON s.classroom_id=c.id AND c.tenant_code=s.tenant_code WHERE s.tenant_code=:code AND s.statut='actif'`;
    if (search) q += ` AND (s.nom ILIKE :s OR s.prenom ILIKE :s OR s.numero_matricule ILIKE :s)`;
    if (classroom_id) q += ` AND s.classroom_id=:cid`;
    q += ` ORDER BY s.nom`;
    const rows = await sequelize.query(q, { replacements: { code: req.params.tenantCode, s: `%${search || ''}%`, cid: classroom_id || null }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, students: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/students', authenticate, verifyTenant, async (req, res) => {
  try {
    const { nom, prenom, date_naissance, sexe, telephone_parent, nom_parent, adresse, classroom_id, niveau, numero_h, parent_numero_h, photo_url } = req.body;
    if (!nom || !prenom) return res.status(400).json({ success: false, message: 'Nom et prénom obligatoires.' });
    const code = req.params.tenantCode;
    await ensureSchoolColumns();
    // Photo facultative, enregistrée dans la base (table fichiers)
    // Matricule : celui de l'école s'il est donné (jamais deux fois le même), sinon automatique
    const matChoisi = String(req.body.numero_matricule || '').trim();
    if (matChoisi) {
      const pris = await matriculePris(code, matChoisi);
      if (pris) return res.status(409).json({ success: false, message: `Le matricule ${matChoisi} est déjà celui de ${pris.prenom} ${pris.nom}.` });
    }
    const photo = await photoDepuisFormulaire(photo_url, { proprietaire: code, usage: 'photo-eleve' });
    // Le matricule est saisi par l'établissement (chaque école, chaque université a déjà le sien)
    if (!matChoisi && !req.body.matricule_automatique) return res.status(400).json({ success: false, message: "Saisissez le matricule de l'apprenant." });
    const mat = matChoisi || await nouveauMatricule(code);
    // Seule une classe de cette école peut être choisie
    const cid = await classeDeLEcole(code, classroom_id);
    const [rows] = await sequelize.query(
      `INSERT INTO school_students (tenant_code,nom,prenom,date_naissance,sexe,telephone_parent,nom_parent,adresse,classroom_id,numero_matricule,niveau,numero_h,parent_numero_h,photo_url) VALUES(:code,:nom,:prenom,:dob,:sexe,:tel,:parent,:adr,:cid,:mat,:niveau,:nh,:pnh,:photo) RETURNING *`,
      { replacements: { code, nom, prenom, dob: date_naissance || null, sexe: sexe || 'M', tel: telephone_parent || null, parent: nom_parent || null, adr: adresse || null, cid, mat, niveau: niveau || null, nh: numero_h || null, pnh: parent_numero_h || null, photo }, type: sequelize.QueryTypes.INSERT }
    );
    const avertissements = await relierComptesFiche(code, req.tenant.name, rows[0].id,
      [{ saisie: numero_h, role: 'apprenant' }, { saisie: parent_numero_h, role: 'parent' }], req.userId);
    res.json({ success: true, student: rows[0], avertissements });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/students/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const { nom, prenom, date_naissance, sexe, telephone_parent, nom_parent, adresse, classroom_id, statut, niveau, numero_h, parent_numero_h, photo_url } = req.body;
    if (!nom || !prenom) return res.status(400).json({ success: false, message: 'Nom et prénom obligatoires.' });
    await ensureSchoolColumns();
    const matChoisi = String(req.body.numero_matricule || '').trim();
    if (matChoisi) {
      const pris = await matriculePris(req.params.tenantCode, matChoisi, req.params.id);
      if (pris) return res.status(409).json({ success: false, message: `Le matricule ${matChoisi} est déjà celui de ${pris.prenom} ${pris.nom}.` });
    }
    const photo = await photoDepuisFormulaire(photo_url, { proprietaire: req.params.tenantCode, usage: 'photo-eleve' });
    // Classe envoyée par le formulaire (vide = aucune classe) ; absente = inchangée
    const changeClasse = Object.prototype.hasOwnProperty.call(req.body, 'classroom_id');
    const cid = changeClasse ? await classeDeLEcole(req.params.tenantCode, classroom_id) : null;
    // Un champ que le formulaire n'envoie pas garde sa valeur enregistrée
    await sequelize.query(
      `UPDATE school_students SET nom=:nom,prenom=:prenom,date_naissance=:dob,sexe=COALESCE(:sexe,sexe),telephone_parent=:tel,
         nom_parent=COALESCE(:parent,nom_parent),adresse=COALESCE(:adr,adresse),classroom_id=CASE WHEN :changeClasse THEN :cid ELSE classroom_id END,statut=:statut,
         niveau=COALESCE(:niveau,niveau),numero_h=:nh,parent_numero_h=:pnh,photo_url=COALESCE(:photo,photo_url),
         numero_matricule=COALESCE(:mat,numero_matricule)
       WHERE id=:id AND tenant_code=:code`,
      { replacements: { mat: matChoisi || null, nom, prenom, dob: date_naissance ? String(date_naissance).slice(0, 10) : null, sexe: sexe || null, tel: telephone_parent || null, parent: nom_parent || null, adr: adresse || null, cid, changeClasse, statut: statut || 'actif', niveau: niveau || null, nh: numero_h || null, pnh: parent_numero_h || null, photo, id: req.params.id, code: req.params.tenantCode } }
    );
    const [eleve] = await sequelize.query(`SELECT s.*,c.nom as classe FROM school_students s LEFT JOIN school_classrooms c ON c.id=s.classroom_id WHERE s.id=:id AND s.tenant_code=:code`,
      { replacements: { id: req.params.id, code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT });
    if (!eleve) return res.status(404).json({ success: false, message: 'Élève introuvable.' });
    const avertissements = await relierComptesFiche(req.params.tenantCode, req.tenant.name, eleve.id,
      [{ saisie: numero_h, role: 'apprenant' }, { saisie: parent_numero_h, role: 'parent' }], req.userId);
    res.json({ success: true, student: eleve, avertissements });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/students/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`UPDATE school_students SET statut='inactif' WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── PERSONNEL ───────────────────────────────────────────────────────────────

router.get('/:tenantCode/staff', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureStaffPhotoColumn();
    await preparerColonnesSite('school_staff');
    // Le personnel est aussi la liste des employés : chacun avec son accès à la gestion
    await employesDansLePersonnel(req.params.tenantCode, 'school_staff');
    const rows = await sequelize.query(`SELECT * FROM school_staff WHERE tenant_code=:code AND is_active=true ORDER BY nom`, { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT });
    const acces = await accesDuPersonnel(req.params.tenantCode);
    res.json({ success: true, staff: rows.map((r) => ({ ...r, acces_gestion: acces.get(String(r.numero_h || '').trim().toLowerCase()) || 'aucun' })) });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/staff', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureStaffPhotoColumn();
    const { role, matieres, specialite, telephone, email, photo_url, numero_h } = req.body;
    if (!String(telephone || email || numero_h || '').trim() && !(req.body.nom && req.body.prenom)) {
      return res.status(400).json({ success: false, message: "Indiquez au moins le téléphone, l'e-mail ou le nom de l'enseignant." });
    }
    const { nh, personne, codePremiereConnexion } = await personnelRelie({ numero_h, telephone, email });
    const { nom, prenom } = nomPersonnel({ ...req.body }, personne);
    const code = req.params.tenantCode;
    const doublon = await personnelEnDouble(code, { telephone, numeroH: nh });
    if (doublon) return res.status(409).json({ success: false, message: messageDoublonPersonnel(doublon), staffId: doublon.id });
    const refus = await definirAccesPersonnel(req, { numeroH: nh, nom: `${prenom} ${nom}`.trim(), poste: role || 'Enseignant', niveau: req.body.acces_gestion });
    if (refus.erreur) return res.status(403).json({ success: false, message: refus.erreur });
    const mat = await prochainNumero('school_staff', code, `PROF-${code.slice(-4)}-`, 3);
    const mats = matieres || (specialite ? [specialite] : []);
    await preparerColonnesSite('school_staff');
    const photo = await photoDepuisFormulaire(photo_url, { proprietaire: code, usage: 'photo-personnel' });
    const [rows] = await sequelize.query(
      `INSERT INTO school_staff (tenant_code,nom,prenom,role,matieres,specialite,matiere,telephone,email,matricule,photo_url,numero_h,profil,sur_site) VALUES(:code,:nom,:prenom,:role,:mats::jsonb,:spec,:spec,:tel,:email,:mat,:photo,:nh,:profil,COALESCE(:surSite,true)) RETURNING *`,
      { replacements: { code, nom, prenom, role: role || 'Enseignant', mats: JSON.stringify(mats), spec: specialite || mats[0] || null, tel: telephone || null, email: email || null, mat, photo, nh, ...champsSitePersonnel(req.body) }, type: sequelize.QueryTypes.INSERT }
    );
    await nommerComptePrepare(nh, prenom, nom);
    if (nh) {
      // L'enseignant est prévenu : il pourra marquer le début et la fin de ses cours
      await notifierMembreEtablissement(code, nh, 'school_member', `Vous êtes enregistré(e) au personnel de « ${req.tenant.name} ». Marquez le début et la fin de vos cours dans l'application de l'école : gestions.moftal.com/gestion-ecole/${code}/enseignant`, { url: `/gestion-ecole/${code}` });
    }
    // Droits de l'enseignant (appel, notes de ses classes) choisis sur la fiche
    await enregistrerDroitsEnseignant(code, rows[0].id, req.body);
    res.json({ success: true, staff: { ...rows[0], droit_appel: req.body.droit_appel === true, droit_notes: req.body.droit_notes === true }, codePremiereConnexion: codePremiereConnexion || null });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/staff/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureStaffPhotoColumn();
    const { role, matieres, specialite, telephone, email, photo_url, numero_h } = req.body;
    const { nh, personne, codePremiereConnexion } = await personnelRelie({ numero_h, telephone, email });
    const { nom, prenom } = nomPersonnel({ ...req.body }, personne);
    const doublon = await personnelEnDouble(req.params.tenantCode, { telephone, numeroH: nh }, req.params.id);
    if (doublon) return res.status(409).json({ success: false, message: messageDoublonPersonnel(doublon), staffId: doublon.id });
    const [ancien] = await sequelize.query(`SELECT numero_h FROM school_staff WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT });
    const refus = await definirAccesPersonnel(req, { numeroH: nh, nom: `${prenom} ${nom}`.trim(), poste: role, niveau: req.body.acces_gestion });
    if (refus.erreur) return res.status(403).json({ success: false, message: refus.erreur });
    // Fiche reliée à une autre personne : l'ancienne perd son accès
    if (ancien?.numero_h && String(ancien.numero_h).toLowerCase() !== String(nh || '').toLowerCase()) await retirerAccesPersonnel(req.params.tenantCode, ancien.numero_h);
    const mats = matieres || (specialite ? [specialite] : []);
    await preparerColonnesSite('school_staff');
    const photo = await photoDepuisFormulaire(photo_url, { proprietaire: req.params.tenantCode, usage: 'photo-personnel' });
    await sequelize.query(
      `UPDATE school_staff SET nom=:nom,prenom=:prenom,role=COALESCE(:role,role),matieres=:mats::jsonb,specialite=:spec,matiere=:spec,
         telephone=:tel,email=COALESCE(:email,email),photo_url=COALESCE(:photo,photo_url),numero_h=:nh,
         profil=COALESCE(:profil,profil),sur_site=COALESCE(:surSite,sur_site)
       WHERE id=:id AND tenant_code=:code`,
      { replacements: { nom, prenom, role: role || null, mats: JSON.stringify(mats), spec: specialite || mats[0] || null, tel: telephone || null, email: email || null, photo, nh, ...champsSitePersonnel(req.body), id: req.params.id, code: req.params.tenantCode } }
    );
    await nommerComptePrepare(nh, prenom, nom);
    await enregistrerDroitsEnseignant(req.params.tenantCode, req.params.id, req.body);
    res.json({ success: true, codePremiereConnexion: codePremiereConnexion || null });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/staff/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const [rows] = await sequelize.query(`UPDATE school_staff SET is_active=false WHERE id=:id AND tenant_code=:code RETURNING numero_h`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    // Retiré du personnel = plus d'accès à la gestion
    await retirerAccesPersonnel(req.params.tenantCode, rows?.[0]?.numero_h);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── CLASSES ─────────────────────────────────────────────────────────────────

router.get('/:tenantCode/classrooms', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureEnseignantsClasses();
    await ensureStaffPhotoColumn();
    const rows = await sequelize.query(
      // Élèves d'une classe : ceux qui y sont rattachés, sinon ceux du même niveau
      `SELECT c.*,c.professeur_principal_id as professeur_id,s.nom as prof_nom,s.prenom as prof_prenom,
              COUNT(st.id)::int as nb_eleves, COUNT(st.id)::int as student_count,
              COALESCE((SELECT json_agg(json_build_object('id',e.id,'prenom',e.prenom,'nom',e.nom,'photo_url',e.photo_url,'specialite',e.specialite) ORDER BY e.prenom)
                        FROM school_staff e WHERE e.tenant_code=c.tenant_code AND e.is_active=true
                          AND (e.id=c.professeur_principal_id OR e.id IN (SELECT t.staff_id FROM school_classroom_teachers t WHERE t.classroom_id=c.id))), '[]'::json) AS enseignants
       FROM school_classrooms c
       LEFT JOIN school_staff s ON c.professeur_principal_id=s.id AND s.tenant_code=c.tenant_code
       LEFT JOIN school_students st ON st.tenant_code=c.tenant_code AND st.statut='actif'
         AND (st.classroom_id=c.id OR (st.classroom_id IS NULL AND st.niveau=c.niveau))
       WHERE c.tenant_code=:code GROUP BY c.id,s.nom,s.prenom ORDER BY c.nom`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, classrooms: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/classrooms', authenticate, verifyTenant, async (req, res) => {
  try {
    const { nom, niveau, capacite, professeur_principal_id, professeur_id } = req.body;
    if (!nom) return res.status(400).json({ success: false, message: 'Nom obligatoire.' });
    // Photo de la salle (facultative), montrée sur le site
    await preparerColonnesSite('school_classrooms');
    const photo = await photoDepuisFormulaire(req.body.photo_url, { proprietaire: req.params.tenantCode, usage: 'photo-classe' });
    const [rows] = await sequelize.query(
      `INSERT INTO school_classrooms (tenant_code,nom,niveau,capacite,professeur_principal_id,photo_url) VALUES(:code,:nom,:niveau,:cap,:prof,:photo) RETURNING *, professeur_principal_id as professeur_id`,
      { replacements: { code: req.params.tenantCode, nom, niveau: niveau || null, cap: capacite || 30, prof: professeur_principal_id || professeur_id || null, photo }, type: sequelize.QueryTypes.INSERT }
    );
    await enregistrerEnseignantsClasse(req.params.tenantCode, rows[0].id, req.body.enseignants, professeur_principal_id || professeur_id);
    const [nb] = await sequelize.query(
      `SELECT COUNT(*)::int as c FROM school_students WHERE tenant_code=:code AND statut='actif' AND classroom_id IS NULL AND niveau=:niveau`,
      { replacements: { code: req.params.tenantCode, niveau: niveau || null }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, classroom: { ...rows[0], student_count: nb?.c || 0, nb_eleves: nb?.c || 0 } });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/classrooms/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const { nom, niveau, capacite, professeur_principal_id, professeur_id } = req.body;
    if (!nom) return res.status(400).json({ success: false, message: 'Nom obligatoire.' });
    await preparerColonnesSite('school_classrooms');
    const photo = await photoDepuisFormulaire(req.body.photo_url, { proprietaire: req.params.tenantCode, usage: 'photo-classe' });
    await sequelize.query(
      `UPDATE school_classrooms SET nom=:nom,niveau=:niveau,capacite=:cap,professeur_principal_id=:prof,photo_url=COALESCE(:photo,photo_url) WHERE id=:id AND tenant_code=:code`,
      { replacements: { nom, niveau: niveau || null, cap: capacite || 30, prof: professeur_principal_id || professeur_id || null, photo, id: req.params.id, code: req.params.tenantCode } }
    );
    if (Array.isArray(req.body.enseignants)) await enregistrerEnseignantsClasse(req.params.tenantCode, req.params.id, req.body.enseignants, professeur_principal_id || professeur_id);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/classrooms/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`DELETE FROM school_classrooms WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Emploi du temps hebdomadaire d'une classe — tableau [{jour, heure_debut, heure_fin, matiere}]
router.put('/:tenantCode/classrooms/:id/schedule', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`ALTER TABLE school_classrooms ADD COLUMN IF NOT EXISTS emploi_du_temps JSONB DEFAULT '[]';`);
    const { emploi_du_temps } = req.body;
    await sequelize.query(
      `UPDATE school_classrooms SET emploi_du_temps=:edt::jsonb WHERE id=:id AND tenant_code=:code`,
      { replacements: { edt: JSON.stringify(emploi_du_temps || []), id: req.params.id, code: req.params.tenantCode } }
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── PRÉSENCES ───────────────────────────────────────────────────────────────

router.get('/:tenantCode/attendance', authenticate, verifyTenant, async (req, res) => {
  try {
    const { date, classroom_id } = req.query;
    const d = date || new Date().toISOString().split('T')[0];
    let q = `SELECT a.*,COALESCE(a.statut, CASE WHEN a.est_present THEN 'present' ELSE 'absent' END) as statut,
                    s.nom,s.prenom,s.numero_matricule
             FROM school_attendance a LEFT JOIN school_students s ON a.student_id=s.id AND s.tenant_code=a.tenant_code
             WHERE a.tenant_code=:code AND a.date_presence=:date`;
    if (classroom_id) q += ` AND a.classroom_id=:cid`;
    const rows = await sequelize.query(q, { replacements: { code: req.params.tenantCode, date: d, cid: classroom_id || null }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, attendance: rows, records: rows, date: d });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/attendance', authenticate, verifyTenant, async (req, res) => {
  try {
    const { records, classroom_id } = req.body;
    if (!Array.isArray(records) || records.length === 0) return res.status(400).json({ success: false, message: 'Aucune présence à enregistrer.' });
    const code = req.params.tenantCode;
    // Date choisie dans la page (appel d'un autre jour), sinon aujourd'hui
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.body.date || '') ? req.body.date : new Date().toISOString().split('T')[0];
    // Un seul enregistrement par élève et par jour : le nouvel appel remplace l'ancien
    await sequelize.transaction(async (t) => {
      for (const r of records) {
        // « statut » (page de gestion) ou « est_present » (ancien format)
        const statut = r.statut || (r.est_present === false ? 'absent' : 'present');
        await sequelize.query(`DELETE FROM school_attendance WHERE tenant_code=:code AND date_presence=:date AND student_id=:sid`, { replacements: { code, date, sid: r.student_id }, transaction: t });
        await sequelize.query(
          `INSERT INTO school_attendance (tenant_code,student_id,classroom_id,date_presence,est_present,statut,motif_absence) VALUES(:code,:sid,:cid,:date,:present,:statut,:motif)`,
          { replacements: { code, sid: r.student_id, cid: r.classroom_id || classroom_id || null, date, present: statut !== 'absent', statut, motif: r.motif_absence || null }, transaction: t }
        );
      }
    });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Historique agrégé des présences — total présent/absent par élève d'une classe,
// sur toute la période enregistrée (pas seulement le jour affiché).
router.get('/:tenantCode/attendance/summary', authenticate, verifyTenant, async (req, res) => {
  try {
    const { classroom_id } = req.query;
    if (!classroom_id) return res.status(400).json({ success: false, message: 'classroom_id requis.' });
    const rows = await sequelize.query(
      `SELECT s.id as student_id, s.nom, s.prenom,
              COUNT(*) FILTER (WHERE a.est_present) as presences,
              COUNT(*) FILTER (WHERE NOT a.est_present) as absences,
              COUNT(a.id) as total
       FROM school_students s
       JOIN school_classrooms c ON c.id=:cid AND c.tenant_code=s.tenant_code
       LEFT JOIN school_attendance a ON a.student_id=s.id AND a.tenant_code=s.tenant_code
       WHERE s.tenant_code=:code AND s.statut='actif'
         AND (s.classroom_id=c.id OR (s.classroom_id IS NULL AND s.niveau=c.niveau))
       GROUP BY s.id, s.nom, s.prenom ORDER BY s.nom`,
      { replacements: { code: req.params.tenantCode, cid: classroom_id }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, summary: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── NOTES ───────────────────────────────────────────────────────────────────

router.get('/:tenantCode/grades', authenticate, verifyTenant, async (req, res) => {
  try {
    const { student_id, classroom_id, periode, annee } = req.query;
    let q = `SELECT g.*,s.nom as student_nom,s.prenom as student_prenom FROM school_grades g LEFT JOIN school_students s ON g.student_id=s.id AND s.tenant_code=g.tenant_code WHERE g.tenant_code=:code`;
    if (student_id) q += ` AND g.student_id=:sid`;
    if (classroom_id) q += ` AND g.classroom_id=:cid`;
    if (periode) q += ` AND g.periode=:periode`;
    if (anneeValide(annee)) q += ` AND g.annee_scolaire=:annee`;
    q += ` ORDER BY g.created_at DESC`;
    const rows = await sequelize.query(q, { replacements: { code: req.params.tenantCode, sid: student_id, cid: classroom_id, periode, annee: anneeValide(annee) }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, grades: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/grades', authenticate, verifyTenant, async (req, res) => {
  try {
    const { student_id, classroom_id, matiere, note, note_max, coefficient, periode, commentaire, annee_scolaire } = req.body;
    if (!student_id || !matiere || note === undefined || note === null || note === '' || Number.isNaN(+note)) {
      return res.status(400).json({ success: false, message: 'Élève, matière et note obligatoires.' });
    }
    if (+note < 0 || +note > (+note_max || 20)) return res.status(400).json({ success: false, message: `La note doit être entre 0 et ${+note_max || 20}.` });
    const [rows] = await sequelize.query(
      `INSERT INTO school_grades (tenant_code,student_id,classroom_id,matiere,note,note_max,coefficient,periode,commentaire,annee_scolaire) VALUES(:code,:sid,:cid,:mat,:note,:nmax,:coeff,:periode,:comm,:annee) RETURNING *`,
      { replacements: { code: req.params.tenantCode, sid: student_id, cid: classroom_id || null, mat: matiere, note, nmax: note_max || 20, coeff: coefficient || 1, periode, comm: commentaire, annee: anneeValide(annee_scolaire) || anneeScolaireEnCours() }, type: sequelize.QueryTypes.INSERT }
    );
    res.json({ success: true, grade: rows[0] });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/grades/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const { matiere, note, note_max, coefficient, periode, commentaire, annee_scolaire } = req.body;
    if (!matiere || note === undefined || note === null || note === '' || Number.isNaN(+note)) {
      return res.status(400).json({ success: false, message: 'Matière et note obligatoires.' });
    }
    if (+note < 0 || +note > (+note_max || 20)) return res.status(400).json({ success: false, message: `La note doit être entre 0 et ${+note_max || 20}.` });
    await sequelize.query(
      `UPDATE school_grades SET matiere=:mat,note=:note,note_max=:nmax,coefficient=:coeff,periode=:periode,commentaire=:comm,annee_scolaire=COALESCE(:annee,annee_scolaire) WHERE id=:id AND tenant_code=:code`,
      { replacements: { annee: anneeValide(annee_scolaire), mat: matiere, note, nmax: note_max || 20, coeff: coefficient || 1, periode, comm: commentaire, id: req.params.id, code: req.params.tenantCode } }
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/grades/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`DELETE FROM school_grades WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── FRAIS SCOLAIRES ─────────────────────────────────────────────────────────

router.get('/:tenantCode/fees', authenticate, verifyTenant, async (req, res) => {
  try {
    const rows = await sequelize.query(
      `SELECT f.*,s.nom as student_nom,s.prenom as student_prenom,s.numero_matricule,s.telephone_parent FROM school_fees f LEFT JOIN school_students s ON f.student_id=s.id AND s.tenant_code=f.tenant_code WHERE f.tenant_code=:code ORDER BY f.created_at DESC`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, fees: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/fees', authenticate, verifyTenant, async (req, res) => {
  try {
    const { student_id, montant, type_frais, periode, echeance } = req.body;
    if (!student_id || !montant || Number.isNaN(+montant)) return res.status(400).json({ success: false, message: 'Élève et montant obligatoires.' });
    const [rows] = await sequelize.query(
      `INSERT INTO school_fees (tenant_code,student_id,montant,montant_paye,est_paye,type_frais,periode,echeance) VALUES(:code,:sid,:montant,0,false,:type,:periode,:ech) RETURNING *`,
      { replacements: { code: req.params.tenantCode, sid: student_id, montant, type: type_frais || null, periode: periode || null, ech: echeance || null }, type: sequelize.QueryTypes.INSERT }
    );
    res.json({ success: true, fee: rows[0] });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/fees/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    const { montant, type_frais, echeance } = req.body;
    if (!montant || Number.isNaN(+montant) || +montant <= 0) return res.status(400).json({ success: false, message: 'Montant obligatoire.' });
    const [fee] = await sequelize.query(
      `UPDATE school_fees SET montant=:montant,type_frais=COALESCE(:type,type_frais),echeance=:ech,
         est_paye=(COALESCE(montant_paye,0)>=:montant)
       WHERE id=:id AND tenant_code=:code RETURNING *`,
      { replacements: { montant: Math.round(+montant), type: type_frais || null, ech: echeance ? String(echeance).slice(0, 10) : null, id: req.params.id, code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    if (!fee) return res.status(404).json({ success: false, message: 'Frais introuvable.' });
    res.json({ success: true, fee });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/fees/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`DELETE FROM school_fees WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/fees/:id/pay', authenticate, verifyTenant, async (req, res) => {
  try {
    const { montant_paye, versement } = req.body;
    const v = versement === undefined || versement === null || versement === '' ? null : Math.round(+versement);
    if (v !== null && (Number.isNaN(v) || v <= 0)) return res.status(400).json({ success: false, message: 'Montant du versement invalide.' });
    // « versement » : somme reçue aujourd'hui, ajoutée à ce qui est déjà payé
    // (jamais plus que le montant dû) ; sans montant précisé, le frais est réglé en entier
    await preparerEncaissements();
    const code = req.params.tenantCode;
    // Le versement et sa date : enregistrés ensemble, ou rien
    const fee = await sequelize.transaction(async (t) => {
      const [avant] = await sequelize.query(
        `SELECT * FROM school_fees WHERE id=:id AND tenant_code=:code FOR UPDATE`,
        { replacements: { id: req.params.id, code }, type: sequelize.QueryTypes.SELECT, transaction: t }
      );
      // Déjà soldé (double clic) : rien ne change, surtout pas la date du paiement
      if (!avant || avant.est_paye) return avant;
      const [apres] = await sequelize.query(
      `UPDATE school_fees SET
         montant_paye = CASE WHEN :v::numeric IS NOT NULL THEN LEAST(montant, COALESCE(montant_paye,0) + :v::numeric) ELSE COALESCE(:mp::numeric, montant) END,
         est_paye     = (CASE WHEN :v::numeric IS NOT NULL THEN LEAST(montant, COALESCE(montant_paye,0) + :v::numeric) ELSE COALESCE(:mp::numeric, montant) END) >= montant,
         date_paiement = CURRENT_DATE
       WHERE id=:id AND tenant_code=:code RETURNING *`,
      { replacements: { v, mp: montant_paye === undefined || montant_paye === '' ? null : montant_paye, id: req.params.id, code }, type: sequelize.QueryTypes.SELECT, transaction: t }
      );
      await noterEncaissement(t, { code, source: 'school_fees', id: avant.id, avant: avant.montant_paye, dateAvant: avant.date_paiement, apres: apres.montant_paye });
      return apres;
    });
    if (!fee) return res.status(404).json({ success: false, message: 'Frais introuvable.' });
    res.json({ success: true, fee });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});


// ─── MIDDLEWARE MEMBRE ────────────────────────────────────────────────────────

async function verifyMemberProprietaire(req, res, next) {
  const { tenantCode } = req.params;
  try {
    const [tenant] = await sequelize.query(
      `SELECT * FROM management_tenants WHERE tenant_code=:code LIMIT 1`,
      { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    if (!tenant) return res.status(404).json({ success: false, message: 'Espace introuvable.' });
    req.tenant = tenant;
    if (tenant.owner_numero_h === req.userId) {
      req.member = { role: 'directeur', numero_h: req.userId };
      return enforceGestionAccess(req, res, next);
    }
    const [member] = await sequelize.query(
      `SELECT * FROM school_members WHERE tenant_code=:code AND numero_h=:n AND is_active=true LIMIT 1`,
      { replacements: { code: tenantCode, n: req.userId }, type: sequelize.QueryTypes.SELECT }
    );
    if (!member) return res.status(403).json({ success: false, message: 'Vous n\'êtes pas membre de cet établissement.' });
    req.member = member;
    return enforceGestionAccess(req, res, next);
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
}

// ─── MEMBRES (par numéroH) ────────────────────────────────────────────────────

router.get('/:tenantCode/members', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureLiensParentsEcole();
    const rows = await sequelize.query(
      `SELECT m.*,u.prenom,u.nom_famille AS nom,u.photo,u.tel1 AS telephone_compte,u.email AS email_compte,
         COALESCE((SELECT json_agg(json_build_object('id',s.id,'prenom',s.prenom,'nom',s.nom,'numero_matricule',s.numero_matricule,'photo_url',s.photo_url,'classe',cl.nom) ORDER BY s.prenom)
                   FROM school_member_students l JOIN school_students s ON s.id=l.student_id AND s.tenant_code=l.tenant_code
                   LEFT JOIN school_classrooms cl ON cl.id=s.classroom_id
                   WHERE l.tenant_code=m.tenant_code AND l.numero_h=m.numero_h), '[]'::json) AS enfants
       FROM school_members m LEFT JOIN users u ON m.numero_h=u.numero_h WHERE m.tenant_code=:code AND m.is_active=true ORDER BY m.role,m.created_at`,
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, members: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/members/add', authenticate, verifyTenant, async (req, res) => {
  try {
    const { role, linked_student_id } = req.body;
    const code = req.params.tenantCode;
    // Téléphone, e-mail ou NuméroH ; sans compte, il est préparé (mot de passe
    // choisi par le parent à sa première connexion)
    const trouve = await trouverOuPreparerPersonne(req.body.numero_h || req.body.telephone);
    if (!trouve.personne) return res.status(trouve.statut).json({ success: false, message: trouve.erreur });
    const user = trouve.personne;
    const numero_h = user.numero_h;
    // Enfants donnés par leur matricule (un ou plusieurs) : tous doivent être de CET établissement
    const matricules = (Array.isArray(req.body.matricules) ? req.body.matricules : String(req.body.matricules || '').split(/[,;\s]+/))
      .map((m) => String(m).trim()).filter(Boolean);
    let enfantsParMatricule = [];
    if (matricules.length) {
      enfantsParMatricule = await sequelize.query(
        `SELECT id, numero_matricule FROM school_students WHERE tenant_code=:code AND statut='actif' AND LOWER(numero_matricule) IN (:m)`,
        { replacements: { code, m: matricules.map((m) => m.toLowerCase()) }, type: sequelize.QueryTypes.SELECT }
      );
      const trouves = new Set(enfantsParMatricule.map((e) => String(e.numero_matricule).toLowerCase()));
      const inconnus = matricules.filter((m) => !trouves.has(m.toLowerCase()));
      if (inconnus.length) return res.status(404).json({ success: false, message: `Matricule introuvable dans votre établissement : ${inconnus.join(', ')}.` });
    }
    // L'élève relié doit appartenir à CET établissement
    let sid = null;
    if (linked_student_id !== undefined && linked_student_id !== null && linked_student_id !== '') {
      const [eleve] = await sequelize.query(
        `SELECT id FROM school_students WHERE id=:sid AND tenant_code=:code LIMIT 1`,
        { replacements: { sid: parseInt(linked_student_id, 10) || 0, code }, type: sequelize.QueryTypes.SELECT }
      );
      if (!eleve) return res.status(404).json({ success: false, message: 'Apprenant introuvable dans cet établissement.' });
      sid = eleve.id;
    }
    await ensureLiensParentsEcole();
    // Nom tapé par l'école (utile quand le parent n'a pas encore complété son compte)
    const nomTape = String(req.body.nom_parent || '').trim().slice(0, 120);
    const nom_display = nomTape || [user.prenom, user.nom].filter(Boolean).join(' ');
    if (nomTape) {
      const [pr, ...reste] = nomTape.split(/\s+/);
      await nommerComptePrepare(numero_h, pr, reste.join(' '));
    }
    const [rows] = await sequelize.query(
      `INSERT INTO school_members (tenant_code,numero_h,role,linked_student_id,nom_display,added_by)
       VALUES(:code,:n,:role,:sid,:nom,:by)
       ON CONFLICT(tenant_code,numero_h) DO UPDATE SET role=EXCLUDED.role,linked_student_id=COALESCE(EXCLUDED.linked_student_id,school_members.linked_student_id),nom_display=COALESCE(NULLIF(:nomTape,''),school_members.nom_display,EXCLUDED.nom_display),is_active=true
       RETURNING *`,
      { replacements: { code, n: numero_h, role: role || 'parent', sid: sid || enfantsParMatricule[0]?.id || null, nom: nom_display, nomTape, by: req.userId }, type: sequelize.QueryTypes.INSERT }
    );
    // Un enfant de plus : les liens déjà enregistrés sont conservés
    for (const id of new Set([sid, ...enfantsParMatricule.map((e) => e.id)].filter(Boolean))) {
      await sequelize.query(
        `INSERT INTO school_member_students (tenant_code,numero_h,student_id) VALUES(:code,:n,:sid)
         ON CONFLICT (tenant_code,numero_h,student_id) DO NOTHING`,
        { replacements: { code, n: numero_h, sid: id } }
      );
    }
    await notifierMembreEtablissement(code, numero_h, 'school_member', `Vous avez été ajouté(e) à l'établissement "${req.tenant.name}" (rôle : ${role || 'parent'}). Suivez vos enfants dans l'application de l'école : gestions.moftal.com/gestion-ecole/${code}`, { url: `/gestion-ecole/${code}` });
    res.json({ success: true, member: rows[0], user: { prenom: user.prenom, nom: user.nom }, codePremiereConnexion: trouve.codePremiereConnexion || null });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Retirer un seul enfant du suivi d'un parent
router.delete('/:tenantCode/members/:id/students/:studentId', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureLiensParentsEcole();
    const code = req.params.tenantCode;
    const [member] = await sequelize.query(
      `SELECT numero_h FROM school_members WHERE id=:id AND tenant_code=:code LIMIT 1`,
      { replacements: { id: req.params.id, code }, type: sequelize.QueryTypes.SELECT }
    );
    if (!member) return res.status(404).json({ success: false, message: 'Membre introuvable.' });
    await sequelize.query(
      `DELETE FROM school_member_students WHERE tenant_code=:code AND numero_h=:n AND student_id=:sid`,
      { replacements: { code, n: member.numero_h, sid: req.params.studentId } }
    );
    await sequelize.query(
      `UPDATE school_members SET linked_student_id=NULL WHERE id=:id AND tenant_code=:code AND linked_student_id=:sid`,
      { replacements: { id: req.params.id, code, sid: req.params.studentId } }
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/members/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureLiensParentsEcole();
    const code = req.params.tenantCode;
    const [member] = await sequelize.query(
      `UPDATE school_members SET is_active=false,linked_student_id=NULL WHERE id=:id AND tenant_code=:code RETURNING numero_h`,
      { replacements: { id: req.params.id, code }, type: sequelize.QueryTypes.SELECT }
    );
    if (member) {
      await sequelize.query(
        `DELETE FROM school_member_students WHERE tenant_code=:code AND numero_h=:n`,
        { replacements: { code, n: member.numero_h } }
      );
    }
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// GET /:tenantCode/my-access — accès du membre connecté
// ?student_id= choisit l'enfant affiché quand le parent en suit plusieurs.
router.get('/:tenantCode/my-access', authenticate, verifyMember, async (req, res) => {
  try {
    const code = req.params.tenantCode;
    const member = req.member;
    const tenant = req.tenant;
    let data = {};

    if (member.role === 'apprenant' || member.role === 'parent') {
      const children = await elevesLiesEcole(code, req.userId);
      const demande = req.query.student_id ? parseInt(req.query.student_id, 10) : null;
      if (req.query.student_id && !children.some(c => c.id === demande)) {
        return res.status(403).json({ success: false, message: 'Cet apprenant n\'est pas relié à votre compte.' });
      }
      const studentId = demande || children[0]?.id || null;
      data = { children, student: null, grades: [], attendance: [], fees: [], bulletins: [] };
      if (studentId) {
        const rep = { replacements: { sid: studentId, code }, type: sequelize.QueryTypes.SELECT };
        const [student] = await sequelize.query(
          `SELECT s.*,c.nom as classe FROM school_students s LEFT JOIN school_classrooms c ON s.classroom_id=c.id AND c.tenant_code=s.tenant_code WHERE s.id=:sid AND s.tenant_code=:code LIMIT 1`, rep
        );
        const grades = await sequelize.query(
          `SELECT * FROM school_grades WHERE student_id=:sid AND tenant_code=:code ORDER BY created_at DESC LIMIT 50`, rep
        );
        const attendance = await sequelize.query(
          `SELECT * FROM school_attendance WHERE student_id=:sid AND tenant_code=:code ORDER BY date_presence DESC LIMIT 30`, rep
        );
        const fees = await sequelize.query(
          `SELECT * FROM school_fees WHERE student_id=:sid AND tenant_code=:code ORDER BY created_at DESC`, rep
        );
        // Une ligne par bulletin (le détail des notes est déjà dans « grades »)
        const bulletins = await sequelize.query(
          `SELECT * FROM school_bulletins WHERE student_id=:sid AND tenant_code=:code AND is_published=true ORDER BY created_at DESC`, rep
        );
        data = { children, student: student || null, grades, attendance, fees, bulletins };
      }
    }

    res.json({ success: true, role: member.role, member, tenant: { name: tenant.name, logo_url: tenant.logo_url, address: tenant.address, phone: tenant.phone }, ...data });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── BULLETINS ────────────────────────────────────────────────────────────────

router.get('/:tenantCode/bulletins', authenticate, verifyTenant, async (req, res) => {
  try {
    const { periode, student_id } = req.query;
    let q = `SELECT b.*,s.nom as student_nom,s.prenom as student_prenom,s.numero_matricule,s.niveau,c.nom as classe FROM school_bulletins b LEFT JOIN school_students s ON b.student_id=s.id AND s.tenant_code=b.tenant_code LEFT JOIN school_classrooms c ON s.classroom_id=c.id AND c.tenant_code=s.tenant_code WHERE b.tenant_code=:code`;
    if (periode)    q += ` AND b.periode=:periode`;
    if (anneeValide(req.query.annee)) q += ` AND b.annee_scolaire=:annee`;
    if (student_id) q += ` AND b.student_id=:sid`;
    q += ` ORDER BY b.annee_scolaire DESC, s.nom`;
    const rows = await sequelize.query(q, { replacements: { code: req.params.tenantCode, periode, sid: student_id, annee: anneeValide(req.query.annee) }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, bulletins: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/:tenantCode/bulletins/generate', authenticate, verifyTenant, async (req, res) => {
  try {
    const { periode, annee_scolaire, annee: anneeSaisie, publish = false } = req.body;
    if (!periode) return res.status(400).json({ success: false, message: 'Période obligatoire.' });
    const annee = anneeValide(annee_scolaire || anneeSaisie) || anneeScolaireEnCours();
    const code = req.params.tenantCode;
    const students = await sequelize.query(
      `SELECT * FROM school_students WHERE tenant_code=:code AND statut='actif'`,
      { replacements: { code }, type: sequelize.QueryTypes.SELECT }
    );
    const calcMention = (m) => m == null ? '—' : m >= 18 ? 'Excellent' : m >= 16 ? 'Très bien' : m >= 14 ? 'Bien' : m >= 12 ? 'Assez bien' : m >= 10 ? 'Passable' : 'Insuffisant';
    const generated = [];
    for (const student of students) {
      const grades = await sequelize.query(
        `SELECT note, note_max, coefficient FROM school_grades WHERE tenant_code=:code AND student_id=:sid AND periode=:p AND annee_scolaire=:annee`,
        { replacements: { code, sid: student.id, p: periode, annee }, type: sequelize.QueryTypes.SELECT }
      );
      let pts = 0, coeff = 0;
      for (const g of grades) {
        if (g.note != null && g.note_max) { pts += (g.note / g.note_max) * 20 * (g.coefficient || 1); coeff += (g.coefficient || 1); }
      }
      const moy = coeff > 0 ? Math.round((pts / coeff) * 100) / 100 : null;
      // Aucune note pour cette période : pas de bulletin vide envoyé aux parents
      if (moy === null) continue;
      // Un bulletin déjà publié le reste : le régénérer ne le retire pas aux familles
      const [rows] = await sequelize.query(
        `INSERT INTO school_bulletins (tenant_code,student_id,periode,annee_scolaire,moyenne_generale,mention,is_published,published_at,effectif)
         VALUES(:code,:sid,:p,:annee,:moy,:mention,:pub,CASE WHEN :pub THEN NOW() ELSE NULL END,:eff)
         ON CONFLICT(tenant_code,student_id,periode,annee_scolaire) DO UPDATE SET moyenne_generale=:moy,mention=:mention,effectif=:eff,
           is_published=(school_bulletins.is_published OR :pub),published_at=CASE WHEN :pub THEN NOW() ELSE school_bulletins.published_at END
         RETURNING *`,
        { replacements: { code, sid: student.id, p: periode, annee, moy, mention: calcMention(moy), pub: !!publish, eff: students.length }, type: sequelize.QueryTypes.INSERT }
      );
      generated.push(rows[0]);
      // Sans aucune note sur la période, rien à envoyer aux familles
      if (publish && moy != null) {
        const members = await membresLiesAEleve(code, student.id);
        for (const m of members) {
          await notifierMembreEtablissement(code, m.numero_h, 'bulletin', `📊 Bulletin du ${periode} disponible — ${student.prenom} ${student.nom} : ${moy ? moy + '/20' : '—'} (${calcMention(moy)})`, { url: `/gestion-ecole/${code}` });
        }
      }
    }
    res.json({ success: true, generated: generated.length, bulletins: generated });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/bulletins/:id/publish', authenticate, verifyTenant, async (req, res) => {
  try {
    const [bulletin] = await sequelize.query(
      `UPDATE school_bulletins SET is_published=true,published_at=NOW() WHERE id=:id AND tenant_code=:code RETURNING student_id,periode,moyenne_generale,mention`,
      { replacements: { id: req.params.id, code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    if (bulletin) {
      const members = await membresLiesAEleve(req.params.tenantCode, bulletin.student_id);
      for (const m of members) {
        await notifierMembreEtablissement(req.params.tenantCode, m.numero_h, 'bulletin', `📊 Nouveau bulletin disponible — ${bulletin.periode} : ${bulletin.moyenne_generale ? bulletin.moyenne_generale + '/20' : '—'} (${bulletin.mention})`, { url: `/gestion-ecole/${req.params.tenantCode}` });
      }
    }
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── DEMANDES DE PRÉ-INSCRIPTION (vitrine publique) ────────────────────────

export async function ensureEnrollRequestsTable() {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS school_enroll_requests (
      id SERIAL PRIMARY KEY,
      tenant_code VARCHAR(50) NOT NULL,
      nom_enfant VARCHAR(150) NOT NULL,
      date_naissance DATE,
      niveau_souhaite VARCHAR(50),
      nom_parent VARCHAR(150),
      telephone_parent VARCHAR(50) NOT NULL,
      statut VARCHAR(20) DEFAULT 'nouvelle',
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

router.get('/:tenantCode/enroll-requests', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureEnrollRequestsTable();
    const rows = await sequelize.query(`SELECT * FROM school_enroll_requests WHERE tenant_code=:code ORDER BY created_at DESC`, { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, requests: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/enroll-requests/:id/convert', authenticate, verifyTenant, async (req, res) => {
  try {
    const code = req.params.tenantCode;
    // La demande est « prise » d'un coup (un double appui ne crée pas deux
    // élèves) ; si la fiche élève échoue, la demande reste « nouvelle »
    const student = await sequelize.transaction(async (transaction) => {
      const [reqRow] = await sequelize.query(`UPDATE school_enroll_requests SET statut='converti' WHERE id=:id AND tenant_code=:code AND statut='nouvelle' RETURNING *`, { replacements: { id: req.params.id, code }, type: sequelize.QueryTypes.SELECT, transaction });
      if (!reqRow) return null;
      const mat = await prochainNumero('school_students', code, `ELV-${code.slice(-4)}-${new Date().getFullYear()}-`, 4);
      const nameParts = (reqRow.nom_enfant || '').trim().split(/\s+/);
      const prenom = nameParts.shift() || reqRow.nom_enfant;
      const nom = nameParts.join(' ') || '—';
      const [rows] = await sequelize.query(
        `INSERT INTO school_students (tenant_code,nom,prenom,date_naissance,telephone_parent,nom_parent,numero_matricule,niveau) VALUES(:code,:nom,:prenom,:dob,:tel,:parent,:mat,:niveau) RETURNING *`,
        { replacements: { code, nom, prenom, dob: reqRow.date_naissance || null, tel: reqRow.telephone_parent, parent: reqRow.nom_parent || null, mat, niveau: reqRow.niveau_souhaite || null }, type: sequelize.QueryTypes.INSERT, transaction }
      );
      return rows[0];
    });
    if (!student) return res.status(409).json({ success: false, message: 'Demande introuvable ou déjà traitée.' });
    res.json({ success: true, student });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/enroll-requests/:id/reject', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`UPDATE school_enroll_requests SET statut='rejetee' WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ─── AVIS PARENTS / ÉLÈVES ──────────────────────────────────────────────────

export async function ensureSchoolReviewsTable() {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS school_reviews (
      id SERIAL PRIMARY KEY,
      tenant_code VARCHAR(50) NOT NULL,
      nom_auteur VARCHAR(150),
      numero_h VARCHAR(50),
      note INTEGER NOT NULL,
      commentaire TEXT,
      statut VARCHAR(20) DEFAULT 'en_attente',
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

router.get('/:tenantCode/reviews', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureSchoolReviewsTable();
    const rows = await sequelize.query(`SELECT * FROM school_reviews WHERE tenant_code=:code ORDER BY created_at DESC`, { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT });
    res.json({ success: true, reviews: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:tenantCode/reviews/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await ensureSchoolReviewsTable();
    const { statut } = req.body;
    await sequelize.query(`UPDATE school_reviews SET statut=:statut WHERE id=:id AND tenant_code=:code`, { replacements: { statut, id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:tenantCode/reviews/:id', authenticate, verifyTenant, async (req, res) => {
  try {
    await sequelize.query(`DELETE FROM school_reviews WHERE id=:id AND tenant_code=:code`, { replacements: { id: req.params.id, code: req.params.tenantCode } });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});


// ── Rapport du mois (recettes, dépenses, bénéfice) ──
ajouterRouteRapport(router, [authenticate, verifyTenant], {
  recettes: [{ label: 'Frais encaissés', table: tableEncaissements('school_fees', 'f.date_paiement'), montant: 'montant', date: 'date_encaisse' }],
});

// ── Pointage des cours (enseignants) et bibliothèque de l'école ──
ajouterRouteNotificationsApp(router, authenticate);
ajouterRoutesPhotosSite(router, authenticate, verifyTenant);
ajouterRoutesCoursEtBibliotheque(router, verifyTenant);

// ── Accès des employés (géré par le propriétaire uniquement) ──
ajouterRoutesAccesEmployes(router, [authenticate, verifyTenantProprietaire]);

export default router;
