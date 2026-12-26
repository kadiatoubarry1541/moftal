import { uneSeuleFois } from '../utils/uneSeuleFois.js';
import express from 'express';
import { Op } from 'sequelize';
import { membresDeMaFamille } from '../utils/familleArbre.js';
import { accesFamilleConjoint } from '../utils/liensFamille.js';
import multer from 'multer';
import { memoireVerifiee } from '../utils/fichierSur.js';
import path from 'path';
import { authenticate } from '../middleware/auth.js';
import User from '../models/User.js';
import FamilyGallery from '../models/FamilyGallery.js';
import FamilyProblemMedia from '../models/FamilyProblemMedia.js';
import { sequelize } from '../config/database.js';
import { OFFRES_GALERIES, coutVideo, genreMedia, resumeOffre, placeDansGalerie, refusOffre } from '../utils/offreGaleries.js';
import { priveDepuisFichier } from '../services/mediasPrives.js';

const router = express.Router();

const ALLOWED_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.avif', '.svg'];
const ALLOWED_VIDEO_EXTENSIONS = ['.mp4', '.webm', '.ogg', '.mov', '.avi'];

// Stockage en mémoire (pas sur disque) → médias privés rangés à part (mediasPrives.js) :
// la ligne ne garde qu'un repère, transformé en lien signé dans les réponses
const upload = multer({
  storage: memoireVerifiee(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 Mo max
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const isImage = file.mimetype.startsWith('image/') && ALLOWED_IMAGE_EXTENSIONS.includes(ext);
    const isVideo = file.mimetype.startsWith('video/') && ALLOWED_VIDEO_EXTENSIONS.includes(ext);
    if (isImage || isVideo) {
      cb(null, true);
    } else {
      cb(new Error('Seuls les fichiers image (jpg, png, gif, webp) et vidéo (mp4, webm, mov) sont autorisés'), false);
    }
  }
});

// Média privé de la famille → repère « prive:<id> » (plus de base64 dans les lignes)
const ranger = (req, usage) => priveDepuisFichier(req.file, { proprietaire: req.user.numeroH, usage });

// Toutes les routes nécessitent l'authentification
router.use(authenticate);

// S'assurer que les colonnes photos de famille existent en TEXT
async function ensureFamilyPhotoColumns() {
  return uneSeuleFois('family:ensureFamilyPhotoColumns', async () => {
  try {
    const q = sequelize.getQueryInterface();
    const desc = await q.describeTable('users');
    const textCols = ['family_photo', 'man_photo', 'wife_photo'];
    for (const col of textCols) {
      if (!desc[col]) {
        await sequelize.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "${col}" TEXT;`);
      } else if (desc[col].type && desc[col].type.toLowerCase().includes('varchar')) {
        await sequelize.query(`ALTER TABLE "users" ALTER COLUMN "${col}" TYPE TEXT;`);
      }
    }
    if (!desc['children_photos']) {
      await sequelize.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "children_photos" TEXT;`);
    }
  } catch (err) {
    console.warn('⚠️ ensureFamilyPhotoColumns:', err.message);
    throw err; // réessayé à la prochaine requête
  }
  }).catch(() => {});
}

