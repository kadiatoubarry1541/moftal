import express from 'express';
import { Op } from 'sequelize';
import User from '../models/User.js';
import { sequelize } from '../config/database.js';
import { authenticate, requireAdmin, MASTER_ADMIN_NUMEROS } from '../middleware/auth.js';
import { listerEchecsSynchro } from '../middleware/echecsSynchro.js';
import { modePaiementDjomy } from './djomyPayment.js';
import { telechargementsPlayStore } from '../utils/playStore.js';
import { supprimerCompte, soldeMoftalPay } from '../services/suppressionCompte.js';
import { commandesNonTerminees } from '../utils/paiementsPro.js';

const router = express.Router();

// Champs du profil qu'un admin peut corriger depuis l'espace admin.
// Jamais : NuméroH, mot de passe, rôle, statut actif/vérifié, génération,
// préfixe du NuméroH, portefeuille (routes dédiées pour rôle et statut).
const CHAMPS_MODIFIABLES_ADMIN = [
  'prenom', 'nomFamille', 'genre', 'dateNaissance', 'email', 'tel1', 'tel2',
  'famillePere', 'prenomPere', 'pereStatut', 'numeroHPere',
  'familleMere', 'prenomMere', 'mereStatut', 'numeroHMere',
  'ethnie', 'regionOrigine', 'pays', 'nationalite', 'lieuNaissance',
  'statutSocial', 'religion', 'situationEco', 'etatPhysique', 'situationSanitaire',
  'langues', 'languesAutre', 'photo', 'activite1', 'activite2', 'activite3',
  'specialite', 'statutMatrimonial', 'lieu1', 'lieu2', 'lieu3',
  'prefecture', 'sousPrefecture', 'lieuResidence1', 'lieuResidence2', 'lieuResidence3'
];

// Les comptes administrateurs principaux ne se modifient, ne se désactivent
// et ne se suppriment jamais depuis l'espace admin.
const estCompteMaitre = (numeroH) => MASTER_ADMIN_NUMEROS.includes(String(numeroH || '').trim().replace(/\s+/g, ' '));
const refusCompteMaitre = (res) => res.status(403).json({
  success: false,
  message: 'Action impossible sur un compte administrateur principal'
});

// Toutes les routes nécessitent l'authentification et les privilèges admin
router.use(authenticate);
router.use(requireAdmin);

// @route   GET /api/admin/users
// @desc    Récupérer tous les utilisateurs (avec filtres optionnels)
// @access  Admin
router.get('/users', async (req, res) => {
  try {
    const { search, role, type, isActive, limit = 10000, offset = 0 } = req.query;

    // Construire les conditions de recherche
    const where = {};

    if (search) {
      where[Op.or] = [
        { prenom:      { [Op.iLike]: `%${search}%` } },
        { nomFamille:  { [Op.iLike]: `%${search}%` } },
        { numeroH:     { [Op.iLike]: `%${search}%` } },
        { email:       { [Op.iLike]: `%${search}%` } },
        { tel1:        { [Op.iLike]: `%${search}%` } }
      ];
    }

    if (role) where.role = role;
    if (type) where.type = type;
    // isActive : seulement si explicitement demandé — par défaut on voit TOUS les utilisateurs
    if (isActive === 'true')  where.isActive = true;
    if (isActive === 'false') where.isActive = false;

    // Récupérer les utilisateurs — tous, sans filtre caché
    const users = await User.findAndCountAll({
      where,
      limit:  Math.min(parseInt(limit) || 10000, 50000),
      offset: parseInt(offset) || 0,
      order:  [['created_at', 'DESC']],
      attributes: { exclude: ['password'] },
      raw: true // liste longue : sans construire un objet complet par compte
    });
    
    res.json({
      success: true,
      total: users.count,
      users: users.rows,
      page: Math.floor(offset / limit) + 1,
      totalPages: Math.ceil(users.count / limit)
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des utilisateurs:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des utilisateurs'
    });
  }
});

