import express from 'express';
import multer from 'multer';
import { memoireVerifiee } from '../utils/fichierSur.js';
import rateLimit from 'express-rate-limit';
import { adresseVisiteur, validationLimite } from '../utils/cleLimite.js';
import { uploadToR2 } from '../services/r2Storage.js';
import { uploadToImageKit } from '../services/imagekitStorage.js';
import { uploadToIDrive } from '../services/idriveStorage.js';
import { authenticate as verifyToken } from '../middleware/auth.js';

const router = express.Router();

const memStorage = memoireVerifiee();
const upload = multer({
  storage: memStorage,
  limits: { fileSize: 200 * 1024 * 1024 }, // 200MB max (vidéos inscription)
  fileFilter: (req, file, cb) => {
    // Accepter tous les formats vidéo courants (Android: 3gpp/webm, iPhone: quicktime, Desktop: mp4/avi)
    const allowed = /image\/(jpeg|jpg|png|gif|webp)|video\/(mp4|quicktime|x-msvideo|avi|3gpp|3gpp2|webm|x-matroska|ogg|mpeg)|audio\/(wav|mpeg|mp3)|application\/(pdf|msword)/;
    // Certains appareils envoient un mimetype vide ou générique → on accepte par l'extension
    const ext = (file.originalname || '').toLowerCase();
    const extOk = /\.(mp4|mov|avi|3gp|3gpp|webm|mkv|m4v|wmv|flv|ts|mts|ogv)$/.test(ext);
    if (allowed.test(file.mimetype) || extOk) return cb(null, true);
    cb(new Error('Format vidéo non reconnu. Formats acceptés : mp4, mov, 3gp, webm, avi.'));
  },
});

// Rate limit pour les uploads publics (inscription) : 50 uploads/IP/heure
// Envoi sans compte (inscription : une photo + une vidéo) : 10 envois par heure
// au plus (50 envois de 200 Mo permettaient de remplir le stockage)
const registerUploadLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: { success: false, message: 'Trop de tentatives, réessayez dans 1 heure' },
  keyGenerator: (req) => `ip:${adresseVisiteur(req)}`,
  validate: validationLimite,
});

async function handleUpload(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Aucun fichier reçu' });
    }
    const { mimetype, buffer, originalname } = req.file;
    // Dossier : lettres, chiffres et tirets seulement (jamais un chemin choisi librement)
    const demande = String(req.body.folder || '');
    const folder = /^[a-z0-9-]{1,40}$/i.test(demande) ? demande : detectFolder(mimetype);
    let url;
    if (mimetype.startsWith('image/')) {
      url = await uploadToImageKit(buffer, originalname, folder);
      // backup sur IDrive e2
      uploadToIDrive(buffer, originalname, mimetype, folder).catch(() => {});
    } else {
      url = await uploadToR2(buffer, originalname, mimetype, folder);
      // backup sur IDrive e2
      uploadToIDrive(buffer, originalname, mimetype, folder).catch(() => {});
    }
    res.json({ success: true, url });
  } catch (err) {
    console.error('Upload error:', err.message);
    res.status(500).json({ success: false, message: 'Erreur upload: ' + err.message });
  }
}

// POST /api/upload — upload pour utilisateurs connectés
router.post('/', verifyToken, upload.single('file'), handleUpload);

// POST /api/upload/register — upload pour inscription (sans token, limité)
router.post('/register', registerUploadLimit, upload.single('file'), handleUpload);

function detectFolder(mimetype) {
  if (mimetype.startsWith('image/')) return 'photos';
  if (mimetype.startsWith('video/')) return 'videos';
  if (mimetype.startsWith('audio/')) return 'audio';
  return 'documents';
}

export default router;
