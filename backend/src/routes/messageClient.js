import express from 'express';
import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { authenticate } from '../middleware/auth.js';
import { enforceGestionAccess } from '../middleware/gestionAccessGuard.js';
import { avecAccesEmployes } from '../utils/accesEmployes.js';
import { trouverPersonne } from '../utils/trouverPersonne.js';
import { estCompteAdmin } from '../utils/compteAdmin.js';
import { notifierNouveauMessage } from '../services/notificationMessages.js';
import Friend from '../models/Friend.js';
import FriendMessage from '../models/FriendMessage.js';
import User from '../models/User.js';
import { ensureFriendMessagesTable } from './friends.js';
import { getIO } from '../socket.js';

/**
 * Message d'un établissement à un client (rappel de rendez-vous, de loyer, de
 * frais…) : il arrive dans la messagerie Moftal, jamais dans une autre
 * application. La discussion reste ouverte : le client répond ou appelle.
 */
const router = express.Router();

const verifierEtablissement = avecAccesEmployes(async (req, res, next) => {
  try {
    const [tenant] = await sequelize.query(
      'SELECT * FROM management_tenants WHERE tenant_code = :code LIMIT 1',
      { replacements: { code: req.params.tenantCode }, type: sequelize.QueryTypes.SELECT }
    );
    if (!tenant || String(tenant.owner_numero_h || '').toLowerCase() !== String(req.userId || '').toLowerCase()) {
      return res.status(403).json({ success: false, message: 'Accès refusé à cet établissement.' });
    }
    req.tenant = tenant;
    return enforceGestionAccess(req, res, next);
  } catch (e) { return res.status(500).json({ success: false, message: e.message }); }
});

const pasDeCompte = (res) => res.status(404).json({
  success: false, code: 'SANS_COMPTE',
  message: "Cette personne n'utilise pas encore Moftal avec ce numéro : le message n'a pas été envoyé. Invitez-la à créer son compte.",
});

// POST /api/message-client/:tenantCode { telephone, message }
router.post('/:tenantCode', authenticate, verifierEtablissement, async (req, res) => {
  try {
    const texte = String(req.body?.message || '').trim();
    const telephone = String(req.body?.telephone || '').trim();
    if (!texte || !telephone) return res.status(400).json({ success: false, message: 'Téléphone et message requis.' });
    if (texte.length > 2000) return res.status(400).json({ success: false, message: 'Message trop long.' });

    // La vraie personne qui écrit : l'employé, pas le propriétaire
    const moi = await User.findByNumeroH(req.employe?.numeroH || req.userId);
    if (!moi || estCompteAdmin(moi)) {
      return res.status(403).json({ success: false, message: "Le compte de l'administration n'écrit pas aux clients : utilisez le compte de l'établissement." });
    }
    const trouve = await trouverPersonne(telephone);
    if (!trouve.personne) return trouve.statut === 404 ? pasDeCompte(res) : res.status(trouve.statut).json({ success: false, message: trouve.erreur });
    const client = await User.findByNumeroH(trouve.personne.numero_h);
    if (!client || estCompteAdmin(client)) return pasDeCompte(res);
    if (client.numeroH === moi.numeroH) return res.status(400).json({ success: false, message: "C'est votre propre numéro." });
    // Compte préparé par un établissement mais jamais ouvert : personne ne lirait le message
    const [etat] = await sequelize.query(
      'SELECT mot_de_passe_a_choisir AS jamais_ouvert FROM users WHERE numero_h = :nh',
      { replacements: { nh: client.numeroH }, type: sequelize.QueryTypes.SELECT }
    ).catch(() => []);
    if (etat?.jamais_ouvert) return pasDeCompte(res);

    let lien = await Friend.findOne({
      where: { userNumeroH: { [Op.in]: [moi.numeroH, client.numeroH] }, friendNumeroH: { [Op.in]: [moi.numeroH, client.numeroH] } },
    });
    if (lien && lien.status !== 'accepted') {
      return res.status(403).json({ success: false, message: 'Vous ne pouvez pas écrire à cette personne.' });
    }
    lien ||= await Friend.create({
      userNumeroH: moi.numeroH, friendNumeroH: client.numeroH, status: 'accepted', origine: 'messagerie', acceptedAt: new Date(),
    });

    await ensureFriendMessagesTable();
    const nom = String(req.tenant.name || '').trim();
    const msg = await FriendMessage.create({
      linkId: lien.id, numeroH: moi.numeroH, messageType: 'text', category: 'information',
      content: nom && !texte.includes(nom) ? `🏢 ${nom}\n${texte}` : texte,
    });
    getIO()?.to(`friend-${lien.id}`).emit('friend-message', { ...msg.toJSON(), authorName: `${moi.prenom || ''} ${moi.nomFamille || ''}`.trim() });
    notifierNouveauMessage({ destinataires: [client.numeroH], expediteur: moi, convKey: `friend:${lien.id}`, message: msg });
    res.status(201).json({ success: true, message: 'Message envoyé dans Moftal.' });
  } catch (e) {
    console.error('Message au client :', e);
    res.status(500).json({ success: false, message: "Le message n'a pas été envoyé. Réessayez." });
  }
});

export default router;
