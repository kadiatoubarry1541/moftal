import express from 'express';
import multer from 'multer';
import { Op } from 'sequelize';
import Formation from '../models/Formation.js';
import FormationRegistration from '../models/FormationRegistration.js';
import Professor from '../models/Professor.js';
import { getPrixPro } from './payment.js';
import { finEssaiGratuit } from '../utils/lancement.js';
import ProfessorRequest from '../models/ProfessorRequest.js';
import Course from '../models/Course.js';
import CoursePermission from '../models/CoursePermission.js';
import User from '../models/User.js';
import ParentChildLink from '../models/ParentChildLink.js';
import School from '../models/School.js';
import { notifier } from '../utils/notifier.js';
import { authenticate, requireAdmin, estAdminUtilisateur, MASTER_ADMIN_NUMEROS } from '../middleware/auth.js';
import { refusContact } from '../utils/filtreContacts.js';

// Liens entre formations / inscriptions et professeurs / demandes (lecture seule :
// aucune contrainte ajoutée en base). Sans eux, « Mes formations », « Mes demandes »
// et les statistiques échouaient.
if (!Formation.associations.registrations) {
  Formation.hasMany(FormationRegistration, { as: 'registrations', foreignKey: 'formationId', constraints: false });
  FormationRegistration.belongsTo(Formation, { as: 'formation', foreignKey: 'formationId', constraints: false });
}
if (!Professor.associations.requests) {
  Professor.hasMany(ProfessorRequest, { as: 'requests', foreignKey: 'professorId', constraints: false });
  ProfessorRequest.belongsTo(Professor, { as: 'professor', foreignKey: 'professorId', constraints: false });
}
import { uploadToImageKit } from '../services/imagekitStorage.js';
import { uploadToR2 } from '../services/r2Storage.js';
import { uploadToIDrive } from '../services/idriveStorage.js';

const router = express.Router();

// Upload en mémoire pour les médias — jamais sur le disque du serveur
// (effacé à chaque redémarrage/redéploiement), envoyé ensuite vers le cloud.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB max
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/') || file.mimetype.startsWith('audio/') || file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Seuls les fichiers image, vidéo, audio et PDF sont autorisés'), false);
    }
  }
});

/** Envoie un fichier reçu (en mémoire) vers le stockage cloud adapté — images
 *  vers ImageKit, tout le reste (vidéo/audio/PDF) vers R2 — avec une copie de
 *  sauvegarde sur IDrive e2 en arrière-plan. */
async function uploadEducationFile(file) {
  const url = file.mimetype.startsWith('image/')
    ? await uploadToImageKit(file.buffer, file.originalname, 'education')
    : await uploadToR2(file.buffer, file.originalname, file.mimetype, 'education');
  uploadToIDrive(file.buffer, file.originalname, file.mimetype, 'education').catch(() => {});
  return url;
}

// Catégorie demandée par la page Zaka : « religieux » couvre aussi « Religion », « Islam »…
const filtreCategorie = (category) => (/^relig/i.test(String(category))
  ? { [Op.or]: ['%relig%', '%islam%', '%coran%', '%arabe%'].map(m => ({ [Op.iLike]: m })) }
  : category);

// Titre de la formation joint à chaque inscription, pour l'afficher au membre
async function inscriptionsAvecTitre(where) {
  const liste = await FormationRegistration.findAll({ where, order: [['created_at', 'DESC']] });
  const ids = [...new Set(liste.map(r => r.formationId).filter(Boolean))];
  const formations = ids.length ? await Formation.findAll({ where: { id: ids }, attributes: ['id', 'title', 'description'] }) : [];
  const parId = new Map(formations.map(f => [String(f.id), f]));
  return liste.map((r) => {
    const f = parId.get(String(r.formationId));
    const j = r.toJSON();
    return { ...j, formationTitle: f?.title || 'Formation', formationDescription: f?.description || '', registeredAt: j.registeredAt || j.created_at };
  });
}

// ── Professeurs indépendants ──
const nomDuMembre = (u, sinon = 'Professeur') => [u?.prenom, u?.nomFamille].map((x) => String(x || '').trim()).filter(Boolean).join(' ') || sinon;
const statutProfesseur = (p) => (p.isActive ? 'approved' : p.decision === 'rejected' ? 'rejected' : 'pending');
// Abonnement non payé (règle 6) : le professeur reste visible et reçoit des demandes,
// mais ne les voit pas et n'y répond pas avant d'avoir payé.
const ABONNEMENT_TERMINE = 'Votre abonnement est terminé : réglez-le pour voir vos demandes et y répondre. Tout est gardé.';
const abonnementDe = (p, pays) => ({
  aJour: p.aJour, finLe: p.finAbonnement,
  prix: Object.fromEntries(['mois', 'troisMois', 'an'].map((k) => [k, getPrixPro('professor', k, pays, 'visibility')])),
});
const contactsMembre = (u) => [u?.tel1, u?.email].map((x) => String(x || '').trim()).filter(Boolean).join(' / ');

