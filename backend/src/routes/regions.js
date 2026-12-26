import express from 'express';
import { Op } from 'sequelize';
import multer from 'multer';
import { memoireVerifiee } from '../utils/fichierSur.js';
import RegionGroup from '../models/RegionGroup.js';
import RegionMessage from '../models/RegionMessage.js';
import RegionMessagePermission from '../models/RegionMessagePermission.js';
import User from '../models/User.js';
import { authenticate } from '../middleware/auth.js';
import { extractHashtags } from '../utils/hashtags.js';
import { uploadToImageKit } from '../services/imagekitStorage.js';
import { uploadToR2 } from '../services/r2Storage.js';
import { uploadToIDrive } from '../services/idriveStorage.js';
import { sequelize } from '../config/database.js';
import { lirePersonne } from '../utils/lirePersonne.js';

const router = express.Router();

// Upload en mémoire pour les médias — jamais sur le disque du serveur
// (effacé à chaque redémarrage/redéploiement), envoyé ensuite vers le cloud.
const upload = multer({
  storage: memoireVerifiee(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB max
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/') || file.mimetype.startsWith('audio/')) {
      cb(null, true);
    } else {
      cb(new Error('Seuls les fichiers image, vidéo et audio sont autorisés'), false);
    }
  }
});

// Toutes les routes nécessitent l'authentification
router.use(authenticate);

// @route   GET /api/regions/groups
// @desc    Récupérer les organisations de régions
// @access  Authentifié
router.get('/groups', async (req, res) => {
  try {
    const { region } = req.query;
    
    const where = { isActive: true };
    if (region) {
      where.region = region;
    }
    
    const groups = await RegionGroup.findAll({
      where,
      order: [['created_at', 'DESC']]
    });
    
    res.json({
      success: true,
      groups
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des organisations:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des organisations'
    });
  }
});

// @route   POST /api/regions/groups
// @desc    Créer un nouveau organisation de région
// @access  Authentifié
router.post('/groups', async (req, res) => {
  try {
    const { name, description, region } = req.body;
    if (!String(name || '').trim()) return res.status(400).json({ success: false, message: 'Le nom du groupe est obligatoire.' });
    
    const group = await RegionGroup.create({
      name,
      description,
      region,
      members: [req.user.numeroH],
      posts: [],
      createdBy: req.user.numeroH
    });
    
    res.status(201).json({
      success: true,
      group,
      message: 'Organisation créé avec succès'
    });
  } catch (error) {
    console.error('Erreur lors de la création du organisation:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la création du organisation'
    });
  }
});

// @route   POST /api/regions/groups/:id/join
// @desc    Rejoindre un organisation de région
// @access  Authentifié
router.post('/groups/:id/join', async (req, res) => {
  try {
    // On rejoint toujours en son propre nom (le numeroH vient du token, pas du corps)
    const numeroH = req.user.numeroH;
    const group = await RegionGroup.findByPk(req.params.id);
    
    if (!group) {
      return res.status(404).json({
        success: false,
        message: 'Organisation non trouvé'
      });
    }
    
    // Copie : modifier le tableau en place n'est jamais enregistré
    const members = [...(group.members || [])];
    if (!members.includes(numeroH)) {
      members.push(numeroH);
      await group.update({ members });
    }
    
    res.json({
      success: true,
      message: 'Vous avez rejoint le organisation avec succès'
    });
  } catch (error) {
    console.error('Erreur lors de l\'adhésion au organisation:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de l\'adhésion au organisation'
    });
  }
});

// @route   POST /api/regions/groups/:id/posts
// @desc    Créer un post dans un organisation de région
// @access  Authentifié
// upload.single : le formulaire est envoyé en FormData (sinon req.body est vide)
router.post('/groups/:id/posts', upload.single('media'), async (req, res) => {
  try {
    const { content, type, authorName } = req.body;
    // L'auteur est toujours l'utilisateur connecté
    const author = req.user.numeroH;
    const group = await RegionGroup.findByPk(req.params.id);
    
    if (!group) {
      return res.status(404).json({
        success: false,
        message: 'Organisation non trouvé'
      });
    }
    
    // Copie : modifier le tableau en place n'est jamais enregistré
    const posts = [...(group.posts || [])];
    const newPost = {
      id: Date.now().toString(),
      author: req.user.numeroH,
      authorName,
      content,
      type,
      likes: [],
      comments: [],
      createdAt: new Date().toISOString()
    };
    
    posts.push(newPost);
    await group.update({ posts });
    
    res.status(201).json({
      success: true,
      post: newPost,
      message: 'Post créé avec succès'
    });
  } catch (error) {
    console.error('Erreur lors de la création du post:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la création du post'
    });
  }
});