// @route   GET /api/admin/users/:numeroH
// @desc    Récupérer un utilisateur spécifique
// @access  Admin
router.get('/users/:numeroH', async (req, res) => {
  try {
    const { numeroH } = req.params;
    
    const user = await User.findByNumeroH(numeroH);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Utilisateur non trouvé'
      });
    }
    
    const userWithoutPassword = user.toJSON();
    delete userWithoutPassword.password;
    
    res.json({
      success: true,
      user: userWithoutPassword
    });
  } catch (error) {
    console.error('Erreur lors de la récupération de l\'utilisateur:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération de l\'utilisateur'
    });
  }
});

// @route   PUT /api/admin/users/:numeroH
// @desc    Mettre à jour un utilisateur
// @access  Admin
router.put('/users/:numeroH', async (req, res) => {
  try {
    const { numeroH } = req.params;
    const body = req.body || {};

    // Seuls les champs du profil listés sont modifiables (jamais rôle,
    // NuméroH, statut, mot de passe ni génération via cette route)
    const updates = {};
    for (const champ of CHAMPS_MODIFIABLES_ADMIN) {
      if (Object.prototype.hasOwnProperty.call(body, champ) && User.rawAttributes[champ]) {
        updates[champ] = body[champ];
      }
    }
    const champsIgnores = Object.keys(body).filter((k) => k !== 'numeroH' && !(k in updates));
    
    const user = await User.findByNumeroH(numeroH);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Utilisateur non trouvé'
      });
    }

    if (estCompteMaitre(user.numeroH)) return refusCompteMaitre(res);
    
    // Mettre à jour l'utilisateur
    await user.update(updates);
    
    const userWithoutPassword = user.toJSON();
    delete userWithoutPassword.password;
    
    res.json({
      success: true,
      message: champsIgnores.length
        ? `Utilisateur mis à jour (non modifiables, ignorés : ${champsIgnores.join(', ')})`
        : 'Utilisateur mis à jour avec succès',
      champsIgnores,
      user: userWithoutPassword
    });
  } catch (error) {
    console.error('Erreur lors de la mise à jour de l\'utilisateur:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la mise à jour de l\'utilisateur'
    });
  }
});

// @route   PATCH /api/admin/users/:numeroH/toggle-status
// @desc    Activer/Désactiver un utilisateur
// @access  Admin
router.patch('/users/:numeroH/toggle-status', async (req, res) => {
  try {
    const { numeroH } = req.params;
    
    const user = await User.findByNumeroH(numeroH);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Utilisateur non trouvé'
      });
    }
    
    if (estCompteMaitre(user.numeroH)) return refusCompteMaitre(res);

    // Ne pas permettre de désactiver son propre compte
    if (user.numeroH === req.user.numeroH) {
      return res.status(400).json({
        success: false,
        message: 'Vous ne pouvez pas désactiver votre propre compte'
      });
    }
    
    // Basculer le statut
    user.isActive = !user.isActive;
    await user.save();
    
    const userWithoutPassword = user.toJSON();
    delete userWithoutPassword.password;
    
    res.json({
      success: true,
      message: `Utilisateur ${user.isActive ? 'activé' : 'désactivé'} avec succès`,
      user: userWithoutPassword
    });
  } catch (error) {
    console.error('Erreur lors du changement de statut:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors du changement de statut'
    });
  }
});

