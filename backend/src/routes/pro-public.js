import express from 'express';
import { sansContacts } from '../utils/contactsPro.js';
import { publicationsEchangeDuSite } from '../services/syncEchange.js';
import { notifierMembreEtablissement } from '../utils/notificationsEtablissement.js';
import { ajouterRoutesPhotosPubliques } from './photosSiteEtablissement.js';
import { fillTenantsFromAccounts } from '../utils/tenantSync.js';
import { sequelize } from '../config/database.js';
import { texteCourt, telephoneValide, dateValide } from '../utils/champsFormulaire.js';
import { authenticate } from '../middleware/auth.js';
import { ensureTenantExtraColumns } from './clinic-management.js';
import { ensureEnrollRequestsTable, ensureSchoolReviewsTable } from './school-management.js';
import { preparerDemandesImmo, preparerMediaBien } from './immo-management.js';
import { empreinteSql, adresseSql } from '../utils/logoPublic.js';
import { masquerContacts } from '../utils/filtreContacts.js';
import { estUrgence } from '../utils/contactsPro.js';

const router = express.Router();

// Un numéro ou un e-mail glissé dans une annonce ou un article n'est jamais montré au public (règle 5)
router.use((req, res, next) => {
  const envoyer = res.json.bind(res);
  res.json = (corps) => envoyer(typesEnBase(req.path.split('/').filter((x) => x && x !== 'list')[0]).some(estUrgence) ? corps : masquerContacts(corps));
  next();
});

// Type dans l'URL du site client → type(s) réellement enregistrés dans
// management_tenants.type (= professional_accounts.type). Ex. : l'immobilier est
// inscrit en 'broker', le vendeur en 'vendor' (référence admin : 'retailer').
const TYPES_PAR_URL = {
  immobilier: ['immobilier', 'broker', 'immo'],
  immo:       ['immobilier', 'broker', 'immo'],
  broker:     ['immobilier', 'broker', 'immo'],
  vendor:     ['vendor', 'retailer'],
  retailer:   ['vendor', 'retailer'],
  imam:       ['imam', 'mosque'],
  // Juridique : avocats et cabinets de conseil juridique partagent le même site
  // (/juridique-vitrine) ; chaque liste de la rubrique reste filtrée par son type.
  juridique:     ['lawyer', 'legal_advisor'],
};
const typesEnBase = (type) => TYPES_PAR_URL[type] || [type];

// Une table ou colonne pas encore créée (gestion jamais ouverte) = aucune donnée.
// Toute autre erreur SQL remonte : la vitrine affiche une erreur au lieu de
// montrer à tort un établissement vide.
// 42P01 : table absente ; 42703 : colonne pas encore ajoutée (les colonnes
// optionnelles sont créées à la première ouverture de la gestion).
const tableAbsente = (e) => ['42P01', '42703'].includes(e?.original?.code || e?.parent?.code);

const q = (sql, rep) =>
  sequelize.query(sql, { replacements: rep, type: sequelize.QueryTypes.SELECT })
    .catch((e) => { if (tableAbsente(e)) return []; throw e; });

// Formule « Visibilité + Rendez-vous » : pas de site client. On exclut les
// établissements dont le compte pro lié est en 'visibility' sans Gestion Interne
// payée en cours ; un établissement sans compte lié (ex. créé par l'admin) reste visible.
export const FILTRE_GESTION_INTERNE = `NOT EXISTS (
  SELECT 1 FROM professional_accounts pa
   WHERE pa.tenant_code = mt.tenant_code
     AND pa.plan_type = 'visibility'
     AND (pa.gestion_interne_valid_until IS NULL OR pa.gestion_interne_valid_until <= NOW())
     AND NOT EXISTS (
       SELECT 1 FROM payments p
        WHERE p.payer_numero_h = pa.owner_numero_h AND p.purpose = 'gestion_interne_vie'
          AND p.status = 'completed' AND p.related_id = pa.id::text
     )
)`;

const q1 = (sql, rep) =>
  sequelize.query(sql, { replacements: rep, type: sequelize.QueryTypes.SELECT })
    .then(r => r[0] || { c: 0, t: 0 })
    .catch((e) => { if (tableAbsente(e)) return { c: 0, t: 0 }; throw e; });

