import express from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { authenticate } from '../middleware/auth.js';
import { cleLimite, validationLimite } from '../utils/cleLimite.js';
import User from '../models/User.js';
import FriendMessage from '../models/FriendMessage.js';
import { ensureFriendMessagesTable } from './friends.js';
import { uploadToImageKit } from '../services/imagekitStorage.js';
import { uploadToR2 } from '../services/r2Storage.js';
import { uploadToIDrive } from '../services/idriveStorage.js';
import { notifierNouveauMessage } from '../services/notificationMessages.js';
import { getIO } from '../socket.js';
import {
  UUID_RE, ensureConversationsPro, lireEtablissement, estJoignable, lireConversation, conversationsProDe,
} from '../services/conversationsPro.js';

/** Écrire à un établissement et lui répondre (voir services/conversationsPro.js). */
const router = express.Router();
router.use(authenticate);

const envoiMedia = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });
const limite = (max) => rateLimit({
  windowMs: 15 * 60 * 1000, max, keyGenerator: cleLimite, validate: validationLimite,
  message: { success: false, message: 'Trop de demandes, réessayez plus tard.' },
});

const IMPAYE = 'Votre abonnement est terminé : réglez-le pour lire vos clients et leur répondre. Leurs messages sont gardés.';
const nomDe = (u) => [u?.prenom, u?.nomFamille].filter(Boolean).join(' ') || 'Client';
const erreur = (res, e) => {
  console.error('Messagerie des professionnels :', e);
  res.status(500).json({ success: false, message: 'Erreur serveur' });
};

/** La discussion demandée, ou null après avoir répondu (refus ou abonnement terminé). */
async function ouvrirOuRefuser(req, res, linkId) {
  const c = await lireConversation(linkId, req.user.numeroH);
  if (!c) { res.status(403).json({ success: false, message: 'Accès refusé.' }); return null; }
  if (c.role === 'pro' && !c.aJour) { res.status(402).json({ success: false, code: 'IMPAYE', message: IMPAYE }); return null; }
  await ensureFriendMessagesTable();
  return c;
}

// POST /api/conversations-pro/ouvrir { professionalAccountId } — toujours la même discussion
router.post('/ouvrir', limite(60), async (req, res) => {
  try {
    const proId = String(req.body?.professionalAccountId || '');
    const etab = UUID_RE.test(proId) ? await lireEtablissement(proId) : null;
    if (!estJoignable(etab?.compte)) return res.status(404).json({ success: false, message: 'Cet établissement ne reçoit pas de messages pour le moment.' });
    const { compte, photo } = etab;
    if (compte.ownerNumeroH === req.user.numeroH) {
      return res.status(400).json({ success: false, message: "C'est votre propre établissement : les messages de vos clients arrivent dans votre bouton Message." });
    }
    // Établissement inscrit sans compte Moftal derrière : personne ne lirait le message
    if (!(await User.findByNumeroH(compte.ownerNumeroH))) {
      return res.status(409).json({ success: false, message: 'Cet établissement n’a pas encore ouvert sa messagerie.' });
    }
    await ensureConversationsPro();
    await sequelize.query(
      `INSERT INTO conversations_pro (professional_account_id, client_numero_h) VALUES (:proId, :moi)
       ON CONFLICT (professional_account_id, client_numero_h) DO NOTHING`,
      { replacements: { proId, moi: req.user.numeroH } }
    );
    const [conv] = await sequelize.query(
      'SELECT id FROM conversations_pro WHERE professional_account_id = :proId AND client_numero_h = :moi',
      { replacements: { proId, moi: req.user.numeroH }, type: 'SELECT' }
    );
    const c = await lireConversation(conv.id, req.user.numeroH);
    res.json({ success: true, linkId: conv.id, nom: compte.name, photo, type: compte.type, numeroH: c.aJour ? compte.ownerNumeroH : null });
  } catch (e) { erreur(res, e); }
});

// GET /api/conversations-pro/list — mes discussions, avec le dernier message
router.get('/list', async (req, res) => {
  try {
    await ensureFriendMessagesTable();
    const moi = req.user.numeroH;
    const lignes = await conversationsProDe(moi);
    if (!lignes.length) return res.json({ success: true, conversations: [] });
    const derniers = await sequelize.query(
      `SELECT DISTINCT ON (link_id) link_id::text AS id, numero_h, message_type, content, created_at
         FROM friend_messages WHERE link_id IN (:ids) ORDER BY link_id, created_at DESC`,
      { replacements: { ids: lignes.map((l) => l.id) }, type: 'SELECT' }
    );
    const dernier = new Map(derniers.map((d) => [d.id, d]));
    const clients = new Map((await User.findAll({
      where: { numeroH: { [Op.in]: lignes.map((l) => l.client) } }, attributes: ['numeroH', 'prenom', 'nomFamille', 'photo'],
    })).map((u) => [u.numeroH, u]));

    const conversations = [];
    for (const l of lignes) {
      const d = dernier.get(l.id);
      if (!d && l.client !== moi) continue; // ouverte par un client qui n'a encore rien écrit
      const c = await lireConversation(l.id, moi);
      if (!c) continue;
      const pro = c.role === 'pro';
      const cache = pro && !c.aJour;
      const client = clients.get(l.client);
      conversations.push({
        id: l.id,
        role: c.role,
        nom: pro ? (cache ? 'Un client' : nomDe(client)) : c.compte.name,
        photo: pro ? (cache ? null : client?.photo || null) : c.photo,
        etablissement: c.compte.name,
        logo: c.photo,
        typeEtablissement: c.compte.type,
        // Pour appeler dans Moftal ; absent si l'abonnement est terminé
        numeroH: !c.aJour || !estJoignable(c.compte) ? null : pro ? l.client : c.compte.ownerNumeroH,
        dernierMessage: d ? { messageType: cache ? 'text' : d.message_type, content: cache ? 'Réglez votre abonnement pour lire ce message.' : d.content, numeroH: d.numero_h, created_at: d.created_at } : null,
      });
    }
    res.json({ success: true, conversations });
  } catch (e) { erreur(res, e); }
});