// @route   GET /api/regions/groups/:id/messages
// @desc    Récupérer les messages d'un groupe
// @access  Authentifié
router.get('/groups/:id/messages', async (req, res) => {
  try {
    const { limit = 50, offset = 0 } = req.query;
    const messages = await RegionMessage.getGroupMessages(req.params.id, parseInt(limit), parseInt(offset));
    
    // Récupérer les informations des utilisateurs
    const messagesWithUsers = await Promise.all(messages.map(async (msg) => {
      const user = await lirePersonne(msg.numeroH, ['numeroH', 'prenom', 'nomFamille']);
      return {
        ...msg.toJSON(),
        authorName: user ? `${user.prenom || ''} ${user.nomFamille || ''}`.trim() : 'Utilisateur inconnu'
      };
    }));
    
    res.json({
      success: true,
      messages: messagesWithUsers
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des messages:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des messages'
    });
  }
});

// @route   POST /api/regions/groups/:id/messages
// @desc    Envoyer un message dans un groupe 
// @access  Authentifié avec permission
router.post('/groups/:id/messages', upload.single('media'), async (req, res) => {
  try {
    const group = await RegionGroup.findByPk(req.params.id);
    if (!group) {
      return res.status(404).json({
        success: false,
        message: 'Groupe non trouvé'
      });
    }
    
    const numeroH = req.user.numeroH;
    const { content, messageType = 'text', category = 'information' } = req.body;
    
    // Vérifier si l'utilisateur est admin ou créateur du groupe
    const isAdmin = req.user.role === 'admin' || req.user.role === 'super-admin';
    const isCreator = group.createdBy === numeroH;
    
    // Vérifier si l'utilisateur est membre du groupe
    // Copie : modifier le tableau en place n'est jamais enregistré
    const members = [...(group.members || [])];
    const isMember = members.includes(numeroH);
    
    // Permettre à tous les membres de publier, ou vérifier la permission
    if (!isAdmin && !isCreator && !isMember) {
      // Si pas membre, vérifier la permission
      const hasPermission = await RegionMessagePermission.checkPermission(req.params.id, numeroH);
      if (!hasPermission) {
        // Ajouter automatiquement l'utilisateur au groupe
        members.push(numeroH);
        await group.update({ members });
      }
    } else if (!isMember) {
      // Ajouter automatiquement l'utilisateur au groupe
      members.push(numeroH);
      await group.update({ members });
    }
    
    // Validation
    if (messageType !== 'text' && !req.file) {
      return res.status(400).json({
        success: false,
        message: 'Un fichier média est requis pour ce type de message'
      });
    }
    
    if (messageType === 'text' && !content?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Le contenu du message est requis'
      });
    }
    
    let mediaUrl = null;
    if (req.file) {
      mediaUrl = req.file.mimetype.startsWith('image/')
        ? await uploadToImageKit(req.file.buffer, req.file.originalname, 'regions')
        : await uploadToR2(req.file.buffer, req.file.originalname, req.file.mimetype, 'regions');
      uploadToIDrive(req.file.buffer, req.file.originalname, req.file.mimetype, 'regions').catch(() => {});
    }
    
    // Extraire les hashtags du contenu
    const hashtags = extractHashtags(content || '');
    
    const message = await RegionMessage.create({
      groupId: req.params.id,
      numeroH,
      messageType,
      category,
      content: content || '',
      mediaUrl,
      hashtags
    });
    
    const user = await User.findOne({ where: { numero_h: numeroH } });
    
    res.status(201).json({
      success: true,
      message: {
        ...message.toJSON(),
        authorName: user ? `${user.prenom || ''} ${user.nomFamille || ''}`.trim() : 'Utilisateur inconnu'
      }
    });
  } catch (error) {
    console.error('Erreur lors de l\'envoi du message:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de l\'envoi du message'
    });
  }
});

