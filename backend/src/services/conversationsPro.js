// Messagerie des professionnels : un client écrit à un établissement (jamais à la
// personne derrière). Une discussion par client et par établissement, à part des
// amis et de la famille : le client voit le nom et le logo de l'établissement.
// Deux établissements confrères s'écrivent aussi ici (voir services/confreres.js).
// Les messages sont dans friend_messages (link_id = id de la discussion).
import { sequelize } from '../config/database.js';
import ProfessionalAccount from '../models/ProfessionalAccount.js';
import { uneSeuleFois } from '../utils/uneSeuleFois.js';
import { COLONNES_LISTE, avecAdresseLogo } from '../utils/logoPublic.js';
import { abonnementAJour } from '../middleware/gestionAccessGuard.js';
import { lireLien, discussionsConfreresDe, ensureConfreres } from './confreres.js';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const SQL_CONVERSATIONS_PRO = `
  CREATE TABLE IF NOT EXISTS "conversations_pro" (
    "id"                      UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    "professional_account_id" UUID         NOT NULL,
    "client_numero_h"         VARCHAR(255) NOT NULL,
    "created_at"              TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE ("professional_account_id", "client_numero_h")
  );`;

export const ensureConversationsPro = () => uneSeuleFois('conversations_pro', async () => {
  await sequelize.query(SQL_CONVERSATIONS_PRO);
  await sequelize.query('CREATE INDEX IF NOT EXISTS idx_cp_client ON "conversations_pro" ("client_numero_h");');
});

/** L'établissement, sans ses images lourdes : « photo » = adresse de son logo. */
export async function lireEtablissement(id) {
  const compte = await ProfessionalAccount.findByPk(id, { attributes: COLONNES_LISTE });
  return compte ? { compte, photo: avecAdresseLogo(compte.toJSON()).photo } : null;
}

/** Peut-on écrire à cet établissement ? (approuvé, actif, non bloqué par l'admin) */
export const estJoignable = (compte) =>
  !!compte && compte.status === 'approved' && compte.isActive && compte.subscriptionStatus !== 'blocked';

const coteEtablissement = async ({ compte, photo }) => ({
  numeroH: compte.ownerNumeroH, compte, photo, aJour: await abonnementAJour(compte),
});

/**
 * La discussion, vue par `numeroH`. Null si cette personne n'en fait pas partie.
 *  - moi / autre : { numeroH, compte, photo, aJour } ; compte = null pour un client
 *  - role : 'client' ou 'pro' (entre confrères, chacun est 'pro')
 *  - ouverte : peut-on encore s'écrire ?
 */
export async function lireConversation(id, numeroH) {
  if (!UUID_RE.test(String(id || '')) || !numeroH) return null;
  await ensureConversationsPro();
  const [conv] = await sequelize.query(
    'SELECT id, professional_account_id AS "proId", client_numero_h AS client FROM conversations_pro WHERE id = :id',
    { replacements: { id }, type: 'SELECT' }
  );
  if (!conv) return lireConversationConfreres(id, numeroH);
  const etab = await lireEtablissement(conv.proId);
  if (!etab) return null;
  const pro = await coteEtablissement(etab);
  const client = { numeroH: conv.client, compte: null, photo: null, aJour: true };
  const role = conv.client === numeroH ? 'client' : pro.numeroH === numeroH ? 'pro' : null;
  if (!role) return null;
  const [moi, autre] = role === 'client' ? [client, pro] : [pro, client];
  return { id: conv.id, confreres: false, role, moi, autre, ouverte: estJoignable(etab.compte) };
}

/** Entre deux établissements : chacun voit le nom et le logo de l'autre, jamais la personne. */
async function lireConversationConfreres(id, numeroH) {
  const lien = await lireLien(id);
  if (!lien || !['accepted', 'ended'].includes(lien.statut)) return null;
  const etabs = await Promise.all([lireEtablissement(lien.de), lireEtablissement(lien.vers)]);
  if (etabs.some((e) => !e)) return null;
  const cotes = await Promise.all(etabs.map(coteEtablissement));
  const i = cotes.findIndex((c) => c.numeroH === numeroH);
  if (i < 0) return null;
  return {
    id: lien.id, confreres: true, role: 'pro', moi: cotes[i], autre: cotes[1 - i],
    ouverte: lien.statut === 'accepted' && etabs.every((e) => estJoignable(e.compte)),
  };
}

/** Les discussions de cette personne, comme cliente, comme professionnelle et entre confrères. */
export async function conversationsProDe(numeroH) {
  await ensureConversationsPro();
  const clients = await sequelize.query(
    `SELECT c.id, c.client_numero_h AS client
       FROM conversations_pro c JOIN professional_accounts p ON p.id = c.professional_account_id
      WHERE c.client_numero_h = :nh OR p.owner_numero_h = :nh`,
    { replacements: { nh: numeroH }, type: 'SELECT' }
  );
  return [...clients, ...await discussionsConfreresDe(numeroH)];
}

/**
 * Appel entre un client et un établissement : permis s'ils ont une discussion et
 * que l'abonnement est à jour. Renvoie le nom à afficher quand ça sonne (celui de
 * l'établissement si c'est lui qui appelle), ou null si l'appel n'est pas permis.
 */
export async function nomPourAppelPro(conversationId, de, vers, nomPersonne) {
  const c = await lireConversation(conversationId, de);
  if (!c || !c.ouverte || !c.moi.aJour || !c.autre.aJour || c.autre.numeroH !== vers) return null;
  return c.moi.compte ? c.moi.compte.name : `${nomPersonne} → ${c.autre.compte.name}`;
}

/** Ces deux personnes ont-elles une discussion d'établissement permettant l'appel ? */
export async function appelProPermis(a, b) {
  await ensureConversationsPro();
  await ensureConfreres();
  const lignes = await sequelize.query(
    `SELECT c.id FROM conversations_pro c JOIN professional_accounts p ON p.id = c.professional_account_id
      WHERE (c.client_numero_h = :a AND p.owner_numero_h = :b) OR (c.client_numero_h = :b AND p.owner_numero_h = :a)
     UNION
     SELECT c.id FROM confreres_pro c
       JOIN professional_accounts d ON d.id = c.de_compte JOIN professional_accounts v ON v.id = c.vers_compte
      WHERE c.statut = 'accepted'
        AND ((d.owner_numero_h = :a AND v.owner_numero_h = :b) OR (d.owner_numero_h = :b AND v.owner_numero_h = :a))`,
    { replacements: { a, b }, type: 'SELECT' }
  );
  for (const { id } of lignes) if (await nomPourAppelPro(id, a, b, '')) return true;
  return false;
}