// Crée la table family_gallery si elle n'existe pas (dev ET production)
// et s'assure que la colonne url est de type TEXT pour les base64
async function ensureGalleryTable() {
  return uneSeuleFois('family:ensureGalleryTable', async () => {
  try {
    // 1. Créer la table si elle n'existe pas (sans transaction — compatible PostgreSQL)
    await sequelize.query(`
      CREATE TABLE IF NOT EXISTS "family_gallery" (
        "id"                  UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
        "family_name"         VARCHAR(255) NOT NULL,
        "uploader_numero_h"   VARCHAR(255) NOT NULL,
        "uploader_name"       VARCHAR(255) NOT NULL DEFAULT 'Membre',
        "album"               VARCHAR(50)  NOT NULL,
        "url"                 TEXT         NOT NULL,
        "type"                VARCHAR(20)  DEFAULT 'image',
        "created_at"          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        "updated_at"          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    // 2. Index pour les recherches fréquentes
    await sequelize.query(`CREATE INDEX IF NOT EXISTS idx_fg_family_name ON "family_gallery" ("family_name");`).catch(() => {});
    await sequelize.query(`CREATE INDEX IF NOT EXISTS idx_fg_uploader    ON "family_gallery" ("uploader_numero_h");`).catch(() => {});
    await sequelize.query(`CREATE INDEX IF NOT EXISTS idx_fg_album       ON "family_gallery" ("album");`).catch(() => {});
    // 3. Garantir que url est TEXT (migration si ancienne colonne varchar)
    await sequelize.query(`ALTER TABLE "family_gallery" ALTER COLUMN "url" TYPE TEXT;`).catch(() => {});
  } catch (err) {
    console.warn('⚠️ ensureGalleryTable:', err.message);
    throw err; // réessayé à la prochaine requête
  }
  }).catch(() => {});
}

// Crée la table family_problem_media si elle n'existe pas
async function ensureFamilyProblemTable() {
  return uneSeuleFois('family:ensureFamilyProblemTable', async () => {
  try {
    await sequelize.query(`
      CREATE TABLE IF NOT EXISTS "family_problem_media" (
        "id"           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
        "family_name"  VARCHAR(255) NOT NULL,
        "numero_h"     VARCHAR(255) NOT NULL,
        "author_name"  VARCHAR(255) NOT NULL DEFAULT 'Membre',
        "media_type"   VARCHAR(20)  NOT NULL DEFAULT 'video',
        "description"  TEXT,
        "media_url"    TEXT         NOT NULL,
        "created_at"   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        "updated_at"   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);
    await sequelize.query(`CREATE INDEX IF NOT EXISTS idx_fpm_family_name ON "family_problem_media" ("family_name");`).catch(() => {});
    await sequelize.query(`CREATE INDEX IF NOT EXISTS idx_fpm_created_at ON "family_problem_media" ("created_at");`).catch(() => {});
  } catch (err) {
    console.warn('⚠️ ensureFamilyProblemTable:', err.message);
    throw err; // réessayé à la prochaine requête
  }
  }).catch(() => {});
}

// @route   GET /api/family/photos
router.get('/photos', async (req, res) => {
  try {
    await ensureFamilyPhotoColumns();
    const userData = await User.findOne({ where: { numeroH: req.user.numeroH } });
    const raw = userData?.get ? userData.get({ plain: true }) : userData || {};
    let childrenPhotos = [];
    if (raw.childrenPhotos) {
      try {
        childrenPhotos = typeof raw.childrenPhotos === 'string' ? JSON.parse(raw.childrenPhotos) : raw.childrenPhotos;
      } catch (_) {}
      if (!Array.isArray(childrenPhotos)) childrenPhotos = [];
    }
    res.json({ success: true, photos: {
      familyPhoto: raw.familyPhoto || null,
      manPhoto: raw.manPhoto || null,
      wifePhoto: raw.wifePhoto || null,
      childrenPhotos
    }});
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   POST /api/family/photos/family
router.post('/photos/family', upload.single('photo'), async (req, res) => {
  try {
    await ensureFamilyPhotoColumns();
    if (!req.file) return res.status(400).json({ success: false, message: 'Aucun fichier fourni' });
    const dataUrl = await ranger(req, 'photo-famille');
    await User.update({ familyPhoto: dataUrl }, { where: { numeroH: req.user.numeroH } });
    res.json({ success: true, message: 'Photo uploadée avec succès', photoUrl: dataUrl });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   POST /api/family/photos/man
router.post('/photos/man', upload.single('photo'), async (req, res) => {
  try {
    await ensureFamilyPhotoColumns();
    if (!req.file) return res.status(400).json({ success: false, message: 'Aucun fichier fourni' });
    const dataUrl = await ranger(req, 'photo-famille');
    await User.update({ manPhoto: dataUrl }, { where: { numeroH: req.user.numeroH } });
    res.json({ success: true, message: 'Photo uploadée avec succès', photoUrl: dataUrl });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   POST /api/family/photos/wife
router.post('/photos/wife', upload.single('photo'), async (req, res) => {
  try {
    await ensureFamilyPhotoColumns();
    if (!req.file) return res.status(400).json({ success: false, message: 'Aucun fichier fourni' });
    const dataUrl = await ranger(req, 'photo-famille');
    await User.update({ wifePhoto: dataUrl }, { where: { numeroH: req.user.numeroH } });
    res.json({ success: true, message: 'Photo uploadée avec succès', photoUrl: dataUrl });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   POST /api/family/photos/children
router.post('/photos/children', upload.single('photo'), async (req, res) => {
  try {
    await ensureFamilyPhotoColumns();
    if (!req.file) return res.status(400).json({ success: false, message: 'Aucun fichier fourni' });
    const dataUrl = await ranger(req, 'photo-enfant');
    const { childName } = req.body;
    const userData = await User.findOne({ where: { numeroH: req.user.numeroH } });
    let childrenPhotos = [];
    if (userData?.childrenPhotos) {
      try {
        childrenPhotos = typeof userData.childrenPhotos === 'string' ? JSON.parse(userData.childrenPhotos) : userData.childrenPhotos;
      } catch (_) {}
      if (!Array.isArray(childrenPhotos)) childrenPhotos = [];
    }
    childrenPhotos.push({ name: childName || 'Enfant', photoUrl: dataUrl, uploadedAt: new Date().toISOString() });
    await User.update({ childrenPhotos: JSON.stringify(childrenPhotos) }, { where: { numeroH: req.user.numeroH } });
    res.json({ success: true, message: 'Photo uploadée avec succès', photoUrl: dataUrl, childrenPhotos });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   DELETE /api/family/photos/children/:index
router.delete('/photos/children/:index', async (req, res) => {
  try {
    const index = parseInt(req.params.index);
    const userData = await User.findOne({ where: { numeroH: req.user.numeroH } });
    let childrenPhotos = [];
    if (userData?.childrenPhotos) {
      try {
        childrenPhotos = typeof userData.childrenPhotos === 'string' ? JSON.parse(userData.childrenPhotos) : userData.childrenPhotos;
      } catch (_) {}
      if (!Array.isArray(childrenPhotos)) childrenPhotos = [];
    }
    if (index < 0 || index >= childrenPhotos.length) {
      return res.status(400).json({ success: false, message: 'Index invalide' });
    }
    childrenPhotos.splice(index, 1);
    await User.update({ childrenPhotos: JSON.stringify(childrenPhotos) }, { where: { numeroH: req.user.numeroH } });
    res.json({ success: true, message: 'Photo supprimée', childrenPhotos });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GALERIE PRIVÉE (albums personnels, stockée dans user.galleryAlbums)
// Conservée pour compatibilité ascendante — la galerie principale utilise
// la galerie partagée ci-dessous.
// ─────────────────────────────────────────────────────────────────────────────

const VALID_ALBUMS = ['bapteme', 'mariage', 'deces', 'rencontre'];

function parseAlbums(raw) {
  try { return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}

async function ensureGalleryColumn() {
  return uneSeuleFois('family:ensureGalleryColumn', async () => {
  try {
    const q = sequelize.getQueryInterface();
    const desc = await q.describeTable('users');
    if (!desc.gallery_albums) {
      await sequelize.query('ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "gallery_albums" TEXT;');
    }
  } catch (err) {
    console.warn('⚠️ ensureGalleryColumn:', err.message);
    throw err; // réessayé à la prochaine requête
  }
  }).catch(() => {});
}

// GET /api/family/gallery → retourne les albums privés de l'utilisateur
router.get('/gallery', async (req, res) => {
  try {
    await ensureGalleryColumn();
    const userData = await User.findOne({ where: { numeroH: req.user.numeroH } });
    const albums = parseAlbums(userData?.galleryAlbums);
    for (const key of VALID_ALBUMS) { if (!albums[key]) albums[key] = []; }
    res.json({ success: true, albums });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/family/gallery/:album → ajouter dans galerie privée
router.post('/gallery/:album', upload.single('media'), async (req, res) => {
  try {
    await ensureGalleryColumn();
    const { album } = req.params;
    if (!VALID_ALBUMS.includes(album)) return res.status(400).json({ success: false, message: 'Album invalide' });
    if (!req.file) return res.status(400).json({ success: false, message: 'Aucun fichier fourni' });
    const dataUrl = await ranger(req, 'galerie-privee');
    const isVideo = req.file.mimetype.startsWith('video/');
    const userData = await User.findOne({ where: { numeroH: req.user.numeroH } });
    const albums = parseAlbums(userData?.galleryAlbums);
    if (!albums[album]) albums[album] = [];
    albums[album].unshift({ url: dataUrl, type: isVideo ? 'video' : 'image', uploadedAt: new Date().toISOString() });
    await User.update({ galleryAlbums: JSON.stringify(albums) }, { where: { numeroH: req.user.numeroH } });
    res.json({ success: true, albums });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// DELETE /api/family/gallery/:album/:index
router.delete('/gallery/:album/:index', async (req, res) => {
  try {
    const { album } = req.params;
    const index = parseInt(req.params.index);
    if (!VALID_ALBUMS.includes(album)) return res.status(400).json({ success: false, message: 'Album invalide' });
    const userData = await User.findOne({ where: { numeroH: req.user.numeroH } });
    const albums = parseAlbums(userData?.galleryAlbums);
    if (!albums[album] || index < 0 || index >= albums[album].length) {
      return res.status(400).json({ success: false, message: 'Média introuvable' });
    }
    albums[album].splice(index, 1);
    await User.update({ galleryAlbums: JSON.stringify(albums) }, { where: { numeroH: req.user.numeroH } });
    res.json({ success: true, albums });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// MÉDIAS POUR PROBLÈMES DE LA FAMILLE (santé, situations graves)
// Visibles uniquement par les membres des mêmes arbres familiaux
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/family/problems/media
router.get('/problems/media', async (req, res) => {
  try {
    await ensureFamilyProblemTable();
    const userData = await User.findOne({ where: { numeroH: req.user.numeroH } });
    const familyName = userData?.nomFamille;
    if (!familyName) {
      return res.json({ success: true, items: [] });
    }

    // Seulement ce que les membres de SES arbres familiaux ont publié (jamais les homonymes)
    const items = await FamilyProblemMedia.findAll({
      where: { familyName, numeroH: { [Op.in]: [...await membresDeMaFamille(req.user.numeroH)] } },
      order: [['created_at', 'DESC']]
    });

    res.json({ success: true, items });
  } catch (error) {
    console.error('Erreur chargement médias problèmes famille:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// POST /api/family/problems/media
router.post('/problems/media', upload.single('media'), async (req, res) => {
  try {
    await ensureFamilyProblemTable();
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Aucun fichier fourni' });
    }

    const userData = await User.findOne({ where: { numeroH: req.user.numeroH } });
    const familyName = userData?.nomFamille;
    if (!familyName) {
      return res.status(400).json({ success: false, message: 'Vous devez avoir un nom de famille pour publier ici.' });
    }

    const dataUrl = await ranger(req, 'probleme-famille');
    const isVideo = req.file.mimetype.startsWith('video/');
    const description = (req.body.description || '').toString().slice(0, 500);
    const authorName = [userData.prenom, userData.nomFamille].filter(Boolean).join(' ') || 'Membre';

    const item = await FamilyProblemMedia.create({
      familyName,
      numeroH: req.user.numeroH,
      authorName,
      mediaType: isVideo ? 'video' : 'image',
      description,
      mediaUrl: dataUrl
    });

    res.json({ success: true, item });
  } catch (error) {
    console.error('Erreur ajout média problème famille:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GALERIE PARTAGÉE — visible par les membres des mêmes arbres familiaux
// Médias privés rangés à part, servis par liens signés
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/family/shared-gallery
router.get('/shared-gallery', async (req, res) => {
  try {
    await ensureGalleryTable();
    // La galerie suit l'arbre, pas le nom de famille : ce que les membres de SON
    // arbre ont partagé (jamais les homonymes sans lien). ?conjoint= : la galerie
    // de la famille de son conjoint, ouverte dès que le couple est confirmé,
    // bloquée une fois séparés.
    let ancre = req.user.numeroH;
    const conjoint = req.query.conjoint ? String(req.query.conjoint) : null;
    if (conjoint && conjoint !== ancre) {
      const { niveau } = await accesFamilleConjoint(ancre, conjoint);
      if (niveau !== 'visite' && niveau !== 'complet') {
        return res.status(403).json({
          success: false,
          message: niveau === 'bloque' ? 'Vous êtes séparés : l\'accès à sa famille est bloqué.' : 'Aucun lien de couple avec cette personne.'
        });
      }
      ancre = conjoint;
    }
    const items = await FamilyGallery.findAll({
      where: { uploaderNumeroH: { [Op.in]: [...await membresDeMaFamille(ancre)] } },
      order: [['created_at', 'DESC']]
    });
    res.json({ success: true, items, lectureSeule: ancre !== req.user.numeroH });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/family/shared-gallery/:album
router.post('/shared-gallery/:album', upload.single('media'), async (req, res) => {
  try {
    await ensureGalleryTable();
    const { album } = req.params;
    if (!VALID_ALBUMS.includes(album)) return res.status(400).json({ success: false, message: 'Album invalide' });
    if (!req.file) return res.status(400).json({ success: false, message: 'Aucun fichier fourni' });
    const userData = await User.findOne({ where: { numeroH: req.user.numeroH } });
    const familyName = userData?.nomFamille;
    if (!familyName) return res.status(400).json({ success: false, message: 'Vous devez avoir un nom de famille pour partager des médias' });
    const isVideoFile = req.file.mimetype.startsWith('video/');

    // Offre famille : 10 photos + 2 vidéos gratuites (ce qui est dans la galerie
    // en ce moment), puis points de la personne qui ajoute
    try {
      const c = await compteFamille(familyName, req.user.numeroH);
      await placeDansGalerie({
        offre: OFFRES_GALERIES.famille, ...c, estVideo: isVideoFile, numeroH: req.user.numeroH,
        cout: isVideoFile ? coutVideo(req.body.videoDuration) : 1
      });
    } catch (quotaErr) {
      if (quotaErr.code === 'QUOTA_EXCEEDED') return refusOffre(res, quotaErr, OFFRES_GALERIES.famille);
      throw quotaErr;
    }

    const dataUrl = await ranger(req, 'galerie-famille');
    const uploaderName = [userData.prenom, userData.nomFamille].filter(Boolean).join(' ') || 'Membre';
    const item = await FamilyGallery.create({
      familyName,
      uploaderNumeroH: req.user.numeroH,
      uploaderName,
      album,
      url: dataUrl,
      type: isVideoFile ? 'video' : 'image'
    });
    res.json({ success: true, item });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// DELETE /api/family/shared-gallery/:id (propriétaire uniquement)
router.delete('/shared-gallery/:id', async (req, res) => {
  try {
    const item = await FamilyGallery.findByPk(req.params.id);
    if (!item) return res.status(404).json({ success: false, message: 'Média introuvable' });
    if (item.uploaderNumeroH !== req.user.numeroH) {
      return res.status(403).json({ success: false, message: 'Non autorisé' });
    }
    await item.destroy();
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Photos et vidéos de la galerie famille en ce moment
// (seulement ce que voit la personne : les membres de SES arbres, jamais les homonymes)
async function compteFamille(_familyName, numeroH) {
  const items = await FamilyGallery.findAll({
    // Comme la galerie : les membres de son arbre, quel que soit leur nom
    where: { uploaderNumeroH: { [Op.in]: [...await membresDeMaFamille(numeroH)] } },
    attributes: ['type', 'url']
  });
  let photos = 0, videos = 0;
  for (const it of items) (genreMedia({ type: it.type, mediaUrl: it.url }) === 'video' ? videos++ : photos++);
  return { photos, videos };
}

// GET /api/family/shared-gallery/offre → offre gratuite de la galerie famille
router.get('/shared-gallery/offre', async (req, res) => {
  try {
    await ensureGalleryTable();
    const userData = await User.findOne({ where: { numeroH: req.user.numeroH } });
    const c = userData?.nomFamille ? await compteFamille(userData.nomFamille, req.user.numeroH) : { photos: 0, videos: 0 };
    res.json({ success: true, offre: resumeOffre(OFFRES_GALERIES.famille, c.photos, c.videos) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// PUT /api/family/shared-gallery/:id → remplacer un de ses médias (sa place gratuite est gardée)
router.put('/shared-gallery/:id', upload.single('media'), async (req, res) => {
  try {
    const item = await FamilyGallery.findByPk(req.params.id);
    if (!item) return res.status(404).json({ success: false, message: 'Média introuvable' });
    if (item.uploaderNumeroH !== req.user.numeroH) return res.status(403).json({ success: false, message: 'Non autorisé' });
    if (!req.file) return res.status(400).json({ success: false, message: 'Aucun fichier fourni' });
    const estVideo = req.file.mimetype.startsWith('video/');
    const avantVideo = genreMedia({ type: item.type, mediaUrl: item.url }) === 'video';
    if (estVideo !== avantVideo) {
      // Une photo remplacée par une vidéo (ou l'inverse) : la nouvelle doit avoir sa place
      const c = await compteFamille(item.familyName, req.user.numeroH);
      if (avantVideo) c.videos--; else c.photos--;
      try {
        await placeDansGalerie({
          offre: OFFRES_GALERIES.famille, ...c, estVideo, numeroH: req.user.numeroH,
          cout: estVideo ? coutVideo(req.body.videoDuration) : 1
        });
      } catch (e) {
        if (e.code === 'QUOTA_EXCEEDED') return refusOffre(res, e, OFFRES_GALERIES.famille);
        throw e;
      }
    }
    item.url = await ranger(req, 'galerie-famille');
    item.type = estVideo ? 'video' : 'image';
    await item.save();
    res.json({ success: true, item });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GALERIE PERSONNELLE — visible uniquement par son propriétaire
// (dans le Noyau, sur la carte « Moi »). Offre : 3 photos + 1 vidéo gratuites.
// ─────────────────────────────────────────────────────────────────────────────

async function ensureGaleriePersonnelle() {
  return uneSeuleFois('family:ensureGaleriePersonnelle', async () => {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS "galerie_personnelle" (
      "id"          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
      "numero_h"    VARCHAR(255) NOT NULL,
      "url"         TEXT         NOT NULL,
      "type"        VARCHAR(20)  NOT NULL DEFAULT 'image',
      "created_at"  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
      "updated_at"  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
    );
  `);
  await sequelize.query(`CREATE INDEX IF NOT EXISTS idx_gp_numero_h ON "galerie_personnelle" ("numero_h");`).catch(() => {});
  });
}

async function lireGaleriePersonnelle(numeroH) {
  const [items] = await sequelize.query(
    `SELECT id, url, type, created_at AS "createdAt", updated_at AS "updatedAt"
     FROM galerie_personnelle WHERE numero_h = :numeroH ORDER BY created_at DESC`,
    { replacements: { numeroH } }
  );
  const videos = items.filter(i => i.type === 'video').length;
  return { items, offre: resumeOffre(OFFRES_GALERIES.personnelle, items.length - videos, videos) };
}

// GET /api/family/personal-gallery
router.get('/personal-gallery', async (req, res) => {
  try {
    await ensureGaleriePersonnelle();
    res.json({ success: true, ...(await lireGaleriePersonnelle(req.user.numeroH)) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/family/personal-gallery
router.post('/personal-gallery', upload.single('media'), async (req, res) => {
  try {
    await ensureGaleriePersonnelle();
    if (!req.file) return res.status(400).json({ success: false, message: 'Aucun fichier fourni' });
    const numeroH = req.user.numeroH;
    const estVideo = req.file.mimetype.startsWith('video/');
    const { offre } = await lireGaleriePersonnelle(numeroH);
    try {
      await placeDansGalerie({
        offre: OFFRES_GALERIES.personnelle, photos: offre.photosUtilisees, videos: offre.videosUtilisees,
        estVideo, numeroH, cout: estVideo ? coutVideo(req.body.videoDuration) : 1
      });
    } catch (e) {
      if (e.code === 'QUOTA_EXCEEDED') return refusOffre(res, e, OFFRES_GALERIES.personnelle);
      throw e;
    }
    const url = await ranger(req, 'galerie-personnelle');
    await sequelize.query(
      `INSERT INTO galerie_personnelle (id, numero_h, url, type) VALUES (gen_random_uuid(), :numeroH, :url, :type)`,
      { replacements: { numeroH, url, type: estVideo ? 'video' : 'image' } }
    );
    res.json({ success: true, ...(await lireGaleriePersonnelle(numeroH)) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// PUT /api/family/personal-gallery/:id → remplacer une photo ou une vidéo
router.put('/personal-gallery/:id', upload.single('media'), async (req, res) => {
  try {
    await ensureGaleriePersonnelle();
    if (!req.file) return res.status(400).json({ success: false, message: 'Aucun fichier fourni' });
    const numeroH = req.user.numeroH;
    const { items, offre } = await lireGaleriePersonnelle(numeroH);
    const item = items.find(i => i.id === req.params.id);
    if (!item) return res.status(404).json({ success: false, message: 'Média introuvable' });
    const estVideo = req.file.mimetype.startsWith('video/');
    if (estVideo !== (item.type === 'video')) {
      try {
        await placeDansGalerie({
          offre: OFFRES_GALERIES.personnelle,
          photos: offre.photosUtilisees - (item.type === 'video' ? 0 : 1),
          videos: offre.videosUtilisees - (item.type === 'video' ? 1 : 0),
          estVideo, numeroH, cout: estVideo ? coutVideo(req.body.videoDuration) : 1
        });
      } catch (e) {
        if (e.code === 'QUOTA_EXCEEDED') return refusOffre(res, e, OFFRES_GALERIES.personnelle);
        throw e;
      }
    }
    const url = await ranger(req, 'galerie-personnelle');
    await sequelize.query(
      `UPDATE galerie_personnelle SET url = :url, type = :type, updated_at = NOW() WHERE id = :id AND numero_h = :numeroH`,
      { replacements: { id: item.id, numeroH, url, type: estVideo ? 'video' : 'image' } }
    );
    res.json({ success: true, ...(await lireGaleriePersonnelle(numeroH)) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// DELETE /api/family/personal-gallery/:id → libère sa place dans l'offre gratuite
router.delete('/personal-gallery/:id', async (req, res) => {
  try {
    await ensureGaleriePersonnelle();
    const [, meta] = await sequelize.query(
      `DELETE FROM galerie_personnelle WHERE id = :id AND numero_h = :numeroH`,
      { replacements: { id: req.params.id, numeroH: req.user.numeroH } }
    );
    if (!(meta?.rowCount ?? meta?.affectedRows ?? 0)) return res.status(404).json({ success: false, message: 'Média introuvable' });
    res.json({ success: true, ...(await lireGaleriePersonnelle(req.user.numeroH)) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