// @route   PATCH /api/admin/users/:numeroH/role
// @desc    Changer le rôle d'un utilisateur
// @access  Admin
router.patch('/users/:numeroH/role', async (req, res) => {
  try {
    const { numeroH } = req.params;
    const { role } = req.body;
    
    if (!['user', 'admin', 'super-admin'].includes(role)) {
      return res.status(400).json({
        success: false,
        message: 'Rôle invalide'
      });
    }

    // Donner ou retirer des droits d'administration : administrateur principal
    // (G7) ou super-admin seulement — jamais un admin simple ni le petit admin G0.
    // Seul l'administrateur principal nomme un super-admin.
    const estPrincipal = req.user.numeroH === 'G7C7P7R7E7F7 7';
    const estSuper = estPrincipal || req.user.role === 'super-admin';
    if (!estSuper || (role === 'super-admin' && !estPrincipal)) {
      return res.status(403).json({
        success: false,
        message: role === 'super-admin'
          ? "Seul l'administrateur principal peut nommer un super-admin."
          : "Seul un super-admin peut changer le rôle d'un utilisateur."
      });
    }
    
    const user = await User.findByNumeroH(numeroH);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Utilisateur non trouvé'
      });
    }
    
    if (estCompteMaitre(user.numeroH)) return refusCompteMaitre(res);
    if (user.role === 'super-admin' && !estPrincipal) {
      return res.status(403).json({ success: false, message: "Seul l'administrateur principal peut changer le rôle d'un super-admin." });
    }

    // Ne pas permettre de changer son propre rôle
    if (user.numeroH === req.user.numeroH) {
      return res.status(400).json({
        success: false,
        message: 'Vous ne pouvez pas modifier votre propre rôle'
      });
    }
    
    user.role = role;
    await user.save();
    
    const userWithoutPassword = user.toJSON();
    delete userWithoutPassword.password;
    
    res.json({
      success: true,
      message: `Rôle mis à jour en ${role} avec succès`,
      user: userWithoutPassword
    });
  } catch (error) {
    console.error('Erreur lors du changement de rôle:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors du changement de rôle'
    });
  }
});

// @route   DELETE /api/admin/users/:numeroH
// @desc    Supprimer un utilisateur
// @access  Admin
router.delete('/users/:numeroH', async (req, res) => {
  try {
    const { numeroH } = req.params;
    
    const user = await User.findByNumeroH(numeroH);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Utilisateur non trouvé'
      });
    }
    
    if (estCompteMaitre(user.numeroH)) return refusCompteMaitre(res);

    // Ne pas permettre de supprimer son propre compte
    if (user.numeroH === req.user.numeroH) {
      return res.status(400).json({
        success: false,
        message: 'Vous ne pouvez pas supprimer votre propre compte'
      });
    }
    
    if (await commandesNonTerminees({ numeroH: user.numeroH })) {
      return res.status(409).json({ success: false, message: 'Ce membre a une commande payée pas encore terminée : terminez-la ou remboursez-la avant de supprimer le compte.' });
    }
    // Argent encore sur Moftal Pay : à retirer avant (sinon il serait perdu)
    const solde = await soldeMoftalPay(user.numeroH);
    if (solde > 0) {
      return res.status(409).json({ success: false, message: `Ce membre a encore ${solde.toLocaleString('fr-FR')} GNF sur Moftal Pay : son argent doit être retiré avant de supprimer le compte.` });
    }

    // Supprimer l'utilisateur, ses liens et ses données personnelles
    await supprimerCompte(user);
    
    res.json({
      success: true,
      message: 'Utilisateur supprimé avec succès'
    });
  } catch (error) {
    console.error('Erreur lors de la suppression de l\'utilisateur:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la suppression de l\'utilisateur'
    });
  }
});

