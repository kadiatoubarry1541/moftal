// Messagerie des professionnels : un client écrit à un établissement (jamais à la
// personne derrière). Une discussion par client et par établissement, à part des
// amis et de la famille : le client voit le nom et le logo de l'établissement.
// Les messages sont dans friend_messages (link_id = id de la discussion).
import { sequelize } from '../config/database.js';
import ProfessionalAccount from '../models/ProfessionalAccount.js';
import { uneSeuleFois } from '../utils/uneSeuleFois.js';
import { COLONNES_LISTE, avecAdresseLogo } from '../utils/logoPublic.js';
import { abonnementAJour } from '../middleware/gestionAccessGuard.js';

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

/**
 * La discussion, vue par `numeroH` : role 'client' ou 'pro'. Null si cette
 * personne n'en fait pas partie.
 */
export async function lireConversation(id, numeroH) {
  if (!UUID_RE.test(String(id || '')) || !numeroH) return null;
  await ensureConversationsPro();
  const [conv] = await sequelize.query(
    'SELECT id, professional_account_id AS "proId", client_numero_h AS client FROM conversations_pro WHERE id = :id',
    { replacements: { id }, type: 'SELECT' }
  );
  if (!conv) return null;
  const etab = await lireEtablissement(conv.proId);
  if (!etab) return null;
  const role = conv.client === numeroH ? 'client' : etab.compte.ownerNumeroH === numeroH ? 'pro' : null;
  if (!role) return null;
  return { id: conv.id, client: conv.client, role, ...etab, aJour: await abonnementAJour(etab.compte) };
}

/** Les discussions de cette personne, comme cliente et comme professionnelle. */
export async function conversationsProDe(numeroH) {
  await ensureConversationsPro();
  return sequelize.query(
    `SELECT c.id, c.professional_account_id AS "proId", c.client_numero_h AS client
       FROM conversations_pro c JOIN professional_accounts p ON p.id = c.professional_account_id
      WHERE c.client_numero_h = :nh OR p.owner_numero_h = :nh`,
    { replacements: { nh: numeroH }, type: 'SELECT' }
  );
}

/**
 * Appel entre un client et un établissement : permis s'ils ont une discussion et
 * que l'abonnement est à jour. Renvoie le nom à afficher quand ça sonne (celui de
 * l'établissement si c'est lui qui appelle), ou null si l'appel n'est pas permis.
 */
export async function nomPourAppelPro(conversationId, de, vers, nomPersonne) {
  const c = await lireConversation(conversationId, de);
  if (!c || !c.aJour || !estJoignable(c.compte)) return null;
  const autre = c.role === 'client' ? c.compte.ownerNumeroH : c.client;
  if (autre !== vers) return null;
  return c.role === 'pro' ? c.compte.name : `${nomPersonne} → ${c.compte.name}`;
}

/** Ces deux personnes ont-elles une discussion client ↔ établissement permettant l'appel ? */
export async function appelProPermis(a, b) {
  await ensureConversationsPro();
  const lignes = await sequelize.query(
    `SELECT p.id FROM conversations_pro c JOIN professional_accounts p ON p.id = c.professional_account_id
      WHERE (c.client_numero_h = :a AND p.owner_numero_h = :b) OR (c.client_numero_h = :b AND p.owner_numero_h = :a)`,
    { replacements: { a, b }, type: 'SELECT' }
  );
  for (const { id } of lignes) {
    const etab = await lireEtablissement(id);
    if (estJoignable(etab?.compte) && await abonnementAJour(etab.compte)) return true;
  }
  return false;
}
