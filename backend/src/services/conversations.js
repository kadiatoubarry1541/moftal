// Écrire à quelqu'un : une seule règle, partout sur Moftal. La famille et les
// voisins s'écrivent directement (le lien existe déjà, jamais de demande d'ami) ;
// les amis après acceptation ; les personnes de même activité aussi.
import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import Friend from '../models/Friend.js';
import FriendMessage from '../models/FriendMessage.js';
import CoupleLink from '../models/CoupleLink.js';
import CoupleMessage from '../models/CoupleMessage.js';
import ParentChildLink from '../models/ParentChildLink.js';
import ParentChildMessage from '../models/ParentChildMessage.js';
import { liensDe } from '../utils/liens.js';
import { getIO } from '../socket.js';
import { notifierNouveauMessage } from './notificationMessages.js';

/**
 * La conversation privée entre `moi` et `cible` (deux comptes) : couple et
 * parent / enfant gardent leur messagerie, les autres ont une discussion à deux,
 * créée à la première fois. Null si aucun lien ne permet d'écrire.
 */
export async function conversationAvec(moi, cible, liens = null) {
  const a = moi.numeroH;
  const b = cible.numeroH;
  if (!a || !b || a === b) return null;
  const couple = await CoupleLink.findOne({
    where: {
      [Op.or]: [{ husbandNumeroH: a, wifeNumeroH: b }, { husbandNumeroH: b, wifeNumeroH: a }],
      status: 'active', isActive: true, isArchived: false,
    },
  });
  if (couple) return { type: 'couple', linkId: couple.id };
  const pc = await ParentChildLink.findOne({
    where: { [Op.or]: [{ parentNumeroH: a, childNumeroH: b }, { parentNumeroH: b, childNumeroH: a }], status: 'active', isActive: true },
  });
  if (pc) return { type: pc.parentNumeroH === b ? 'parent' : 'child', linkId: pc.id };

  const entreNous = {
    where: { [Op.or]: [{ userNumeroH: a, friendNumeroH: b }, { userNumeroH: b, friendNumeroH: a }] },
    order: [['created_at', 'ASC']],
  };
  const dejaOuverte = (liste) => liste.find((l) => l.status === 'accepted');
  const existants = await Friend.findAll(entreNous);
  if (existants.some((l) => l.status === 'blocked')) return null;
  if (dejaOuverte(existants)) return { type: 'friend', linkId: dejaOuverte(existants).id };

  const { famille, voisin } = liens || await liensDe(moi);
  const memeActivite = !!moi.activite1?.trim() && moi.activite1.trim() === cible.activite1?.trim();
  if (!famille.has(b) && !voisin.has(b) && !memeActivite) return null;
  // Un à la fois par paire : deux ouvertures au même instant ne créent qu'une discussion
  return sequelize.transaction(async (transaction) => {
    await sequelize.query("SELECT pg_advisory_xact_lock(hashtext('discussion:' || :paire))", {
      replacements: { paire: [a, b].sort().join('|') }, transaction,
    });
    const liste = await Friend.findAll({ ...entreNous, transaction });
    if (liste.some((l) => l.status === 'blocked')) return null;
    const ouverte = { status: 'accepted', origine: 'messagerie', acceptedAt: new Date() };
    let lien = dejaOuverte(liste) || liste[0];
    if (!lien) lien = await Friend.create({ userNumeroH: a, friendNumeroH: b, ...ouverte }, { transaction });
    else if (lien.status !== 'accepted') await lien.update(ouverte, { transaction });
    return { type: 'friend', linkId: lien.id };
  });
}

const MESSAGERIES = {
  friend: { Message: FriendMessage, salon: 'friend', evenement: 'friend-message', cle: 'friend' },
  couple: { Message: CoupleMessage, salon: 'couple', evenement: 'couple-message', cle: 'couple' },
  parent: { Message: ParentChildMessage, salon: 'parent-child', evenement: 'parent-child-message', cle: 'pc' },
  child: { Message: ParentChildMessage, salon: 'parent-child', evenement: 'parent-child-message', cle: 'pc' },
};

/** Enregistre un message dans une conversation privée, puis prévient l'autre personne. */
export async function ecrireDans({ type, linkId }, expediteur, destinataire, contenu) {
  const m = MESSAGERIES[type];
  const message = await m.Message.create({ linkId, numeroH: expediteur.numeroH, ...contenu });
  getIO()?.to(`${m.salon}-${linkId}`).emit(m.evenement, { ...message.toJSON(), authorName: `${expediteur.prenom} ${expediteur.nomFamille}` });
  notifierNouveauMessage({ destinataires: [destinataire], expediteur, convKey: `${m.cle}:${linkId}`, message });
  return message;
}