// ─── GET /api/pro-public/list/:type ────────────────────────────────────────
// Liste publique des espaces Gestion Interne actifs d'un type donné — pour
// les afficher aux côtés des professionnels simples sur les pages Services.
// Déclarée avant "/:type/:tenantCode" ci-dessous, sinon cette route générique
// capterait "/list/<type>" (type="list", tenantCode="<type>").
router.get('/list/:type', async (req, res) => {
  try {
    const { type } = req.params;
    const tenants = await sequelize.query(
      `SELECT mt.tenant_code, mt.type, mt.name, ${empreinteSql('mt.logo_url')} AS logo_empreinte, ${adresseSql('mt.logo_url')} AS logo_adresse,
              mt.address, mt.phone, mt.email, mt.description, mt.city
       FROM management_tenants mt
       WHERE mt.type IN (:types) AND mt.is_active = true AND mt.tenant_code NOT LIKE 'DEMO-REF-%'
         AND ${FILTRE_GESTION_INTERNE}
       ORDER BY mt.name ASC`,
      { replacements: { types: typesEnBase(type) }, type: sequelize.QueryTypes.SELECT }
    );
    // Ni téléphone ni e-mail pour le public (sauf urgences) : on prend rendez-vous dans Moftal
    res.json({ success: true, tenants: tenants.map(({ logo_empreinte, logo_adresse, ...t }) => sansContacts({
      ...t,
      // Le logo est une adresse, pas l'image entière : la liste reste légère
      logo_url: logo_empreinte ? `/api/professionals/logo-gestion/${encodeURIComponent(t.tenant_code)}?v=${logo_empreinte}` : logo_adresse,
    })) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// ─── GET /api/pro-public/:type/:tenantCode ─────────────────────────────────
// Infos publiques du tenant (nom, logo, contact, description)
router.get('/:type/:tenantCode', async (req, res) => {
  try {
    const { type, tenantCode } = req.params;
    // Le site client s'alimente de la gestion interne (et du compte pro si vide)
    await fillTenantsFromAccounts(tenantCode).catch(() => {});
    await ensureTenantExtraColumns();
    const [tenant] = await sequelize.query(
      `SELECT mt.tenant_code, mt.type, mt.name, mt.logo_url, mt.address, mt.phone, mt.email, mt.description, mt.horaires, mt.phone_urgence, mt.valeurs,
              (SELECT pa.services FROM professional_accounts pa WHERE pa.tenant_code = mt.tenant_code LIMIT 1) AS services
       FROM management_tenants mt
       WHERE mt.tenant_code = :code AND mt.type IN (:types) AND mt.is_active = true
         AND ${FILTRE_GESTION_INTERNE}
       LIMIT 1`,
      { replacements: { code: tenantCode, types: typesEnBase(type) }, type: sequelize.QueryTypes.SELECT }
    );
    if (!tenant) return res.status(404).json({ success: false, message: 'Espace introuvable ou inactif.' });
    res.json({ success: true, tenant: sansContacts(tenant) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// Matières distinctes d'après les fiches du personnel (matiere, specialite, matieres[])
function matieresDe(rows) {
  const vues = new Map();
  for (const r of rows) {
    const liste = [r.matiere, r.specialite, ...(Array.isArray(r.matieres) ? r.matieres : [])];
    for (const m of liste) {
      const t = String(m || '').trim();
      if (t && !vues.has(t.toLowerCase())) vues.set(t.toLowerCase(), t);
    }
  }
  return [...vues.values()].sort((a, b) => a.localeCompare(b, 'fr'));
}

// ─── GET /api/pro-public/:type/:tenantCode/data ────────────────────────────
// Données publiques spécifiques au type (staff, projets, articles, biens…)
router.get('/:type/:tenantCode/data', async (req, res) => {
  const { type, tenantCode: code } = req.params;
  try {
    // Même contrôle que la fiche publique : établissement actif, du bon secteur,
    // et dont la formule inclut le site (jamais les données d'un compte désactivé)
    const [actif] = await q(
      `SELECT mt.tenant_code FROM management_tenants mt
        WHERE mt.tenant_code = :code AND mt.type IN (:types) AND mt.is_active = true AND ${FILTRE_GESTION_INTERNE} LIMIT 1`,
      { code, types: typesEnBase(type) }
    );
    if (!actif) return res.status(404).json({ success: false, message: 'Espace introuvable ou inactif.' });
    switch (type) {

      case 'school': {
        const [staffCnt, stuCnt, clsCnt, niveauxCnt, staff, classrooms, feeTypes] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM school_staff WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM school_students WHERE tenant_code=:code AND statut='actif'`, { code }),
          q1(`SELECT COUNT(*) as c FROM school_classrooms WHERE tenant_code=:code`, { code }),
          q1(`SELECT COUNT(DISTINCT niveau) as c FROM school_classrooms WHERE tenant_code=:code`, { code }),
          // Enseignants montrés sur le site (photo, nom, rôle, matières, profil)
          q(`SELECT s.nom, s.prenom, s.role, to_jsonb(s)->>'matiere' AS matiere, to_jsonb(s)->>'specialite' AS specialite, to_jsonb(s)->'matieres' AS matieres,
                    to_jsonb(s)->>'photo_url' AS photo_url, to_jsonb(s)->>'profil' AS profil
               FROM school_staff s WHERE s.tenant_code=:code AND s.is_active=true AND COALESCE((to_jsonb(s)->>'sur_site')::boolean, true)
              ORDER BY s.role, s.nom LIMIT 60`, { code }),
          q(`SELECT c.nom, c.niveau, c.capacite, to_jsonb(c)->>'photo_url' AS photo_url FROM school_classrooms c WHERE c.tenant_code=:code ORDER BY c.niveau, c.nom`, { code }),
          q(`SELECT type_frais, MIN(montant) as min_montant, MAX(montant) as max_montant FROM school_fees WHERE tenant_code=:code GROUP BY type_frais`, { code }),
        ]);
        // Matières réellement enseignées : celles des fiches du personnel
        const matieresEcole = await q(`SELECT to_jsonb(s)->>'matiere' AS matiere, to_jsonb(s)->>'specialite' AS specialite, to_jsonb(s)->'matieres' AS matieres FROM school_staff s WHERE s.tenant_code=:code AND s.is_active=true`, { code });
        return res.json({ success: true, stats: { staff: +(staffCnt.c||0), students: +(stuCnt.c||0), classes: +(clsCnt.c||0), niveaux: +(niveauxCnt.c||0) }, staff, classrooms, feeTypes, matieres: matieresDe(matieresEcole) });
      }

      case 'madrasa': {
        const [staffCnt, stuCnt, halCnt, staff] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM madrasa_staff WHERE tenant_code=:code`, { code }),
          q1(`SELECT COUNT(*) as c FROM madrasa_students WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM madrasa_halaqas WHERE tenant_code=:code`, { code }),
          q(`SELECT s.nom, s.prenom, s.role, s.specialite, to_jsonb(s)->>'photo_url' AS photo_url, to_jsonb(s)->>'profil' AS profil
               FROM madrasa_staff s WHERE s.tenant_code=:code AND COALESCE((to_jsonb(s)->>'sur_site')::boolean, true) ORDER BY s.nom LIMIT 60`, { code }),
        ]);
        const [halaqas, specialites] = await Promise.all([
          q(`SELECT h.nom, h.niveau, h.capacite, to_jsonb(h)->>'photo_url' AS photo_url FROM madrasa_halaqas h WHERE h.tenant_code=:code ORDER BY h.nom`, { code }),
          q(`SELECT to_jsonb(s)->>'specialite' AS specialite FROM madrasa_staff s WHERE s.tenant_code=:code`, { code }),
        ]);
        return res.json({ success: true, stats: { staff: +(staffCnt.c||0), students: +(stuCnt.c||0), halaqas: +(halCnt.c||0) }, staff, halaqas, matieres: matieresDe(specialites) });
      }

      case 'mosque': {
        const [memCnt, annCnt, imams, announcements] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM mosque_members WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM mosque_announcements WHERE tenant_code=:code AND is_active=true`, { code }),
          q(`SELECT nom,prenom,rang,NULL::text AS specialite FROM mosque_imams WHERE tenant_code=:code AND is_active=true ORDER BY rang LIMIT 6`, { code }),
          q(`SELECT titre,contenu,created_at FROM mosque_announcements WHERE tenant_code=:code AND is_active=true ORDER BY created_at DESC LIMIT 5`, { code }),
        ]);
        return res.json({ success: true, stats: { members: +(memCnt.c||0), announcements: +(annCnt.c||0) }, imams, announcements });
      }

      case 'imam': {
        const [imamsCnt, predCnt, imams, predications, announcements] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM imam_network_imams WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM imam_network_predications WHERE tenant_code=:code`, { code }),
          q(`SELECT nom,prenom,specialite FROM imam_network_imams WHERE tenant_code=:code AND is_active=true ORDER BY nom LIMIT 6`, { code }),
          q(`SELECT titre,type_pred AS theme,date_pred,imam_nom,mosquee FROM imam_network_predications WHERE tenant_code=:code ORDER BY date_pred DESC LIMIT 5`, { code }),
          q(`SELECT titre,contenu,created_at FROM imam_network_announcements WHERE tenant_code=:code AND is_active=true ORDER BY created_at DESC LIMIT 5`, { code }),
        ]);
        return res.json({ success: true, stats: { imams: +(imamsCnt.c||0), predications: +(predCnt.c||0) }, imams, predications, announcements });
      }

      case 'ngo': {
        const [memCnt, projCnt, annCnt, projects, announcements] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM ngo_members WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM ngo_projects WHERE tenant_code=:code AND statut='en_cours'`, { code }),
          q1(`SELECT COUNT(*) as c FROM ngo_announcements WHERE tenant_code=:code AND is_active=true`, { code }),
          q(`SELECT titre AS nom,description,statut,budget,NULL::int AS beneficiaires FROM ngo_projects WHERE tenant_code=:code ORDER BY created_at DESC LIMIT 6`, { code }),
          q(`SELECT titre,contenu,created_at FROM ngo_announcements WHERE tenant_code=:code AND is_active=true ORDER BY created_at DESC LIMIT 3`, { code }),
        ]);
        return res.json({ success: true, stats: { members: +(memCnt.c||0), projects: +(projCnt.c||0), announcements: +(annCnt.c||0) }, projects, announcements });
      }

      case 'enterprise': {
        const [empCnt, clientCnt, contractCnt, employees, announcements] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM enterprise_employees WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM enterprise_clients WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM enterprise_contracts WHERE tenant_code=:code AND statut='en_cours'`, { code }),
          q(`SELECT nom,prenom,poste,departement FROM enterprise_employees WHERE tenant_code=:code AND is_active=true ORDER BY nom LIMIT 8`, { code }),
          q(`SELECT titre,contenu,created_at FROM enterprise_announcements WHERE tenant_code=:code AND is_active=true ORDER BY created_at DESC LIMIT 3`, { code }),
        ]);
        return res.json({ success: true, stats: { employees: +(empCnt.c||0), clients: +(clientCnt.c||0), contracts: +(contractCnt.c||0) }, employees, announcements });
      }

      case 'journalist': {
        const [repCnt, artCnt, subCnt, articles, reporters] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM journalist_reporters WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM journalist_articles WHERE tenant_code=:code AND statut='publie'`, { code }),
          q1(`SELECT COUNT(*) as c FROM journalist_subscribers WHERE tenant_code=:code AND is_active=true`, { code }),
          q(`SELECT titre,categorie,reporter_nom AS auteur_nom,date_pub,LEFT(contenu,240) AS resume FROM journalist_articles WHERE tenant_code=:code AND statut='publie' ORDER BY date_pub DESC LIMIT 6`, { code }),
          q(`SELECT nom,prenom,role,specialite FROM journalist_reporters WHERE tenant_code=:code AND is_active=true ORDER BY nom LIMIT 8`, { code }),
        ]);
        return res.json({ success: true, stats: { reporters: +(repCnt.c||0), articles: +(artCnt.c||0), subscribers: +(subCnt.c||0) }, articles, reporters });
      }

      case 'scientist': {
        const [memCnt, pubCnt, projCnt, publications, members] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM scientist_members WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM scientist_publications WHERE tenant_code=:code AND statut='publie'`, { code }),
          q1(`SELECT COUNT(*) as c FROM scientist_projects WHERE tenant_code=:code AND statut='en_cours'`, { code }),
          q(`SELECT titre,type_pub,domaine,auteur_nom,date_pub,resume FROM scientist_publications WHERE tenant_code=:code AND statut='publie' ORDER BY date_pub DESC LIMIT 6`, { code }),
          q(`SELECT nom,prenom,titre AS role,domaine AS specialite FROM scientist_members WHERE tenant_code=:code AND is_active=true ORDER BY nom LIMIT 8`, { code }),
        ]);
        return res.json({ success: true, stats: { members: +(memCnt.c||0), publications: +(pubCnt.c||0), projects: +(projCnt.c||0) }, publications, members });
      }

      case 'security_agency': {
        const [agentCnt, missCnt, agents] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM security_mgmt_agents WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM security_missions WHERE tenant_code=:code AND statut='en_cours'`, { code }),
          q(`SELECT nom,prenom,grade,specialite FROM security_mgmt_agents WHERE tenant_code=:code AND is_active=true ORDER BY grade,nom LIMIT 8`, { code }),
        ]);
        return res.json({ success: true, stats: { agents: +(agentCnt.c||0), missions: +(missCnt.c||0) }, agents });
      }

      case 'immo':
      case 'broker':
      case 'immobilier': {
        await preparerMediaBien().catch(() => {});
        const [propCnt, vacantCnt, properties] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM immo_properties WHERE tenant_code=:code`, { code }),
          q1(`SELECT COUNT(*) as c FROM immo_properties WHERE tenant_code=:code AND statut='vacant'`, { code }),
          // Colonnes réelles : surface, loyer_mensuel, adresse — renommées pour le site client.
          q(`SELECT id,nom,type_bien,surface AS superficie,loyer_mensuel AS prix,statut,adresse AS quartier,ville,description,to_jsonb(immo_properties)->>'image_url' AS image_url,to_jsonb(immo_properties)->>'audio_url' AS audio_url,to_jsonb(immo_properties)->>'video_url' AS video_url,to_jsonb(immo_properties)->'images' AS images FROM immo_properties WHERE tenant_code=:code ORDER BY created_at DESC LIMIT 200`, { code }),
        ]);
        return res.json({ success: true, stats: { total: +(propCnt.c||0), vacant: +(vacantCnt.c||0) }, properties });
      }

      case 'restaurant': {
        const [dishCnt, tableCnt, staffCnt, dishes] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM resto_dishes WHERE tenant_code=:code AND disponible=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM resto_tables WHERE tenant_code=:code`, { code }),
          q1(`SELECT COUNT(*) as c FROM resto_staff WHERE tenant_code=:code AND actif=true`, { code }),
          q(`SELECT id,nom,categorie,prix,description,disponible,to_jsonb(resto_dishes)->>'image_url' AS image_url,to_jsonb(resto_dishes)->>'video_url' AS video_url,to_jsonb(resto_dishes)->>'audio_url' AS audio_url FROM resto_dishes WHERE tenant_code=:code AND disponible=true ORDER BY categorie,nom LIMIT 200`, { code }),
        ]);
        return res.json({ success: true, stats: { dishes: +(dishCnt.c||0), tables: +(tableCnt.c||0), staff: +(staffCnt.c||0) }, dishes });
      }

      case 'transport': {
        const [vehicleCnt, driverCnt, tripCnt, trips] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM transport_vehicles WHERE tenant_code=:code AND statut='actif'`, { code }),
          q1(`SELECT COUNT(*) as c FROM transport_drivers WHERE tenant_code=:code AND statut='disponible'`, { code }),
          q1(`SELECT COUNT(*) as c FROM transport_trips WHERE tenant_code=:code AND date_depart >= CURRENT_DATE`, { code }),
          q(`SELECT lieu_depart,lieu_arrivee,date_depart,heure_depart,prix,places_restantes FROM transport_trips WHERE tenant_code=:code AND date_depart >= CURRENT_DATE AND COALESCE(statut,'prevu')='prevu' ORDER BY date_depart LIMIT 10`, { code }),
        ]);
        return res.json({ success: true, stats: { vehicles: +(vehicleCnt.c||0), drivers: +(driverCnt.c||0), trips: +(tripCnt.c||0) }, trips });
      }

      case 'supplier': {
        const [prodCnt, clientCnt, products, announcements] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM supplier_products WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM supplier_clients WHERE tenant_code=:code AND is_active=true`, { code }),
          q(`SELECT id,nom,categorie,prix_gros,prix_detail,stock,unite,to_jsonb(supplier_products)->>'image_url' AS image_url,to_jsonb(supplier_products)->>'video_url' AS video_url,to_jsonb(supplier_products)->>'audio_url' AS audio_url FROM supplier_products WHERE tenant_code=:code AND is_active=true ORDER BY categorie,nom LIMIT 20`, { code }),
          q(`SELECT titre,contenu,type,created_at FROM supplier_announcements WHERE tenant_code=:code AND is_active=true ORDER BY created_at DESC LIMIT 5`, { code }),
        ]);
        // + les publications faites depuis Échange par ce fournisseur
        const tousProduits = [...products, ...(await publicationsEchangeDuSite(code)).map((e) => ({ id: e.id, nom: e.nom, categorie: e.categorie, prix_detail: e.prix, stock: e.stock, unite: e.unite, image_url: e.photo, video_url: e.video, audio_url: e.audio, description: e.description }))];
        return res.json({ success: true, stats: { products: +(prodCnt.c||0), clients: +(clientCnt.c||0) }, products: tousProduits, announcements });
      }

      case 'reseau': {
        const [memCnt, projCnt, annCnt, members, announcements] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM reseau_members WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM reseau_projets WHERE tenant_code=:code AND statut='en_cours'`, { code }),
          q1(`SELECT COUNT(*) as c FROM reseau_announcements WHERE tenant_code=:code AND is_active=true`, { code }),
          // reseau_members n'a ni poste ni secteur : le rôle est affiché comme poste.
          q(`SELECT nom,prenom,role AS poste FROM reseau_members WHERE tenant_code=:code AND is_active=true ORDER BY nom LIMIT 8`, { code }),
          q(`SELECT titre,contenu,created_at FROM reseau_announcements WHERE tenant_code=:code AND is_active=true ORDER BY created_at DESC LIMIT 3`, { code }),
        ]);
        return res.json({ success: true, stats: { members: +(memCnt.c||0), projects: +(projCnt.c||0), announcements: +(annCnt.c||0) }, members, announcements });
      }

      case 'vendor':
      case 'retailer': {
        const [prodCnt, clientCnt, products] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM retailer_products WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM retailer_clients WHERE tenant_code=:code AND is_active=true`, { code }),
          // Le prix d'achat reste privé : seul le prix de vente est public.
          q(`SELECT id,nom,categorie,prix_vente AS prix_detail,stock,unite,to_jsonb(retailer_products)->>'image_url' AS image_url,to_jsonb(retailer_products)->>'video_url' AS video_url,to_jsonb(retailer_products)->>'audio_url' AS audio_url FROM retailer_products WHERE tenant_code=:code AND is_active=true ORDER BY categorie,nom LIMIT 40`, { code }),
        ]);
        const tousProduits = [...products, ...(await publicationsEchangeDuSite(code)).map((e) => ({ id: e.id, nom: e.nom, categorie: e.categorie, prix_detail: e.prix, stock: e.stock, unite: e.unite, image_url: e.photo, video_url: e.video, audio_url: e.audio, description: e.description }))];
        return res.json({ success: true, stats: { products: +(prodCnt.c||0), clients: +(clientCnt.c||0) }, products: tousProduits, announcements: [] });
      }

      case 'producer': {
        const [prodCnt, clientCnt, products, announcements] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM producer_products WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(DISTINCT LOWER(TRIM(client_nom))) as c FROM producer_orders WHERE tenant_code=:code AND statut NOT IN ('annule','annulee')`, { code }),
          q(`SELECT id,nom,categorie,prix_unitaire AS prix_detail,stock,unite,description,to_jsonb(producer_products)->>'image_url' AS image_url,to_jsonb(producer_products)->>'video_url' AS video_url,to_jsonb(producer_products)->>'audio_url' AS audio_url FROM producer_products WHERE tenant_code=:code AND is_active=true ORDER BY categorie,nom LIMIT 40`, { code }),
          q(`SELECT titre,contenu,type,created_at FROM producer_announcements WHERE tenant_code=:code ORDER BY created_at DESC LIMIT 5`, { code }),
        ]);
        const tousProduits = [...products, ...(await publicationsEchangeDuSite(code)).map((e) => ({ id: e.id, nom: e.nom, categorie: e.categorie, prix_detail: e.prix, stock: e.stock, unite: e.unite, image_url: e.photo, video_url: e.video, audio_url: e.audio, description: e.description }))];
        return res.json({ success: true, stats: { products: +(prodCnt.c||0), clients: +(clientCnt.c||0) }, products: tousProduits, announcements });
      }

      case 'beauty': {
        const [servCnt, clientCnt, rdvCnt, services, announcements] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM beauty_services WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM beauty_clients WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM beauty_bookings WHERE tenant_code=:code AND statut='termine'`, { code }),
          q(`SELECT id,nom,categorie,prix,description,to_jsonb(beauty_services)->>'image_url' AS image_url,to_jsonb(beauty_services)->>'video_url' AS video_url,to_jsonb(beauty_services)->>'audio_url' AS audio_url,
                    CASE WHEN duree_min > 0 THEN duree_min || ' min' END AS duree
             FROM beauty_services WHERE tenant_code=:code AND is_active=true ORDER BY categorie,nom LIMIT 40`, { code }),
          q(`SELECT titre,contenu,type,created_at FROM beauty_announcements WHERE tenant_code=:code ORDER BY created_at DESC LIMIT 5`, { code }),
        ]);
        return res.json({ success: true, stats: { services: +(servCnt.c||0), clients: +(clientCnt.c||0), rendezvous: +(rdvCnt.c||0) }, services, announcements });
      }

      case 'juridique':
      case 'lawyer':
      case 'legal_advisor': {
        // Prestations, équipe et annonces seulement : les dossiers ne sortent jamais de la gestion
        const [servCnt, staffCnt, rdvCnt, services, announcements] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM juridique_services WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM juridique_staff WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM juridique_bookings WHERE tenant_code=:code AND statut='termine'`, { code }),
          q(`SELECT id,nom,categorie,prix,description,image_url,
                    CASE WHEN duree_min > 0 THEN duree_min || ' min' END AS duree
             FROM juridique_services WHERE tenant_code=:code AND is_active=true ORDER BY categorie,nom LIMIT 40`, { code }),
          q(`SELECT titre,contenu,type,created_at FROM juridique_announcements WHERE tenant_code=:code ORDER BY created_at DESC LIMIT 5`, { code }),
        ]);
        return res.json({ success: true, stats: { services: +(servCnt.c||0), equipe: +(staffCnt.c||0), rendezvous: +(rdvCnt.c||0) }, services, announcements });
      }

      case 'artisan': {
        const [servCnt, clientCnt, worksCnt, works, announcements] = await Promise.all([
          q1(`SELECT COUNT(*) as c FROM artisan_services WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM artisan_clients WHERE tenant_code=:code AND is_active=true`, { code }),
          q1(`SELECT COUNT(*) as c FROM artisan_interventions WHERE tenant_code=:code AND statut IN ('termine','terminee')`, { code }),
          q(`SELECT id,nom,categorie,prix_base AS prix,description,zone_intervention,to_jsonb(artisan_services)->>'image_url' AS image_url,to_jsonb(artisan_services)->>'video_url' AS video_url,to_jsonb(artisan_services)->>'audio_url' AS audio_url FROM artisan_services WHERE tenant_code=:code AND is_active=true ORDER BY categorie,nom LIMIT 40`, { code }),
          q(`SELECT titre,contenu,type,created_at FROM artisan_announcements WHERE tenant_code=:code ORDER BY created_at DESC LIMIT 5`, { code }),
        ]);
        return res.json({ success: true, stats: { works: +(worksCnt.c||0), services: +(servCnt.c||0), clients: +(clientCnt.c||0) }, works, announcements });
      }

      default:
        return res.status(400).json({ success: false, message: `Type '${type}' non supporté.` });
    }
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