/** Fiche remplie par le professeur : vérifiée, sans numéro ni e-mail (règle 5). */
function lireFicheProfesseur(b = {}) {
  const texte = (v, max) => String(v ?? '').trim().slice(0, max);
  const valeurs = {
    specialty: texte(b.specialty, 200),
    city: texte(b.city, 120) || null,
    bio: texte(b.bio, 2000),
    qualifications: texte(b.qualifications, 1000).split(/[,\n]/).map((x) => x.trim()).filter(Boolean),
    experience: Math.trunc(Number(b.experience) || 0),
    hourlyRate: Number(b.hourlyRate) || null
  };
  if (!valeurs.specialty) return { erreur: 'Indiquez la ou les matières que vous enseignez.' };
  if (valeurs.experience < 0 || valeurs.experience > 80) return { erreur: 'Années d\'expérience invalides.' };
  if (valeurs.hourlyRate !== null && (valeurs.hourlyRate < 0 || valeurs.hourlyRate > 99999999)) return { erreur: 'Tarif invalide.' };
  const refus = refusContact(valeurs.specialty, valeurs.city, valeurs.bio, valeurs.qualifications);
  return refus ? { erreur: refus } : { valeurs };
}

async function prevenirAdmins(message, titre) {
  try {
    const admins = await User.findAll({
      where: { [Op.or]: [{ role: { [Op.in]: ['admin', 'super-admin'] } }, { numeroH: MASTER_ADMIN_NUMEROS }], isActive: true },
      attributes: ['numeroH']
    });
    for (const a of admins) await notifier(a.numeroH, 'general', message, titre);
  } catch (e) { console.warn('Notification aux admins non envoyée :', e.message); }
}

// Toutes les routes nécessitent l'authentification
router.use(authenticate);

// ========== FORMATIONS ==========

// @route   GET /api/education/formations
// @desc    Récupérer les formations disponibles
// @access  Authentifié
router.get('/formations', async (req, res) => {
  try {
    const { category, search } = req.query;
    
    const where = { isActive: true };
    if (category) {
      where.category = filtreCategorie(category);
    }
    if (search) {
      where[Op.or] = [
        { title: { [Op.iLike]: `%${search}%` } },
        { description: { [Op.iLike]: `%${search}%` } }
      ];
    }
    
    const formations = await Formation.findAll({
      where,
      order: [['created_at', 'DESC']]
    });
    
    res.json({
      success: true,
      formations
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des formations:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des formations'
    });
  }
});

// @route   POST /api/education/formations
// @desc    Créer une nouvelle formation
// @access  Admin
router.post('/formations', requireAdmin, async (req, res) => {
  try {
    const { title, description, category, duration, level, requirements, curriculum, maxStudents, price } = req.body;
    if (!String(title || '').trim()) return res.status(400).json({ success: false, message: 'Le titre de la formation est obligatoire.' });
    
    const formation = await Formation.create({
      title,
      description,
      category,
      duration: duration ? parseInt(duration) : null,
      level,
      requirements: requirements ? JSON.parse(requirements) : {},
      curriculum: curriculum ? JSON.parse(curriculum) : [],
      maxStudents: maxStudents ? parseInt(maxStudents) : null,
      price: price ? parseFloat(price) : 0,
      createdBy: req.user.numeroH
    });
    
    res.json({
      success: true,
      message: 'Formation créée avec succès',
      formation
    });
  } catch (error) {
    console.error('Erreur lors de la création de la formation:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la création de la formation'
    });
  }
});

// @route   POST /api/education/formations/:id/register
// @desc    S'inscrire à une formation
// @access  Authentifié
router.post('/formations/:id/register', async (req, res) => {
  try {
    const { id } = req.params;
    
    const formation = await Formation.findByPk(id);
    if (!formation) {
      return res.status(404).json({
        success: false,
        message: 'Formation non trouvée'
      });
    }
    
    if (!formation.isActive) {
      return res.status(400).json({
        success: false,
        message: 'Cette formation n\'est plus disponible'
      });
    }
    
    // Vérifier si l'utilisateur est déjà inscrit
    const existingRegistration = await FormationRegistration.findOne({
      where: { formationId: id, numeroH: req.user.numeroH }
    });
    
    if (existingRegistration) {
      return res.status(400).json({
        success: false,
        message: 'Vous êtes déjà inscrit à cette formation'
      });
    }
    
    const registration = await FormationRegistration.create({
      formationId: id,
      numeroH: req.user.numeroH,
      status: 'pending',
      notes: String(req.body.motivation || req.body.message || '').trim().slice(0, 2000) || null
    });
    
    res.json({
      success: true,
      message: 'Demande d\'inscription envoyée avec succès',
      registration
    });
  } catch (error) {
    console.error('Erreur lors de l\'inscription:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de l\'inscription'
    });
  }
});

// @route   GET /api/education/my-formations
// @desc    Récupérer les formations de l'utilisateur
// @access  Authentifié
router.get('/my-formations', async (req, res) => {
  try {
    const registrations = await FormationRegistration.getUserRegistrations(req.user.numeroH);
    
    res.json({
      success: true,
      registrations
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des formations:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des formations'
    });
  }
});

// ========== INSCRIPTION PROF / APPRENANT / SUIVI PARENTS ==========