/** Ce que l'autre voit : l'établissement signe de son nom, jamais de celui de la personne. */
const avecAuteur = (c, client) => (m) => ({ ...m.toJSON(), authorName: m.numeroH === c.client ? nomDe(client) : c.compte.name });

// GET /api/conversations-pro/messages?linkId=
router.get('/messages', async (req, res) => {
  try {
    const c = await ouvrirOuRefuser(req, res, req.query.linkId);
    if (!c) return;
    const client = await User.findByNumeroH(c.client);
    res.json({ success: true, messages: (await FriendMessage.getMessages(c.id)).reverse().map(avecAuteur(c, client)) });
  } catch (e) { erreur(res, e); }
});

async function envoyer(req, res, c, contenu) {
  const moi = req.user;
  const message = await FriendMessage.create({ linkId: c.id, numeroH: moi.numeroH, category: 'information', ...contenu });
  const donnees = avecAuteur(c, moi)(message);
  const versPro = c.role === 'client';
  // Abonnement terminé : le pro sait qu'un client a écrit, sans voir le message
  const cache = versPro && !c.aJour;
  // Chacun sur son salon personnel : le pro impayé ne reçoit jamais le texte en direct
  const io = getIO();
  io?.to(`user-${c.client}`).emit('pro-message', donnees);
  if (c.aJour) io?.to(`user-${c.compte.ownerNumeroH}`).emit('pro-message', donnees);
  notifierNouveauMessage({
    destinataires: [versPro ? c.compte.ownerNumeroH : c.client],
    expediteur: versPro
      ? { numeroH: moi.numeroH, prenom: cache ? 'Un client' : nomDe(moi), photo: cache ? null : moi.photo }
      : { numeroH: moi.numeroH, prenom: c.compte.name, photo: c.photo },
    groupe: versPro ? c.compte.name : undefined,
    convKey: `pro:${c.id}`,
    message: cache ? { messageType: 'text', content: 'Réglez votre abonnement pour lire ce message.' } : message,
  });
  res.status(201).json({ success: true, message: donnees });
}

// POST /api/conversations-pro/messages { linkId, content }
router.post('/messages', limite(300), async (req, res) => {
  try {
    const content = String(req.body?.content || '').trim();
    if (!content) return res.status(400).json({ success: false, message: 'Écrivez votre message.' });
    if (content.length > 4000) return res.status(400).json({ success: false, message: 'Message trop long.' });
    const c = await ouvrirOuRefuser(req, res, req.body.linkId);
    if (!c) return;
    if (!estJoignable(c.compte)) return res.status(403).json({ success: false, message: 'Cet établissement ne reçoit pas de messages pour le moment.' });
    await envoyer(req, res, c, { messageType: 'text', content });
  } catch (e) { erreur(res, e); }
});

// POST /api/conversations-pro/messages/upload — photo, vidéo ou message vocal
router.post('/messages/upload', limite(100), envoiMedia.single('media'), async (req, res) => {
  try {
    const c = await ouvrirOuRefuser(req, res, req.body?.linkId);
    if (!c) return;
    if (!estJoignable(c.compte)) return res.status(403).json({ success: false, message: 'Cet établissement ne reçoit pas de messages pour le moment.' });
    if (!req.file) return res.status(400).json({ success: false, message: 'Aucun fichier reçu.' });
    const { buffer, originalname, mimetype } = req.file;
    const messageType = mimetype.startsWith('video/') ? 'video' : mimetype.startsWith('audio/') ? 'audio' : mimetype.startsWith('image/') ? 'image' : null;
    if (!messageType) return res.status(400).json({ success: false, message: 'Envoyez une photo, une vidéo ou un message vocal.' });
    const mediaUrl = messageType === 'image'
      ? await uploadToImageKit(buffer, originalname, 'friend-messages')
      : await uploadToR2(buffer, originalname, mimetype, 'friend-messages');
    uploadToIDrive(buffer, originalname, mimetype, 'friend-messages').catch(() => {});
    const content = { audio: '🎤 Message vocal', video: '🎬 Vidéo', image: '📷 Photo' }[messageType];
    await envoyer(req, res, c, { messageType, content, mediaUrl });
  } catch (e) { erreur(res, e); }
});

export default router;
