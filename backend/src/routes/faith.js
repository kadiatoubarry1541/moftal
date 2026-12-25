import express from 'express';
import { Op } from 'sequelize';
import FaithContent from '../models/FaithContent.js';
import FaithCommunity from '../models/FaithCommunity.js';
import HolyBook from '../models/HolyBook.js';
import { authenticate } from '../middleware/auth.js';
import upload from '../middleware/upload.js';
import { uneSeuleFois } from '../utils/uneSeuleFois.js';
import { urlDurable } from '../services/stockageDurable.js';

const router = express.Router();

// Toutes les routes nécessitent l'authentification
router.use(authenticate);

// ========== CONTENU DE FOI ==========

// ========== RÉFLÉCHISSONS (page /reflechissons) ==========
// Les réflexions sont des contenus de foi marqués « reflechissons » : même table,
// rien de nouveau à créer en base.
const ESPACE_REFLEXIONS = 'reflechissons';
// « J'aime » et « Sauvegarder » : une ligne par personne et par réflexion
const preparerReactions = () => uneSeuleFois('reflexions_reactions', () => FaithContent.sequelize.query(
  `CREATE TABLE IF NOT EXISTS reflexions_reactions (
     reflexion_id VARCHAR(64) NOT NULL, numero_h VARCHAR(255) NOT NULL, genre VARCHAR(12) NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (reflexion_id, genre, numero_h))`));
const REACTIONS = { like: 'like', sauvegarde: 'sauvegarde' };

const enReflexion = (c) => {
  const contenu = c.content || {};
  return {
    id: c.id,
    title: c.title,
    description: c.description || '',
    type: c.type,
    content: { text: contenu.text, videoUrl: contenu.videoUrl, audioUrl: contenu.audioUrl, transcript: contenu.transcript },
    religion: c.religion,
    category: c.category,
    isActive: c.isActive,
    createdBy: c.createdBy,
    createdAt: c.createdAt || c.created_at,
    tags: Array.isArray(contenu.tags) ? contenu.tags : [],
  };
};