// @route   POST /api/education/register-professor
// @desc    S'inscrire comme professeur (lien avec le compte utilisateur)
// @access  Authentifié
router.post('/register-professor', async (req, res) => {
  try {
    const user = req.user;
    const { valeurs, erreur } = lireFicheProfesseur(req.body);
    if (erreur) return res.status(400).json({ success: false, message: erreur });
    const existing = await Professor.findOne({ where: { numeroH: user.numeroH } });
    if (existing && existing.decision !== 'rejected') {
      return res.status(400).json({ success: false, message: 'Vous êtes déjà inscrit comme professeur' });
    }
    // Ni visible ni disponible tant que l'admin n'a pas approuvé
    const fiche = { ...valeurs, name: nomDuMembre(user), isActive: false, isAvailable: false, decision: null, decisionReason: null };
    const professor = existing
      ? await existing.update(fiche)
      : await Professor.create({ ...fiche, contactInfo: {}, numeroH: user.numeroH, createdBy: user.numeroH });
    await prevenirAdmins(`${fiche.name} demande à être professeur (${fiche.specialty}). À vérifier dans Admin → Professeurs.`, '🎓 Nouveau professeur à valider');
    res.status(201).json({
      success: true,
      message: 'Demande envoyée. Vous recevrez une notification dès que votre inscription sera validée.',
      professor
    });
  } catch (error) {
    console.error('Erreur inscription professeur:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur lors de l\'inscription' });
  }
});

// @route   PUT /api/education/my-professor-profile
// @desc    Le professeur modifie sa fiche (tarif, ville, présentation, disponibilité)
router.put('/my-professor-profile', async (req, res) => {
  try {
    const professor = await Professor.findOne({ where: { numeroH: req.user.numeroH } });
    if (!professor) return res.status(404).json({ success: false, message: 'Vous n\'êtes pas inscrit comme professeur.' });
    const { valeurs, erreur } = lireFicheProfesseur({ ...professor.toJSON(), qualifications: (professor.qualifications || []).join(', '), ...req.body });
    if (erreur) return res.status(400).json({ success: false, message: erreur });
    if (professor.isActive && typeof req.body.isAvailable === 'boolean') valeurs.isAvailable = req.body.isAvailable;
    await professor.update(valeurs);
    res.json({ success: true, message: 'Fiche enregistrée.', professor });
  } catch (error) {
    console.error('Erreur modification fiche professeur:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur lors de l\'enregistrement' });
  }
});