// @route   GET /api/regions/groups/:id/permissions
// @desc    Récupérer les permissions d'un groupe
// @access  Authentifié (admin ou créateur)
router.get('/groups/:id/permissions', async (req, res) => {
  try {
    const group = await RegionGroup.findByPk(req.params.id);
    if (!group) {
      return res.status(404).json({
        success: false,
        message: 'Groupe non trouvé'
      });
    }
    
    const numeroH = req.user.numeroH;
    const isAdmin = req.user.role === 'admin' || req.user.role === 'super-admin';
    const isCreator = group.createdBy === numeroH;
    
    if (!isAdmin && !isCreator) {
      return res.status(403).json({
        success: false,
        message: 'Vous n\'avez pas la permission de voir les permissions'
      });
    }
    
    const permissions = await RegionMessagePermission.getGroupPermissions(req.params.id);
    
    // Récupérer les informations des utilisateurs
    const permissionsWithUsers = await Promise.all(permissions.map(async (perm) => {
      const user = await lirePersonne(perm.numeroH, ['numeroH', 'prenom', 'nomFamille']);
      return {
        ...perm.toJSON(),
        userName: user ? `${user.prenom || ''} ${user.nomFamille || ''}`.trim() : 'Utilisateur inconnu',
        numeroH: perm.numeroH
      };
    }));
    
    res.json({
      success: true,
      permissions: permissionsWithUsers
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des permissions:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des permissions'
    });
  }
});

// @route   POST /api/regions/groups/:id/permissions
// @desc    Accorder une permission à un utilisateur
// @access  Authentifié (admin ou créateur)
router.post('/groups/:id/permissions', async (req, res) => {
  try {
    const group = await RegionGroup.findByPk(req.params.id);
    if (!group) {
      return res.status(404).json({
        success: false,
        message: 'Groupe non trouvé'
      });
    }
    
    const numeroH = req.user.numeroH;
    const isAdmin = req.user.role === 'admin' || req.user.role === 'super-admin';
    const isCreator = group.createdBy === numeroH;
    
    if (!isAdmin && !isCreator) {
      return res.status(403).json({
        success: false,
        message: 'Vous n\'avez pas la permission d\'accorder des permissions'
      });
    }
    
    const { targetNumeroH } = req.body;
    if (!targetNumeroH) {
      return res.status(400).json({
        success: false,
        message: 'Le NumeroH de l\'utilisateur est requis'
      });
    }
    
    const permission = await RegionMessagePermission.grantPermission(
      req.params.id,
      targetNumeroH,
      numeroH
    );
    
    res.status(201).json({
      success: true,
      permission,
      message: 'Permission accordée avec succès'
    });
  } catch (error) {
    console.error('Erreur lors de l\'attribution de la permission:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de l\'attribution de la permission'
    });
  }
});

// @route   DELETE /api/regions/groups/:id/permissions/:numeroH
// @desc    Révoquer une permission
// @access  Authentifié (admin ou créateur)
router.delete('/groups/:id/permissions/:numeroH', async (req, res) => {
  try {
    const group = await RegionGroup.findByPk(req.params.id);
    if (!group) {
      return res.status(404).json({
        success: false,
        message: 'Groupe non trouvé'
      });
    }
    
    const numeroH = req.user.numeroH;
    const isAdmin = req.user.role === 'admin' || req.user.role === 'super-admin';
    const isCreator = group.createdBy === numeroH;
    
    if (!isAdmin && !isCreator) {
      return res.status(403).json({
        success: false,
        message: 'Vous n\'avez pas la permission de révoquer des permissions'
      });
    }
    
    await RegionMessagePermission.revokePermission(req.params.id, req.params.numeroH);
    
    res.json({
      success: true,
      message: 'Permission révoquée avec succès'
    });
  } catch (error) {
    console.error('Erreur lors de la révocation de la permission:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la révocation de la permission'
    });
  }
});