ajouterRoutesPhotosPubliques(router);

// ─── ÉCOLE : pré-inscription en ligne (visiteur non encore élève) ──────────
router.post('/school/:tenantCode/enroll-request', async (req, res) => {
  try {
    const { tenantCode } = req.params;
    await ensureEnrollRequestsTable();
    const nom_enfant = texteCourt(req.body?.nom_enfant, 150);
    const date_naissance = texteCourt(req.body?.date_naissance, 30);
    const niveau_souhaite = texteCourt(req.body?.niveau_souhaite, 50);
    const nom_parent = texteCourt(req.body?.nom_parent, 150);
    const telephone_parent = texteCourt(req.body?.telephone_parent, 50);
    if (!nom_enfant || !telephone_parent) return res.status(400).json({ success: false, message: 'Nom de l\'enfant et téléphone requis.' });
    if (!telephoneValide(telephone_parent)) return res.status(400).json({ success: false, message: 'Numéro de téléphone invalide.' });
    if (date_naissance && !dateValide(date_naissance)) return res.status(400).json({ success: false, message: 'Date de naissance invalide.' });
    // Seulement pour une école qui existe et est active
    const [ecole] = await q(`SELECT tenant_code FROM management_tenants WHERE tenant_code = :code AND is_active = true LIMIT 1`, { code: tenantCode });
    if (!ecole) return res.status(404).json({ success: false, message: 'École introuvable.' });
    const [rows] = await sequelize.query(
      `INSERT INTO school_enroll_requests (tenant_code, nom_enfant, date_naissance, niveau_souhaite, nom_parent, telephone_parent)
       VALUES (:code, :nom, :dob, :niveau, :parent, :tel) RETURNING *`,
      { replacements: { code: tenantCode, nom: nom_enfant, dob: date_naissance || null, niveau: niveau_souhaite || null, parent: nom_parent || null, tel: telephone_parent }, type: sequelize.QueryTypes.INSERT }
    );
    // Le responsable de l'école est prévenu (cloche + journal de l'application)
    const [t] = await sequelize.query('SELECT owner_numero_h FROM management_tenants WHERE tenant_code = :code LIMIT 1', { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT });
    if (t?.owner_numero_h) {
      await notifierMembreEtablissement(tenantCode, t.owner_numero_h, 'inscription', `${nom_enfant}${niveau_souhaite ? ` (${niveau_souhaite})` : ''} — parent : ${nom_parent || '—'}, ${telephone_parent}`, { url: `/gestion-ecole/${tenantCode}` });
    }
    res.json({ success: true, request: rows[0] });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// ─── RESTAURANT : commande passée depuis le site ─────────────────────────────
// Le client choisit ses plats sur le site : la commande est enregistrée dans la
// gestion du restaurant (onglet Commandes) et le responsable est prévenu.
// Les prix viennent toujours du menu en base, jamais de l'écran du client.
const TYPES_SERVICE_SITE = ['emporter', 'livraison', 'sur_place'];
let colonnesCommandeSite = null;
export const preparerColonnesCommandeSite = () => (colonnesCommandeSite ||= sequelize.query(`
  ALTER TABLE resto_orders ADD COLUMN IF NOT EXISTS client_nom VARCHAR(255);
  ALTER TABLE resto_orders ADD COLUMN IF NOT EXISTS client_telephone VARCHAR(50);
  ALTER TABLE resto_orders ADD COLUMN IF NOT EXISTS adresse_livraison TEXT;
  ALTER TABLE resto_orders ADD COLUMN IF NOT EXISTS source VARCHAR(20) DEFAULT 'gestion';
`).catch((e) => { colonnesCommandeSite = null; throw e; }));

router.post('/restaurant/:tenantCode/commande', async (req, res) => {
  try {
    const code = req.params.tenantCode;
    const nom = String(req.body?.client_nom || '').trim().slice(0, 255);
    const telephone = String(req.body?.client_telephone || '').trim().slice(0, 50);
    const typeService = TYPES_SERVICE_SITE.includes(req.body?.type_service) ? req.body.type_service : 'emporter';
    const adresse = String(req.body?.adresse_livraison || '').trim().slice(0, 500);
    const notes = String(req.body?.notes || '').trim().slice(0, 1000);
    if (!nom || telephone.replace(/[^0-9]/g, '').length < 8) {
      return res.status(400).json({ success: false, message: 'Votre nom et votre numéro de téléphone sont obligatoires.' });
    }
    if (typeService === 'livraison' && !adresse) {
      return res.status(400).json({ success: false, message: "L'adresse de livraison est obligatoire." });
    }
    const demandes = (Array.isArray(req.body?.items) ? req.body.items : []).slice(0, 50)
      .map((i) => ({ id: parseInt(i?.id, 10), quantite: Math.min(50, Math.max(1, parseInt(i?.quantite, 10) || 1)) }))
      .filter((i) => Number.isInteger(i.id));
    if (!demandes.length) return res.status(400).json({ success: false, message: 'Choisissez au moins un plat.' });

    const [tenant] = await q(`SELECT mt.owner_numero_h, mt.name FROM management_tenants mt WHERE mt.tenant_code = :code AND mt.is_active = true AND ${FILTRE_GESTION_INTERNE} LIMIT 1`, { code });
    if (!tenant) return res.status(404).json({ success: false, message: 'Restaurant introuvable.' });
    const plats = await q(`SELECT id, nom, prix FROM resto_dishes WHERE tenant_code = :code AND disponible = true AND id IN (:ids)`, { code, ids: demandes.map((d) => d.id) });
    const parId = new Map(plats.map((p) => [p.id, p]));
    const items = demandes.filter((d) => parId.has(d.id))
      .map((d) => ({ nom: parId.get(d.id).nom, prix: +parId.get(d.id).prix || 0, quantite: d.quantite }));
    if (items.length !== demandes.length) {
      return res.status(409).json({ success: false, message: "Un plat choisi n'est plus disponible. Rechargez la page et vérifiez votre commande." });
    }
    const total = items.reduce((s, i) => s + i.prix * i.quantite, 0);

    await preparerColonnesCommandeSite();
    const [rows] = await sequelize.query(
      `INSERT INTO resto_orders (tenant_code, items, total, type_service, type_paiement, notes, statut, client_nom, client_telephone, adresse_livraison, source)
       VALUES (:code, :items::jsonb, :total, :service, 'especes', :notes, 'nouvelle', :nom, :tel, :adresse, 'site') RETURNING id`,
      { replacements: { code, items: JSON.stringify(items), total, service: typeService, notes: notes || null, nom, tel: telephone, adresse: adresse || null }, type: sequelize.QueryTypes.INSERT }
    );
    if (tenant.owner_numero_h) {
      const service = { emporter: 'à emporter', livraison: 'livraison', sur_place: 'sur place' }[typeService];
      await notifierMembreEtablissement(code, tenant.owner_numero_h, 'commande',
        `${nom} (${telephone}) — ${items.map((i) => `${i.nom} ×${i.quantite}`).join(', ')} — ${total.toLocaleString('fr-FR')} GNF, ${service}`,
        { url: `/gestion-restaurant/${code}` });
    }
    res.json({ success: true, commande: { id: rows?.[0]?.id, total } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// ─── IMMOBILIER : pré-demande envoyée depuis le site ─────────────────────────
// Le visiteur choisit un ou plusieurs biens et envoie sa demande (visite,
// location, achat) : elle arrive dans la gestion (onglet Demandes) et le
// responsable est prévenu. Les biens et leurs prix viennent toujours de la base.
const TYPES_DEMANDE_IMMO = { visite: 'visite', location: 'location', achat: 'achat' };
router.post('/immobilier/:tenantCode/demande', async (req, res) => {
  try {
    const code = req.params.tenantCode;
    const nom = String(req.body?.client_nom || '').trim().slice(0, 255);
    const telephone = String(req.body?.client_telephone || '').trim().slice(0, 50);
    const type = TYPES_DEMANDE_IMMO[req.body?.type_demande] || 'visite';
    const message = String(req.body?.message || '').trim().slice(0, 1000);
    if (!nom || telephone.replace(/[^0-9]/g, '').length < 8) {
      return res.status(400).json({ success: false, message: 'Votre nom et votre numéro de téléphone sont obligatoires.' });
    }
    const ids = [...new Set((Array.isArray(req.body?.biens) ? req.body.biens : []).map((i) => parseInt(i, 10)).filter(Number.isInteger))].slice(0, 30);
    if (!ids.length) return res.status(400).json({ success: false, message: 'Choisissez au moins un bien.' });

    const [tenant] = await q(`SELECT mt.owner_numero_h, mt.type FROM management_tenants mt WHERE mt.tenant_code = :code AND mt.is_active = true AND ${FILTRE_GESTION_INTERNE} LIMIT 1`, { code });
    if (!tenant || !typesEnBase('immobilier').includes(tenant.type)) return res.status(404).json({ success: false, message: 'Agence introuvable.' });
    const biens = await q(`SELECT id, nom, type_bien, adresse, loyer_mensuel AS prix FROM immo_properties WHERE tenant_code = :code AND id IN (:ids)`, { code, ids });
    if (biens.length !== ids.length) {
      return res.status(409).json({ success: false, message: "Un bien choisi n'est plus proposé. Rechargez la page et vérifiez votre demande." });
    }

    await preparerDemandesImmo();
    const [rows] = await sequelize.query(
      `INSERT INTO immo_demandes (tenant_code, client_nom, client_telephone, type_demande, message, biens)
       VALUES (:code, :nom, :tel, :type, :message, :biens::jsonb) RETURNING id`,
      { replacements: { code, nom, tel: telephone, type, message: message || null, biens: JSON.stringify(biens.map((b) => ({ id: b.id, nom: b.nom, type_bien: b.type_bien, adresse: b.adresse, prix: +b.prix || 0 }))) }, type: sequelize.QueryTypes.INSERT }
    );
    if (tenant.owner_numero_h) {
      await notifierMembreEtablissement(code, tenant.owner_numero_h, 'demande_bien',
        `${nom} (${telephone}) — ${type} : ${biens.map((b) => b.nom).join(', ')}`,
        { url: `/gestion-immobilier/${code}` });
    }
    res.json({ success: true, demande: { id: rows?.[0]?.id } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// ─── ÉCOLE : avis parents/élèves ────────────────────────────────────────────
router.get('/school/:tenantCode/reviews', async (req, res) => {
  try {
    const { tenantCode } = req.params;
    await ensureSchoolReviewsTable();
    const reviews = await sequelize.query(
      `SELECT nom_auteur, note, commentaire, created_at FROM school_reviews WHERE tenant_code=:code AND statut='approuve' ORDER BY created_at DESC LIMIT 30`,
      { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    const [avg] = await sequelize.query(
      `SELECT AVG(note)::numeric(10,1) as moyenne, COUNT(*) as total FROM school_reviews WHERE tenant_code=:code AND statut='approuve'`,
      { replacements: { code: tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    res.json({ success: true, reviews, moyenne: +(avg?.moyenne || 0), total: +(avg?.total || 0) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

router.post('/school/:tenantCode/reviews', authenticate, async (req, res) => {
  try {
    const { tenantCode } = req.params;
    await ensureSchoolReviewsTable();
    const { nom_auteur, note, commentaire } = req.body;
    const n = +note;
    if (!n || n < 1 || n > 5) return res.status(400).json({ success: false, message: 'Note invalide (1 à 5).' });
    const [rows] = await sequelize.query(
      `INSERT INTO school_reviews (tenant_code, nom_auteur, numero_h, note, commentaire) VALUES (:code, :nom, :nh, :note, :com) RETURNING *`,
      { replacements: { code: tenantCode, nom: nom_auteur || null, nh: req.userId, note: n, com: commentaire || null }, type: sequelize.QueryTypes.INSERT }
    );
    res.json({ success: true, review: rows[0], message: 'Merci ! Votre avis sera visible après validation.' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

export default router;