// @route   GET /api/faith/reflections
router.get('/reflections', async (req, res) => {
  try {
    const rows = await FaithContent.findAll({
      where: { isActive: true, [Op.and]: [FaithContent.sequelize.literal(`content->>'espace' = '${ESPACE_REFLEXIONS}'`)] },
      order: [['created_at', 'DESC']],
      limit: 500,
    });
    await preparerReactions();
    const ids = rows.map((r) => String(r.id));
    const comptes = ids.length ? await FaithContent.sequelize.query(
      `SELECT reflexion_id, COUNT(*) FILTER (WHERE genre = 'like')::int AS likes,
              BOOL_OR(genre = 'like' AND numero_h = :moi) AS aime,
              BOOL_OR(genre = 'sauvegarde' AND numero_h = :moi) AS sauvegarde
       FROM reflexions_reactions WHERE reflexion_id IN (:ids) GROUP BY reflexion_id`,
      { replacements: { ids, moi: req.user.numeroH }, type: 'SELECT' }) : [];
    const parId = new Map(comptes.map((c) => [c.reflexion_id, c]));
    res.json({ success: true, reflections: rows.map((r) => {
      const c = parId.get(String(r.id));
      return { ...enReflexion(r), likes: c?.likes || 0, aime: !!c?.aime, sauvegarde: !!c?.sauvegarde };
    }) });
  } catch (error) {
    console.error('faith/reflections GET:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   POST /api/faith/reflections — l'auteur est toujours la personne connectée
router.post('/reflections', async (req, res) => {
  try {
    const { title, description, type, content, category, religion, tags } = req.body || {};
    const titre = String(title || '').trim().slice(0, 255);
    const texte = String(content || '').trim();
    const genre = ['message', 'video', 'audio'].includes(type) ? type : 'message';
    if (!titre || !texte) return res.status(400).json({ success: false, message: 'Titre et contenu requis.' });
    if (genre !== 'message' && !/^https?:\/\/\S+$/i.test(texte)) {
      return res.status(400).json({ success: false, message: "L'adresse de la vidéo ou de l'audio doit commencer par https://." });
    }
    const contenu = { espace: ESPACE_REFLEXIONS, tags: (Array.isArray(tags) ? tags : []).map(String).map(t => t.trim()).filter(Boolean).slice(0, 20) };
    if (genre === 'video') contenu.videoUrl = texte;
    else if (genre === 'audio') contenu.audioUrl = texte;
    else contenu.text = texte.slice(0, 20000);
    const c = await FaithContent.create({
      title: titre,
      description: String(description || '').slice(0, 5000),
      type: genre,
      content: contenu,
      category: String(category || 'reflexion').slice(0, 50),
      religion: String(religion || req.user.religion || 'Islam').slice(0, 50),
      createdBy: req.user.numeroH,
    });
    res.status(201).json({ success: true, reflection: enReflexion(c) });
  } catch (error) {
    console.error('faith/reflections POST:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});


// @route   PUT /api/faith/reflections/:id/:genre — { actif } : genre « like » ou « sauvegarde »
router.put('/reflections/:id/:genre', async (req, res) => {
  try {
    const genre = Object.hasOwn(REACTIONS, req.params.genre) ? REACTIONS[req.params.genre] : null;
    if (!genre) return res.status(404).json({ success: false, message: 'Action inconnue.' });
    const c = await FaithContent.findByPk(req.params.id);
    if (!c || !c.isActive || c.content?.espace !== ESPACE_REFLEXIONS) {
      return res.status(404).json({ success: false, message: "Cette réflexion n'existe plus." });
    }
    await preparerReactions();
    const replacements = { id: String(c.id), moi: req.user.numeroH, genre };
    await FaithContent.sequelize.query(
      req.body?.actif === false
        ? 'DELETE FROM reflexions_reactions WHERE reflexion_id = :id AND numero_h = :moi AND genre = :genre'
        : 'INSERT INTO reflexions_reactions (reflexion_id, numero_h, genre) VALUES (:id, :moi, :genre) ON CONFLICT DO NOTHING',
      { replacements });
    res.json({ success: true, actif: req.body?.actif !== false });
  } catch (error) {
    console.error('faith/reflections réaction:', error);
    res.status(500).json({ success: false, message: "Votre choix n'a pas été enregistré. Réessayez." });
  }
});

// @route   GET /api/faith/content
// @desc    Récupérer le contenu de foi
// @access  Authentifié
router.get('/content', async (req, res) => {
  try {
    const { religion, category, type } = req.query;
    
    const where = { isActive: true };
    if (religion) {
      where.religion = religion;
    }
    if (category) {
      where.category = category;
    }
    if (type) {
      where.type = type;
    }
    
    const content = await FaithContent.findAll({
      where,
      order: [['created_at', 'DESC']]
    });
    
    res.json({
      success: true,
      content
    });
  } catch (error) {
    console.error('Erreur lors de la récupération du contenu:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération du contenu'
    });
  }
});

// @route   POST /api/faith/content
// @desc    Créer du contenu de foi
// @access  Authentifié
router.post('/content', async (req, res) => {
  try {
    const { title, description, type, content, category, religion } = req.body;
    if (!String(title || '').trim()) return res.status(400).json({ success: false, message: 'Le titre est obligatoire.' });
    if (!String(type || '').trim()) return res.status(400).json({ success: false, message: 'Le type est obligatoire.' });
    if (!String(category || '').trim()) return res.status(400).json({ success: false, message: 'La catégorie est obligatoire.' });
    if (!String(religion || '').trim()) return res.status(400).json({ success: false, message: 'La religion est obligatoire.' });
    
    const faithContent = await FaithContent.create({
      title,
      description,
      type,
      content,
      category,
      religion,
      // Toujours au nom de la personne connectée (jamais un auteur choisi par le téléphone)
      createdBy: req.user.numeroH
    });
    
    res.status(201).json({
      success: true,
      content: faithContent,
      message: 'Contenu créé avec succès'
    });
  } catch (error) {
    console.error('Erreur lors de la création du contenu:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la création du contenu'
    });
  }
});

// ========== RÉFLÉCHISSONS (page /reflechissons) ==========
// Les réflexions sont le contenu de foi publié par les membres.
// ========== COMMUNAUTÉS DE FOI ==========

// @route   GET /api/faith/communities
// @desc    Récupérer les communautés de foi
// @access  Authentifié
router.get('/communities', async (req, res) => {
  try {
    const { religion } = req.query;
    
    const where = { isActive: true };
    if (religion) {
      where.religion = religion;
    }
    
    const communities = await FaithCommunity.findAll({
      where,
      order: [['created_at', 'DESC']]
    });
    
    res.json({
      success: true,
      communities
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des communautés:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des communautés'
    });
  }
});

// @route   POST /api/faith/communities
// @desc    Créer une communauté de foi
// @access  Authentifié
router.post('/communities', async (req, res) => {
  try {
    const { name, description, religion } = req.body;
    if (!String(name || '').trim()) return res.status(400).json({ success: false, message: 'Le nom de la communauté est obligatoire.' });
    if (!String(religion || '').trim()) return res.status(400).json({ success: false, message: 'La religion est obligatoire.' });
    
    const community = await FaithCommunity.create({
      name,
      description,
      religion,
      members: [req.user.numeroH],
      posts: [],
      createdBy: req.user.numeroH
    });
    
    res.status(201).json({
      success: true,
      community,
      message: 'Communauté créée avec succès'
    });
  } catch (error) {
    console.error('Erreur lors de la création de la communauté:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la création de la communauté'
    });
  }
});

// @route   POST /api/faith/communities/:id/join
// @desc    Rejoindre une communauté de foi
// @access  Authentisé
router.post('/communities/:id/join', async (req, res) => {
  try {
    // On rejoint toujours en son propre nom (jamais un NuméroH envoyé par le navigateur)
    const numeroH = req.user.numeroH;
    const community = await FaithCommunity.findByPk(req.params.id);
    
    if (!community) {
      return res.status(404).json({
        success: false,
        message: 'Communauté non trouvée'
      });
    }
    
    // Copie : modifier le tableau en place n'est jamais enregistré
    const members = [...(community.members || [])];
    if (!members.includes(numeroH)) {
      members.push(numeroH);
      await community.update({ members });
    }
    
    res.json({
      success: true,
      message: 'Vous avez rejoint la communauté avec succès'
    });
  } catch (error) {
    console.error('Erreur lors de l\'adhésion à la communauté:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de l\'adhésion à la communauté'
    });
  }
});

// @route   POST /api/faith/communities/:id/posts
// @desc    Créer un post dans une communauté de foi
// @access  Authentisé
router.post('/communities/:id/posts', async (req, res) => {
  try {
    const { content, type, authorName } = req.body;
    const community = await FaithCommunity.findByPk(req.params.id);
    
    if (!community) {
      return res.status(404).json({
        success: false,
        message: 'Communauté non trouvée'
      });
    }
    
    // Copie : modifier le tableau en place n'est jamais enregistré
    const posts = [...(community.posts || [])];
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
    await community.update({ posts });
    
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

// ========== LIVRES SAINTS ==========

// @route   GET /api/faith/books
// @desc    Récupérer les livres saints
// @access  Authentisé
// Colonnes ajoutées aux livres (auteur, langue, catégorie, PDF) : créées une fois
let colonnesLivres = null;
const preparerLivres = () => (colonnesLivres ||= HolyBook.sequelize.query(`
  ALTER TABLE holy_books ADD COLUMN IF NOT EXISTS author VARCHAR(255);
  ALTER TABLE holy_books ADD COLUMN IF NOT EXISTS language VARCHAR(255);
  ALTER TABLE holy_books ADD COLUMN IF NOT EXISTS category VARCHAR(255);
  ALTER TABLE holy_books ADD COLUMN IF NOT EXISTS pdf_url TEXT;
`).catch((e) => { colonnesLivres = null; throw e; }));

// @route   POST /api/faith/books — publier un livre ou un PDF (au nom de la personne connectée)
router.post('/books', upload.single('pdf'), async (req, res) => {
  try {
    await preparerLivres();
    const titre = String(req.body?.title || '').trim().slice(0, 255);
    if (!titre) return res.status(400).json({ success: false, message: 'Le titre est obligatoire.' });
    const categorie = String(req.body?.category || 'Islam').trim().slice(0, 100);
    const pdfUrl = req.file ? await urlDurable(req.file, 'livres') : null;
    const livre = await HolyBook.create({
      title: titre,
      description: String(req.body?.description || '').slice(0, 5000),
      author: String(req.body?.author || '').trim().slice(0, 255) || null,
      language: String(req.body?.language || '').trim().slice(0, 100) || null,
      category: categorie,
      religion: categorie,
      pdfUrl,
      chapters: [],
      createdBy: req.user.numeroH,
    });
    res.status(201).json({ success: true, book: livre });
  } catch (error) {
    console.error('faith/books POST:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

router.get('/books', async (req, res) => {
  try {
    const { religion } = req.query;
    
    const where = { isActive: true };
    if (religion) {
      where.religion = religion;
    }
    
    await preparerLivres();
    const books = await HolyBook.findAll({
      where,
      order: [['created_at', 'DESC']]
    });
    
    res.json({
      success: true,
      books
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des livres:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des livres'
    });
  }
});

export default router;






