// @route   GET /api/education/professor-requests
// @desc    Demandes de cours reçues par le professeur connecté
router.get('/professor-requests', async (req, res) => {
  try {
    const professor = await Professor.findOne({ where: { numeroH: req.user.numeroH } });
    if (!professor) return res.json({ success: true, requests: [] });
    if (!professor.aJour) {
      return res.json({ success: true, requests: [], verrouillees: await ProfessorRequest.count({ where: { professorId: professor.id, status: 'pending' } }) });
    }
    const demandes = await ProfessorRequest.getProfessorRequests(professor.id);
    const eleves = await User.findAll({ where: { numeroH: [...new Set(demandes.map((d) => d.numeroH))] }, attributes: ['numeroH', 'prenom', 'nomFamille'] });
    const noms = new Map(eleves.map((e) => [e.numeroH, nomDuMembre(e, 'Un membre')]));
    res.json({
      success: true,
      requests: demandes.map((d) => ({
        id: d.id, studentName: noms.get(d.numeroH) || 'Un membre', message: d.requestMessage, responseMessage: d.responseMessage,
        status: d.status, requestedAt: d.requestedAt || d.created_at
      }))
    });
  } catch (error) {
    console.error('Erreur demandes reçues:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   PUT /api/education/professor-requests/:id
// @desc    Le professeur accepte ou refuse une demande de cours
router.put('/professor-requests/:id', async (req, res) => {
  try {
    const { status, responseMessage } = req.body;
    if (!['approved', 'rejected'].includes(status)) return res.status(400).json({ success: false, message: 'Réponse invalide.' });
    const professor = await Professor.findOne({ where: { numeroH: req.user.numeroH, isActive: true } });
    if (!professor) return res.status(403).json({ success: false, message: 'Votre inscription de professeur n\'est pas encore validée.' });
    if (!professor.aJour) return res.status(402).json({ success: false, message: ABONNEMENT_TERMINE });
    const reponse = String(responseMessage || '').trim().slice(0, 1000) || null;
    // Une seule réponse par demande, même en cas de double appui
    const [n] = await ProfessorRequest.update(
      { status, responseMessage: reponse, respondedAt: new Date() },
      { where: { id: req.params.id, professorId: professor.id, status: 'pending' } });
    if (!n) return res.status(404).json({ success: false, message: 'Demande introuvable ou déjà traitée.' });
    const demande = await ProfessorRequest.findByPk(req.params.id);
    // Demande acceptée → l'élève reçoit les contacts du professeur (règle 5)
    const contacts = status === 'approved' ? contactsMembre(req.user) : '';
    notifier(demande.numeroH, 'demande_professeur',
      status === 'approved'
        ? `${professor.name} a accepté votre demande de cours.${contacts ? ` Contact : ${contacts}.` : ''}${reponse ? ` « ${reponse} »` : ''}`
        : `${professor.name} ne peut pas répondre à votre demande de cours.${reponse ? ` « ${reponse} »` : ''}`,
      status === 'approved' ? 'Cours accepté' : 'Demande de cours refusée');
    res.json({ success: true, message: status === 'approved' ? 'Demande acceptée : l\'élève a reçu vos contacts.' : 'Demande refusée.' });
  } catch (error) {
    console.error('Erreur réponse à une demande de cours:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   GET /api/education/admin/professors
// @desc    Tous les professeurs, avec leur situation (admin)
router.get('/admin/professors', requireAdmin, async (req, res) => {
  try {
    const liste = await Professor.findAll({ order: [['created_at', 'DESC']] });
    const membres = await User.findAll({ where: { numeroH: liste.map((p) => p.numeroH).filter(Boolean) }, attributes: ['numeroH', 'photo', 'tel1', 'email'] });
    const parNumero = new Map(membres.map((m) => [m.numeroH, m]));
    res.json({
      success: true,
      professors: liste.map((p) => {
        const m = parNumero.get(p.numeroH);
        return { ...p.toJSON(), statut: statutProfesseur(p), finLe: p.finAbonnement, aJour: p.aJour, photo: m?.photo || null, phone: m?.tel1 || p.contactInfo?.phone || null, email: m?.email || p.contactInfo?.email || null };
      })
    });
  } catch (error) {
    console.error('Erreur liste admin des professeurs:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   PUT /api/education/admin/professors/:id
// @desc    Approuver ou refuser (ou retirer) un professeur (admin)
router.put('/admin/professors/:id', requireAdmin, async (req, res) => {
  try {
    const { decision } = req.body;
    if (!['approved', 'rejected'].includes(decision)) return res.status(400).json({ success: false, message: 'Décision invalide.' });
    const professor = await Professor.findByPk(req.params.id);
    if (!professor) return res.status(404).json({ success: false, message: 'Professeur non trouvé' });
    const ok = decision === 'approved';
    const motif = ok ? null : String(req.body.reason || '').trim().slice(0, 500) || null;
    await professor.update({
      decision, decisionReason: motif, isActive: ok, isAvailable: ok,
      // 3 mois gratuits à la première validation (jamais relancés ensuite)
      ...(ok && !professor.subscriptionValidUntil ? { subscriptionValidUntil: finEssaiGratuit() } : {}),
    });
    notifier(professor.numeroH, 'demande_professeur',
      ok ? 'Votre inscription est validée : les élèves peuvent maintenant vous trouver dans Éducation → Professeurs disponibles. C\'est gratuit pendant 3 mois.'
        : `Votre inscription comme professeur n'est pas validée.${motif ? ` Motif : ${motif}` : ''} Vous pouvez corriger votre fiche et la renvoyer.`,
      ok ? '🎓 Vous êtes professeur sur Moftal' : 'Inscription professeur');
    res.json({ success: true, message: ok ? 'Professeur approuvé.' : 'Professeur refusé.' });
  } catch (error) {
    console.error('Erreur décision professeur:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   GET /api/education/my-professor-profile
// @desc    Récupérer mon profil professeur (si inscrit)
// @access  Authentifié
router.get('/my-professor-profile', async (req, res) => {
  try {
    const professor = await Professor.findOne({ where: { numeroH: req.user.numeroH } });
    res.json({ success: true, professor: professor ? { ...professor.toJSON(), statut: statutProfesseur(professor), abonnement: abonnementDe(professor, req.user.pays) } : null });
  } catch (error) {
    console.error('Erreur récupération profil professeur:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   POST /api/education/register-school
// @desc    Inscription d'une école pour plus de visibilité (créateur = req.user.numeroH)
// @access  Authentifié
router.post('/register-school', async (req, res) => {
  try {
    const user = req.user;
    const { name, address, contact, description } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Le nom de l\'établissement est obligatoire'
      });
    }
    // Règle des contacts : jamais de numéro ni d'e-mail dans les textes publics
    const refus = refusContact(name, address, description);
    if (refus) return res.status(400).json({ success: false, message: refus });
    const school = await School.create({
      name: String(name).trim(),
      address: address ? String(address).trim() : null,
      contact: contact ? String(contact).trim() : null,
      description: description ? String(description).trim() : null,
      createdByNumeroH: user.numeroH,
      isActive: false
    });
    res.status(201).json({
      success: true,
      message: 'École enregistrée. Elle sera visible après validation par l\'administrateur.',
      school
    });
  } catch (error) {
    console.error('Erreur inscription école:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de l\'inscription de l\'école'
    });
  }
});

// @route   GET /api/education/schools
// @desc    Liste des écoles (visibles = isActive true)
// @access  Public ou authentifié
router.get('/schools', async (req, res) => {
  try {
    const schools = await School.getVisibleSchools();
    // Le contact d'une école n'est donné qu'à l'administrateur et à la personne qui l'a inscrite
    const admin = estAdminUtilisateur(req.user);
    res.json({
      success: true,
      schools: schools.map((ecole) => {
        const e = ecole.get({ plain: true });
        if (!admin && e.createdByNumeroH !== req.user.numeroH) { delete e.contact; delete e.createdByNumeroH; }
        return e;
      })
    });
  } catch (error) {
    console.error('Erreur liste écoles:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur'
    });
  }
});

// @route   GET /api/education/my-children-progress
// @desc    Pour les parents : suivi des enfants (formations, cours, progression)
// @access  Authentifié
router.get('/my-children-progress', async (req, res) => {
  try {
    const links = await ParentChildLink.getMyChildren(req.user.numeroH);
    const children = [];
    for (const link of links) {
      const childUser = await User.findByNumeroH(link.childNumeroH);
      const registrations = await FormationRegistration.findAll({
        where: { numeroH: link.childNumeroH },
        order: [['created_at', 'DESC']]
      });
      const formationIds = [...new Set(registrations.map(r => r.formationId).filter(Boolean))];
      const formations = formationIds.length ? await Formation.findAll({ where: { id: formationIds } }) : [];
      const formationMap = Object.fromEntries(formations.map(f => [f.id, f]));
      children.push({
        childNumeroH: link.childNumeroH,
        childName: childUser ? `${(childUser.prenom || '').trim()} ${(childUser.nomFamille || '').trim()}`.trim() || link.childNumeroH : link.childNumeroH,
        formations: registrations.map(r => {
          const formation = formationMap[r.formationId];
          return {
            id: r.id,
            formationId: r.formationId,
            formationTitle: formation?.title,
            category: formation?.category,
            level: formation?.level,
            status: r.status,
            progress: r.progress ?? 0,
            registeredAt: r.registeredAt
          };
        })
      });
    }
    res.json({
      success: true,
      children
    });
  } catch (error) {
    console.error('Erreur suivi enfants:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors du suivi des enfants'
    });
  }
});

// ========== PROFESSEURS ==========

// @route   GET /api/education/professors
// @desc    Récupérer les professeurs disponibles
// @access  Authentifié
router.get('/professors', async (req, res) => {
  try {
    const { specialty, search } = req.query;
    
    const where = { isActive: true };
    if (specialty) {
      where.specialty = { [Op.iLike]: `%${specialty}%` };
    }
    if (search) {
      where[Op.or] = [
        { name: { [Op.iLike]: `%${search}%` } },
        { specialty: { [Op.iLike]: `%${search}%` } }
      ];
    }
    
    const professors = await Professor.findAll({
      where,
      // Ni téléphone ni e-mail pour le public : on passe par Moftal
      attributes: { exclude: ['contactInfo', 'decision', 'decisionReason', 'subscriptionValidUntil'] },
      order: [['created_at', 'DESC']]
    });
    
    const membres = await User.findAll({ where: { numeroH: professors.map((p) => p.numeroH).filter(Boolean) }, attributes: ['numeroH', 'photo'] });
    const photos = new Map(membres.map((m) => [m.numeroH, m.photo]));
    res.json({
      success: true,
      professors: professors.map((p) => ({ ...p.toJSON(), photo: photos.get(p.numeroH) || null }))
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des professeurs:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des professeurs'
    });
  }
});

// @route   POST /api/education/professors
// @desc    Créer un nouveau professeur
// @access  Admin
router.post('/professors', requireAdmin, async (req, res) => {
  try {
    const { name, specialty, experience, qualifications, bio, contactInfo, hourlyRate, availability } = req.body;
    if (!String(name || '').trim()) return res.status(400).json({ success: false, message: 'Le nom du professeur est obligatoire.' });
    if (!String(specialty || '').trim()) return res.status(400).json({ success: false, message: 'La spécialité est obligatoire.' });
    
    const professor = await Professor.create({
      name,
      specialty,
      experience: experience ? parseInt(experience) : null,
      qualifications: qualifications ? JSON.parse(qualifications) : [],
      bio,
      contactInfo: contactInfo ? JSON.parse(contactInfo) : {},
      hourlyRate: hourlyRate ? parseFloat(hourlyRate) : null,
      availability: availability ? JSON.parse(availability) : {},
      createdBy: req.user.numeroH
    });
    
    res.json({
      success: true,
      message: 'Professeur créé avec succès',
      professor
    });
  } catch (error) {
    console.error('Erreur lors de la création du professeur:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la création du professeur'
    });
  }
});

// @route   POST /api/education/professors/:id/request
// @desc    Demander un cours avec un professeur
// @access  Authentifié
router.post('/professors/:id/request', async (req, res) => {
  try {
    const { id } = req.params;
    const { requestMessage, scheduledDate, duration } = req.body;
    if (!String(requestMessage || '').trim()) return res.status(400).json({ success: false, message: 'Écrivez votre message au professeur.' });
    
    const professor = await Professor.findByPk(id);
    if (!professor) {
      return res.status(404).json({
        success: false,
        message: 'Professeur non trouvé'
      });
    }
    
    if (professor.numeroH === req.user.numeroH) return res.status(400).json({ success: false, message: 'Vous ne pouvez pas vous demander un cours à vous-même.' });
    if (!professor.isActive || !professor.isAvailable) {
      return res.status(400).json({
        success: false,
        message: 'Ce professeur n\'est pas disponible'
      });
    }
    
    const request = await ProfessorRequest.create({
      professorId: id,
      numeroH: req.user.numeroH,
      requestMessage,
      scheduledDate: scheduledDate ? new Date(scheduledDate) : null,
      duration: duration ? parseInt(duration) : null,
      status: 'pending'
    });
    // Sans avertir personne, la demande restait dans la base sans être vue
    const eleve = [req.user.prenom, req.user.nomFamille].filter(Boolean).join(' ') || 'Un membre';
    notifier(professor.numeroH || professor.createdBy, 'demande_professeur',
      professor.aJour || !professor.numeroH
        ? `${eleve} souhaite un cours avec ${professor.name} : ${String(requestMessage).trim().slice(0, 300)}`
        : `Un élève vous attend. ${ABONNEMENT_TERMINE}`, 'Demande de cours');
    
    res.json({
      success: true,
      message: 'Demande envoyée avec succès',
      request
    });
  } catch (error) {
    console.error('Erreur lors de l\'envoi de la demande:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de l\'envoi de la demande'
    });
  }
});

// @route   GET /api/education/my-requests
// @desc    Récupérer les demandes de cours de l'utilisateur
// @access  Authentifié
router.get('/my-requests', async (req, res) => {
  try {
    const demandes = await ProfessorRequest.getUserRequests(req.user.numeroH);
    // Ni téléphone ni e-mail du professeur : on passe par Moftal
    // … sauf quand il a accepté la demande : l'élève reçoit alors ses contacts
    const acceptes = demandes.filter((d) => d.status === 'approved' && d.professor?.numeroH).map((d) => d.professor.numeroH);
    const profs = acceptes.length ? await User.findAll({ where: { numeroH: acceptes }, attributes: ['numeroH', 'tel1', 'email'] }) : [];
    const contacts = new Map(profs.map((p) => [p.numeroH, contactsMembre(p)]));
    const requests = demandes.map((d) => {
      const { professor, ...r } = d.toJSON();
      return { ...r, contact: d.status === 'approved' ? contacts.get(professor?.numeroH) || null : null, professorName: professor?.name || 'Professeur', professorSpecialty: professor?.specialty || '', message: r.requestMessage, requestedAt: r.requestedAt || r.created_at };
    });
    
    res.json({
      success: true,
      requests
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des demandes:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des demandes'
    });
  }
});

// ========== COURS ==========

// @route   GET /api/education/courses
// @desc    Récupérer les cours disponibles
// @access  Authentifié
router.get('/courses', async (req, res) => {
  try {
    const { type, category, search } = req.query;
    
    const where = { isActive: true };
    if (type) {
      where.type = type;
    }
    if (category) {
      where.category = filtreCategorie(category);
    }
    if (search) {
      where[Op.or] = [
        { title: { [Op.iLike]: `%${search}%` } },
        { description: { [Op.iLike]: `%${search}%` } },
        { category: { [Op.iLike]: `%${search}%` } }
      ];
    }
    
    const courses = await Course.findAll({
      where,
      order: [['created_at', 'DESC']]
    });
    
    res.json({
      success: true,
      courses
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des cours:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des cours'
    });
  }
});

// Middleware pour vérifier les permissions de création de cours
const canCreateCourse = async (req, res, next) => {
  try {
    const user = req.user;
    
    // L'admin peut toujours créer des cours
    if (
      user.role === 'admin' ||
      user.role === 'super-admin' ||
      user.numeroH === 'G7C7P7R7E7F7 7'
    ) {
      return next();
    }
    
    // Vérifier si l'utilisateur a la permission pour ce type de cours
    const { type } = req.body;
    if (!type) {
      return res.status(400).json({
        success: false,
        message: 'Type de cours requis'
      });
    }
    
    // « Exercice » s'enregistre avec le type « test » : c'est la même permission
    const types = ['test', 'exercise'].includes(type) ? ['exercise', 'test'] : [type];
    let hasPermission = false;
    for (const t of types) hasPermission = hasPermission || await CoursePermission.checkPermission(user.numeroH, t);
    // Une école approuvée publie ses cours depuis son espace, sans autre permission
    if (!hasPermission) {
      const [ecoles] = await Course.sequelize.query(
        "SELECT 1 FROM professional_accounts WHERE owner_numero_h = :nh AND type IN ('school', 'madrasa') AND status = 'approved' LIMIT 1",
        { replacements: { nh: user.numeroH } });
      hasPermission = ecoles.length > 0;
    }
    // Un professeur validé par l'admin publie aussi ses cours
    if (!hasPermission) hasPermission = !!(await Professor.findOne({ where: { numeroH: user.numeroH, isActive: true } }))?.aJour;
    if (!hasPermission) {
      return res.status(403).json({
        success: false,
        message: 'Vous n\'avez pas la permission de créer ce type de cours. Contactez un administrateur.'
      });
    }
    
    next();
  } catch (error) {
    console.error('Erreur lors de la vérification des permissions:', error);
    return res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la vérification des permissions'
    });
  }
};

// @route   POST /api/education/courses
// @desc    Créer un nouveau cours (admin ou professeur autorisé)
// @access  Admin ou Professeur autorisé
router.post('/courses', upload.single('media'), canCreateCourse, async (req, res) => {
  try {
    const { title, description, type, duration, level, category, prerequisites } = req.body;
    if (!String(title || '').trim()) return res.status(400).json({ success: false, message: 'Le titre du cours est obligatoire.' });
    
    const courseData = {
      title,
      description,
      type,
      duration: duration ? parseInt(duration) : null,
      level,
      category,
      prerequisites: (prerequisites !== undefined && prerequisites !== '') ? (typeof prerequisites === 'string' ? JSON.parse(prerequisites) : prerequisites) : [],
      createdBy: req.user.numeroH
    };
    
    if (courseData.type === 'exercise') courseData.type = 'test';
    const texte = String(req.body.content || '').trim();
    if (req.file || texte) {
      courseData.content = {
        ...(req.file ? { mediaUrl: await uploadEducationFile(req.file), mediaType: req.file.mimetype } : {}),
        ...(texte ? { text: texte } : {})
      };
    }

    const course = await Course.create(courseData);

    res.json({
      success: true,
      message: 'Cours créé avec succès',
      course
    });
  } catch (error) {
    console.error('Erreur lors de la création du cours:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la création du cours'
    });
  }
});

// @route   POST /api/education/courses/publish
// @desc    Publier un cours (vidéo, audio, écrit ou test) — professeurs et admin uniquement
// @access  Admin ou Professeur autorisé
router.post('/courses/publish', upload.single('media'), canCreateCourse, async (req, res) => {
  try {
    const { title, description, type, duration, level, category } = req.body;
    
    if (!title || !type) {
      return res.status(400).json({
        success: false,
        message: 'Titre et type de contenu sont requis'
      });
    }
    
    const allowedTypes = ['audio', 'video', 'written', 'library', 'test'];
    if (!allowedTypes.includes(type)) {
      return res.status(400).json({
        success: false,
        message: 'Type invalide. Utilisez: audio, video, written, library ou test'
      });
    }
    
    // Si le professeur assigne le cours à des apprenants spécifiques
    const assignedStudents = req.body.assignedStudents
      ? (typeof req.body.assignedStudents === 'string'
          ? req.body.assignedStudents.split(',').map(s => s.trim()).filter(Boolean)
          : req.body.assignedStudents)
      : [];

    const courseData = {
      title,
      description: description || '',
      type,
      duration: duration ? parseInt(duration) : null,
      level: level || 'débutant',
      category: category || 'Général',
      prerequisites: [],
      createdBy: req.user.numeroH,
      students: assignedStudents
    };
    
    if (req.file) {
      courseData.content = {
        mediaUrl: await uploadEducationFile(req.file),
        mediaType: req.file.mimetype
      };
    }
    const textContent = String(req.body.content || req.body.text || '').trim();
    if (textContent) courseData.content = { ...(courseData.content || {}), text: textContent };
    
    const course = await Course.create(courseData);
    
    res.status(201).json({
      success: true,
      message: 'Contenu publié avec succès',
      course
    });
  } catch (error) {
    console.error('Erreur lors de la publication du cours:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la publication'
    });
  }
});

// @route   GET /api/education/my-courses
// @desc    Récupérer les cours de l'utilisateur
// @access  Authentifié
router.get('/my-courses', async (req, res) => {
  try {
    const courses = await Course.getUserCourses(req.user.numeroH);

    res.json({
      success: true,
      courses
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des cours:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des cours'
    });
  }
});

// @route   GET /api/education/my-linked-courses
// @desc    Cours publiés par le(s) professeur(s) lié(s) à cet apprenant
// @access  Authentifié
router.get('/my-linked-courses', async (req, res) => {
  try {
    const studentNumeroH = req.user.numeroH;

    // 1. Trouver les demandes approuvées de professeurs liés à cet apprenant
    const approvedRequests = await ProfessorRequest.findAll({
      where: { numeroH: studentNumeroH, status: 'approved' }
    });

    // 2. Récupérer les NumeroH des professeurs liés
    const professorIds = approvedRequests.map(r => r.professorId);
    if (professorIds.length === 0) {
      return res.json({ success: true, courses: [] });
    }

    const professors = await Professor.findAll({ where: { id: professorIds } });
    const professorNumeroHs = professors.map(p => p.numeroH).filter(Boolean);

    // 3. Récupérer les cours créés par ces professeurs qui incluent cet apprenant
    //    OU tous les cours du professeur (s'il n'y a pas de filtre par étudiant)
    const allProfCourses = await Course.findAll({
      where: {
        createdBy: { [Op.in]: professorNumeroHs },
        isActive: true
      },
      order: [['created_at', 'DESC']]
    });

    // Filtrer : cours assignés à cet étudiant, ou cours sans restriction d'étudiants (students=[])
    const courses = allProfCourses.filter(c => {
      const students = Array.isArray(c.students) ? c.students : [];
      return students.length === 0 || students.includes(studentNumeroH);
    });

    res.json({ success: true, courses });
  } catch (error) {
    console.error('Erreur my-linked-courses:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   GET /api/education/my-linked-students
// @desc    Liste des apprenants liés à ce professeur (demandes approuvées)
// @access  Authentifié (professeur)
router.get('/my-linked-students', async (req, res) => {
  try {
    const professor = await Professor.findOne({ where: { numeroH: req.user.numeroH } });
    if (!professor?.aJour) {
      return res.json({ success: true, students: [] });
    }

    const approvedRequests = await ProfessorRequest.findAll({
      where: { professorId: professor.id, status: 'approved' }
    });

    const students = [];
    for (const req2 of approvedRequests) {
      const u = await User.findByNumeroH(req2.numeroH);
      students.push({
        numeroH: req2.numeroH,
        name: u ? `${u.prenom} ${u.nomFamille}` : req2.numeroH
      });
    }

    res.json({ success: true, students });
  } catch (error) {
    console.error('Erreur my-linked-students:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   POST /api/education/course-permissions
// @desc    Accorder une permission de création de cours à un professeur
// @access  Admin uniquement
router.post('/course-permissions', requireAdmin, async (req, res) => {
  try {
    const { numeroH, courseType, expiresAt, notes } = req.body;
    const user = req.user;

    if (!numeroH || !courseType) {
      return res.status(400).json({
        success: false,
        message: 'NumeroH et courseType sont requis'
      });
    }

    // Vérifier que l'utilisateur existe
    const targetUser = await User.findByNumeroH(numeroH);
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: 'Utilisateur non trouvé'
      });
    }

    // Vérifier si la permission existe déjà
    const existingPermission = await CoursePermission.findOne({
      where: { numeroH, courseType, isActive: true }
    });

    if (existingPermission) {
      return res.status(400).json({
        success: false,
        message: 'Cette permission existe déjà'
      });
    }

    const permission = await CoursePermission.create({
      numeroH,
      courseType,
      isActive: true,
      grantedBy: user.numeroH,
      expiresAt: expiresAt ? new Date(expiresAt) : null,
      notes
    });

    res.status(201).json({
      success: true,
      message: 'Permission accordée avec succès',
      permission
    });
  } catch (error) {
    console.error('Erreur lors de l\'octroi de permission:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de l\'octroi de permission'
    });
  }
});

// @route   GET /api/education/course-permissions
// @desc    Récupérer les permissions de cours
// @access  Admin uniquement
router.get('/course-permissions', requireAdmin, async (req, res) => {
  try {
    const { numeroH, courseType } = req.query;
    
    let where = {};
    if (numeroH) {
      where.numeroH = numeroH;
    }
    if (courseType) {
      where.courseType = courseType;
    }
    
    const permissions = await CoursePermission.findAll({
      where,
      order: [['created_at', 'DESC']]
    });
    
    res.json({
      success: true,
      permissions
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des permissions:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des permissions'
    });
  }
});

// @route   GET /api/education/my-course-permissions
// @desc    Récupérer les permissions de cours de l'utilisateur
// @access  Authentifié
router.get('/my-course-permissions', async (req, res) => {
  try {
    const permissions = await CoursePermission.getUserPermissions(req.user.numeroH);
    
    res.json({
      success: true,
      permissions
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des permissions:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des permissions'
    });
  }
});

// @route   GET /api/education/stats
// @desc    Récupérer les statistiques de l'éducation
// @access  Admin
router.get('/stats', requireAdmin, async (req, res) => {
  try {
    const [formationStats, professorStats] = await Promise.all([
      Formation.getFormationStats(),
      Professor.getProfessorStats()
    ]);
    
    res.json({
      success: true,
      stats: {
        formations: formationStats,
        professors: professorStats
      }
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des statistiques:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des statistiques'
    });
  }
});

// ========== STAGES ==========

// @route   GET /api/education/my-registrations
// @desc    Récupérer les inscriptions de l'utilisateur aux formations
// @access  Authentifié
router.get('/my-registrations', async (req, res) => {
  try {
    const registrations = await inscriptionsAvecTitre({ numeroH: req.user.numeroH });
    res.json({ success: true, registrations });
  } catch (error) {
    console.error('Erreur /education/my-registrations:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   GET /api/education/my-progress
// @desc    Récupérer la progression de l'utilisateur dans les cours
// @access  Authentifié
router.get('/my-progress', async (req, res) => {
  try {
    const registrations = await inscriptionsAvecTitre({ numeroH: req.user.numeroH, status: ['approved', 'completed'] });

    const progress = registrations.map(r => ({
      id: r.id,
      formationId: r.formationId,
      courseTitle: r.formationTitle,
      status: r.status,
      progress: Math.min(100, Math.max(0, Number(r.progress) || 0)),
      registeredAt: r.registeredAt,
      lastAccessed: r.updated_at || r.updatedAt || r.registeredAt
    }));

    res.json({ success: true, progress });
  } catch (error) {
    console.error('Erreur /education/my-progress:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   GET /api/education/my-certificates
// @desc    Récupérer les certificats obtenus par l'utilisateur
// @access  Authentifié
router.get('/my-certificates', async (req, res) => {
  try {
    const inscriptions = await inscriptionsAvecTitre({ numeroH: req.user.numeroH, status: ['approved', 'completed'] });

    const certificates = inscriptions.filter(r => r.status === 'completed' || (r.progress ?? 0) >= 100).map(r => ({
      id: r.id,
      formationId: r.formationId,
      title: r.formationTitle,
      description: r.formationDescription,
      completedAt: r.completedAt || r.approvedAt || r.updated_at || r.updatedAt,
      receivedDate: r.completedAt || r.approvedAt || r.updated_at || r.updatedAt,
      progress: r.progress,
      issuedBy: 'Moftal'
    }));

    res.json({ success: true, certificates });
  } catch (error) {
    console.error('Erreur /education/my-certificates:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

export default router;