// @route   GET /api/admin/stats
// @desc    Récupérer les statistiques de la plateforme
// @access  Admin
router.get('/stats', async (req, res) => {
  try {
    const [
      totalUsers,
      activeUsers,
      inactiveUsers,
      totalVivants,
      totalDefunts,
      totalAdmins,
      recentUsers
    ] = await Promise.all([
      User.count(),
      User.count({ where: { isActive: true } }),
      User.count({ where: { isActive: false } }),
      User.count({ where: { type: 'vivant' } }),
      User.count({ where: { type: 'defunt' } }),
      User.count({ where: { role: { [Op.in]: ['admin', 'super-admin'] } } }),
      User.findAll({
        limit: 10,
        order: [['created_at', 'DESC']],
        attributes: ['numeroH', 'prenom', 'nomFamille', 'created_at']
      })
    ]);
    
    // Compter les familles uniques
    const families = await User.findAll({
      attributes: ['nomFamille'],
      group: ['nomFamille']
    });

    // Applications installées (table remplie par l'app à chaque ouverture, routes/installations.js).
    // Une installation = un appareil où l'app s'est ouverte ces 60 derniers jours et n'a pas été retirée.
    let installations = null;
    try {
      const [[existe]] = await sequelize.query(`SELECT to_regclass('public.applications_installees') IS NOT NULL AS ok`);
      if (existe?.ok) {
        const [[r]] = await sequelize.query(`
          SELECT
            COUNT(*) FILTER (WHERE app = 'moftal')::int                                AS moftal,
            COUNT(*) FILTER (WHERE app = 'moftal' AND plateforme = 'android')::int     AS moftal_android,
            COUNT(*) FILTER (WHERE app = 'moftal' AND plateforme = 'ios')::int         AS moftal_ios,
            COUNT(*) FILTER (WHERE app = 'moftal' AND plateforme = 'ordinateur')::int  AS moftal_ordinateur,
            COUNT(DISTINCT numero_h) FILTER (WHERE app = 'moftal')::int                AS moftal_personnes,
            COUNT(*) FILTER (WHERE app <> 'moftal')::int                               AS gestions,
            COUNT(DISTINCT app) FILTER (WHERE app <> 'moftal')::int                    AS gestions_etablissements
          FROM applications_installees
          WHERE retiree_le IS NULL AND derniere_ouverture > NOW() - INTERVAL '60 days'`);
        // Détail par gestion interne (app « gestion:CODE » ou « pro:ID »), avec le nom et le logo
        // de l'établissement. Les deux clés d'un même établissement sont regroupées.
        const lignes = await sequelize.query(`
          WITH a AS (
            SELECT app,
                   COUNT(*)::int                                           AS appareils,
                   COUNT(*) FILTER (WHERE plateforme = 'android')::int     AS android,
                   COUNT(*) FILTER (WHERE plateforme = 'ios')::int         AS ios,
                   COUNT(*) FILTER (WHERE plateforme = 'ordinateur')::int  AS ordinateur,
                   ARRAY_AGG(DISTINCT numero_h)                            AS personnes,
                   MAX(derniere_ouverture)                                 AS derniere
              FROM applications_installees
             WHERE app <> 'moftal' AND retiree_le IS NULL
               AND derniere_ouverture > NOW() - INTERVAL '60 days'
             GROUP BY app)
          SELECT DISTINCT ON (a.app) a.*, pa.id::text AS pro_id,
                 COALESCE(NULLIF(pa.name, ''), mt.name)         AS nom,
                 COALESCE(NULLIF(mt.logo_url, ''), pa.photo)    AS logo,
                 COALESCE(pa.type::text, mt.type::text)         AS type,
                 COALESCE(mt.tenant_code, pa.tenant_code)       AS code
            FROM a
            LEFT JOIN management_tenants mt ON a.app = 'gestion:' || mt.tenant_code
            LEFT JOIN professional_accounts pa
                   ON a.app = 'pro:' || pa.id::text
                   OR (mt.tenant_code IS NOT NULL AND pa.tenant_code = mt.tenant_code)
           ORDER BY a.app, pa.created_at DESC NULLS LAST`, { type: sequelize.QueryTypes.SELECT });
        const parEtab = new Map();
        for (const l of lignes) {
          const cle = l.pro_id || l.app;
          const e = parEtab.get(cle) || { cle, nom: l.nom || l.app.replace(/^[a-z]+:/, ''), logo: l.logo || null, type: l.type || null,
            code: l.code || null, appareils: 0, android: 0, ios: 0, ordinateur: 0, personnes: new Set(), derniere: null };
          if (!e.logo && l.logo) e.logo = l.logo;
          if (!e.type && l.type) e.type = l.type;
          e.appareils += l.appareils; e.android += l.android; e.ios += l.ios; e.ordinateur += l.ordinateur;
          (l.personnes || []).forEach((p) => e.personnes.add(p));
          if (!e.derniere || new Date(l.derniere) > new Date(e.derniere)) e.derniere = l.derniere;
          parEtab.set(cle, e);
        }
        const parGestion = [...parEtab.values()]
          .map((e) => ({ ...e, personnes: e.personnes.size }))
          .sort((x, y) => y.appareils - x.appareils || String(x.nom).localeCompare(String(y.nom)));
        installations = {
          moftal: r.moftal, android: r.moftal_android, ios: r.moftal_ios, ordinateur: r.moftal_ordinateur,
          personnes: r.moftal_personnes, gestions: r.gestions, etablissements: parGestion.length,
          parGestion,
        };
      } else {
        installations = { moftal: 0, android: 0, ios: 0, ordinateur: 0, personnes: 0, gestions: 0, etablissements: 0, parGestion: [] };
      }
    } catch (e) {
      console.error('stats installations:', e.message);
    }

    // Téléchargements Play Store : jamais plus de 4 s d'attente (la lecture continue
    // en arrière-plan et le chiffre apparaît au prochain chargement).
    const playStore = await Promise.race([
      telechargementsPlayStore().catch(() => null),
      new Promise((r) => setTimeout(() => r(null), 4000)),
    ]);
    
    res.json({
      success: true,
      stats: {
        totalUsers,
        activeUsers,
        inactiveUsers,
        totalVivants,
        totalDefunts,
        totalAdmins,
        totalFamilies: families.length,
        installations,
        playStore,
        recentUsers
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

// @route   GET /api/admin/diagnostic-donnees
// @desc    Preuve concrète que les données sont bien enregistrées dans la vraie
//          base de données — comptages réels de chaque table du site
// @access  Admin
router.get('/diagnostic-donnees', async (req, res) => {
  const compter = async (sql) => {
    try {
      const [[row]] = await sequelize.query(sql);
      return Number(row?.c || 0);
    } catch {
      return null; // table absente ou erreur — signalé comme "indisponible", pas comme 0
    }
  };

  try {
    const [
      utilisateurs,
      produitsPrimaire,
      produitsSecondaire,
      produitsTertiaire,
      produitsQuaternaire,
      publicitesTotal,
      publicitesEnAttente,
      publicitesEnLigne,
      comptesProTotal,
      comptesProApprouves,
      comptesProEnAttente,
      paiementsReussis,
      paiementsEchoues,
      paiementsEnAttente,
      residenceGroupes,
      formationsAnnonces,
    ] = await Promise.all([
      compter(`SELECT COUNT(*) c FROM users`),
      compter(`SELECT COUNT(*) c FROM exchange_products WHERE category = 'primaire'`),
      compter(`SELECT COUNT(*) c FROM exchange_products WHERE category = 'secondaire'`),
      compter(`SELECT COUNT(*) c FROM exchange_products WHERE category = 'tertiaire'`),
      compter(`SELECT COUNT(*) c FROM exchange_products WHERE category = 'quaternaire'`),
      compter(`SELECT COUNT(*) c FROM publicites`),
      compter(`SELECT COUNT(*) c FROM publicites WHERE statut = 'en_attente'`),
      compter(`SELECT COUNT(*) c FROM publicites WHERE is_active = true AND (expire_le IS NULL OR expire_le >= NOW())`),
      compter(`SELECT COUNT(*) c FROM professional_accounts`),
      compter(`SELECT COUNT(*) c FROM professional_accounts WHERE status = 'approved'`),
      compter(`SELECT COUNT(*) c FROM professional_accounts WHERE status = 'pending'`),
      compter(`SELECT COUNT(*) c FROM payments WHERE status = 'completed'`),
      compter(`SELECT COUNT(*) c FROM payments WHERE status = 'failed'`),
      compter(`SELECT COUNT(*) c FROM payments WHERE status = 'pending'`),
      compter(`SELECT COUNT(*) c FROM residence_groups`),
      compter(`SELECT COUNT(*) c FROM formation_annonces`),
    ]);

    res.json({
      success: true,
      verifieLe: new Date().toISOString(),
      donnees: {
        utilisateurs,
        produits: { primaire: produitsPrimaire, secondaire: produitsSecondaire, tertiaire: produitsTertiaire, quaternaire: produitsQuaternaire },
        publicites: { total: publicitesTotal, enAttente: publicitesEnAttente, enLigne: publicitesEnLigne },
        comptesPro: { total: comptesProTotal, approuves: comptesProApprouves, enAttente: comptesProEnAttente },
        paiementsReussis,
        paiementsEchoues,
        paiementsEnAttente,
        modePaiement: modePaiementDjomy(),
        residenceGroupes,
        formationsAnnonces,
      },
    });
  } catch (error) {
    console.error('Erreur diagnostic-donnees:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   GET /api/admin/families
// @desc    Récupérer toutes les familles avec leurs membres
// @access  Admin
router.get('/families', async (req, res) => {
  try {
    // Tous les membres en une requête, puis regroupés par famille
    // (seulement ce que l'écran montre : la fiche entière pesait 35 Mo pour 20 000 comptes)
    const tous = await User.findAll({
      attributes: ['numeroH', 'prenom', 'nomFamille', 'genre', 'type', 'role', 'photo', 'isActive'],
      order: [['nomFamille', 'ASC'], ['prenom', 'ASC']],
      raw: true
    });
    const parFamille = new Map();
    for (const m of tous) {
      if (!parFamille.has(m.nomFamille)) parFamille.set(m.nomFamille, []);
      parFamille.get(m.nomFamille).push(m);
    }
    const familyData = [...parFamille].map(([nomFamille, members]) => ({ nomFamille, memberCount: members.length, members }));
    
    res.json({
      success: true,
      totalFamilies: familyData.length,
      families: familyData
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des familles:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des familles'
    });
  }
});

// @route   GET /api/admin/search
// @desc    Recherche avancée d'utilisateurs
// @access  Admin
router.get('/search', async (req, res) => {
  try {
    const { q, type, role, generation, pays, ethnie } = req.query;
    
    const where = {};
    
    if (q) {
      where[Op.or] = [
        { prenom: { [Op.iLike]: `%${q}%` } },
        { nomFamille: { [Op.iLike]: `%${q}%` } },
        { numeroH: { [Op.iLike]: `%${q}%` } }
      ];
    }
    
    if (type) where.type = type;
    if (role) where.role = role;
    if (generation) where.generation = generation;
    if (pays) where.pays = pays;
    if (ethnie) where.ethnie = ethnie;
    
    const users = await User.findAll({
      where,
      attributes: { exclude: ['password'] },
      limit: 50,
      order: [['prenom', 'ASC']]
    });
    
    res.json({
      success: true,
      count: users.length,
      users
    });
  } catch (error) {
    console.error('Erreur lors de la recherche:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la recherche'
    });
  }
});

// ─────────────────────────────────────────────────────────────────
// GET /api/admin/narrateurs-reci
// Liste tous les narrateurs ayant publié au moins un récit,
// avec leur numéro de contact pour paiement
// ─────────────────────────────────────────────────────────────────
router.get('/narrateurs-reci', async (req, res) => {
  try {
    // Tous les auteurs uniques ayant publié
    const stories = await sequelize.query(
      `SELECT DISTINCT ON (ps.numero_h)
         ps.numero_h, ps.author_name, COUNT(*) OVER (PARTITION BY ps.numero_h) as nb_recits,
         MAX(ps.published_at) OVER (PARTITION BY ps.numero_h) as derniere_publication,
         u.narrateur_contact, u.pays
       FROM published_stories ps
       LEFT JOIN users u ON u.numero_h = ps.numero_h
       WHERE ps.is_published = true
       ORDER BY ps.numero_h, ps.published_at DESC`,
      { type: sequelize.QueryTypes.SELECT }
    ).catch(() => []);

    res.json({
      success: true,
      total: stories.length,
      narrateurs: stories.map(s => ({
        numeroH: s.numero_h,
        nom: s.author_name,
        nbRecits: Number(s.nb_recits),
        dernierRecit: s.derniere_publication,
        contact: s.narrateur_contact || null,
        pays: s.pays || null,
      }))
    });
  } catch (e) {
    console.error('narrateurs-reci:', e);
    res.status(500).json({ success: false, message: e.message });
  }
});

// ─────────────────────────────────────────────────────────────────
// GET /api/admin/arbres-activation
// Liste tous les arbres avec statut d'activation (payé ou non)
// ─────────────────────────────────────────────────────────────────
import { FamilyTree } from '../models/additional.js';

router.get('/arbres-activation', async (req, res) => {
  try {
    const trees = await FamilyTree.findAll({
      where: { isActive: true },
      order: [['createdAt', 'DESC']]
    });

    const result = trees.map(t => {
      const nb = Array.isArray(t.members) ? t.members.length : 0;
      return {
        id: t.id,
        familyName: t.familyName || '—',
        memberCount: nb,
        arbreActive: !!t.arbreActive,
        familyCode: t.familyCode || null,
        bloodNumber: t.bloodNumber || null,
        activationRef: t.activationPaiementRef || null,
        createdAt: t.createdAt,
      };
    });

    const actives   = result.filter(t => t.arbreActive);
    const inactives = result.filter(t => !t.arbreActive && t.memberCount >= 3);
    const enAttente = result.filter(t => !t.arbreActive && t.memberCount < 3);

    res.json({
      success: true,
      total: result.length,
      nbActives: actives.length,
      nbInactives: inactives.length,
      nbEnAttente: enAttente.length,
      arbres: result,
    });
  } catch (e) {
    console.error('arbres-activation:', e);
    res.status(500).json({ success: false, message: e.message });
  }
});

// ─────────────────────────────────────────────────────────────────
// POST /api/admin/activer-arbre/:treeId
// Activation manuelle d'un arbre par l'admin (après réception du paiement)
// ─────────────────────────────────────────────────────────────────
router.post('/activer-arbre/:treeId', async (req, res) => {
  try {
    const tree = await FamilyTree.findByPk(req.params.treeId);
    if (!tree) return res.status(404).json({ success: false, message: 'Arbre introuvable.' });

    await tree.update({
      arbreActive: true,
      activationPaiementRef: `ADMIN-MANUEL-${req.user.numeroH}-${Date.now()}`,
    });

    res.json({
      success: true,
      message: `✅ Arbre de la famille "${tree.familyName}" activé manuellement.`,
    });
  } catch (e) {
    console.error('activer-arbre:', e);
    res.status(500).json({ success: false, message: e.message });
  }
});

// ─────────────────────────────────────────────────────────────────
// POST /api/admin/desactiver-arbre/:treeId
// Désactivation manuelle (en cas d'erreur ou de remboursement)
// ─────────────────────────────────────────────────────────────────
router.post('/desactiver-arbre/:treeId', async (req, res) => {
  try {
    const tree = await FamilyTree.findByPk(req.params.treeId);
    if (!tree) return res.status(404).json({ success: false, message: 'Arbre introuvable.' });
    await tree.update({ arbreActive: false, activationPaiementRef: null });
    res.json({ success: true, message: `Arbre "${tree.familyName}" désactivé.` });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// Opérations faites hors connexion puis refusées à l'envoi (middleware/echecsSynchro.js)
router.get('/echecs-synchro', authenticate, requireAdmin, async (req, res) => {
  try {
    res.json({ success: true, echecs: await listerEchecsSynchro() });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

export default router;

