// @route   GET /api/regions/groups/:id/check-permission
// @desc    Vérifier si l'utilisateur a la permission d'envoyer des messages
// @access  Authentifié
router.get('/groups/:id/check-permission', async (req, res) => {
  try {
    const group = await RegionGroup.findByPk(req.params.id);
    if (!group) {
      return res.status(404).json({
        success: false,
        message: 'Groupe non trouvé'
      });
    }
    
    const numeroH = req.user.numeroH;
    const isAdmin = req.user.role === 'admin' || req.user.role === 'super-admin';
    const isCreator = group.createdBy === numeroH;
    
    let hasPermission = false;
    if (isAdmin || isCreator) {
      hasPermission = true;
    } else {
      hasPermission = await RegionMessagePermission.checkPermission(req.params.id, numeroH);
    }
    
    res.json({
      success: true,
      hasPermission,
      isAdmin,
      isCreator
    });
  } catch (error) {
    console.error('Erreur lors de la vérification de la permission:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la vérification de la permission'
    });
  }
});

// ─── Événements et annonces des régions ───────────────────────────────────────
// Enregistrés en base (jamais seulement dans le téléphone).
let regionPostsReady = null;
function ensureRegionPostsTable() {
  if (!regionPostsReady) {
    regionPostsReady = sequelize.query(`
      CREATE TABLE IF NOT EXISTS "region_posts" (
        "id"          SERIAL        PRIMARY KEY,
        "region"      VARCHAR(100)  NOT NULL,
        "type"        VARCHAR(20)   NOT NULL CHECK (type IN ('event','announcement')),
        "title"       VARCHAR(255)  NOT NULL,
        "content"     TEXT          DEFAULT '',
        "date"        VARCHAR(50),
        "details"     JSONB         DEFAULT '{}'::jsonb,
        "author"      VARCHAR(50)   NOT NULL,
        "created_at"  TIMESTAMPTZ   DEFAULT NOW()
      )
    `).catch((err) => {
      regionPostsReady = null;
      throw err;
    });
  }
  return regionPostsReady;
}

const REGION_POST_TYPES = { events: 'event', announcements: 'announcement' };

// @route   GET /api/regions/:region/events|announcements
// @desc    Lister les événements ou annonces d'une région
// @access  Authentifié
router.get('/:region/:kind(events|announcements)', async (req, res) => {
  try {
    await ensureRegionPostsTable();
    const [rows] = await sequelize.query(`
      SELECT p.id, p.region, p.type, p.title, p.content, p.date, p.details, p.author, p.created_at,
             TRIM(CONCAT(u.prenom, ' ', u.nom_famille)) AS auteur_nom
      FROM region_posts p LEFT JOIN users u ON u.numero_h = p.author
      WHERE p.region = :region AND p.type = :type
      ORDER BY p.created_at DESC LIMIT 100
    `, { replacements: { region: req.params.region, type: REGION_POST_TYPES[req.params.kind] } });
    res.json({ success: true, items: rows });
  } catch (error) {
    console.error('Erreur lors de la récupération des publications de région:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur lors de la récupération' });
  }
});

// @route   POST /api/regions/:region/events|announcements
// @desc    Créer un événement ou une annonce dans une région
// @access  Authentifié
router.post('/:region/:kind(events|announcements)', async (req, res) => {
  try {
    const type = REGION_POST_TYPES[req.params.kind];
    const { title, description, content, date, ...rest } = req.body || {};
    const titre = typeof title === 'string' ? title.trim() : '';
    if (!titre) {
      return res.status(400).json({ success: false, message: 'Le titre est obligatoire' });
    }
    // Champs complémentaires (heure, lieu, priorité, catégorie…) gardés tels quels
    delete rest.createdBy;
    delete rest.region;

    await ensureRegionPostsTable();
    const [[row]] = await sequelize.query(`
      INSERT INTO region_posts (region, type, title, content, date, details, author, created_at)
      VALUES (:region, :type, :title, :content, :date, CAST(:details AS JSONB), :author, NOW())
      RETURNING id, region, type, title, content, date, details, author, created_at
    `, {
      replacements: {
        region: req.params.region,
        type,
        title: titre.slice(0, 255),
        content: String(content ?? description ?? ''),
        date: date ? String(date).slice(0, 50) : null,
        details: JSON.stringify(rest),
        author: req.user.numeroH
      }
    });

    res.status(201).json({
      success: true,
      item: row,
      message: type === 'event' ? 'Événement créé avec succès' : 'Annonce créée avec succès'
    });
  } catch (error) {
    console.error('Erreur lors de la création de la publication de région:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur lors de la création' });
  }
});

export default router;








