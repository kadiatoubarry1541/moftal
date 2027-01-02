import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { ensureNumerosSupprimes } from '../utils/numeroH.js';
import { fermerAutresSessions } from './sessionsAppareils.js';

/**
 * Suppression définitive d'un compte (par la personne ou par l'admin), en une
 * seule transaction : tout ou rien.
 *
 * Avant, on supprimait seulement la ligne « users » :
 *  - la base refusait dès que la personne avait écrit un message, publié un
 *    produit… (clés étrangères) : le compte ne pouvait pas être supprimé ;
 *  - ses liens (amis, famille, messages…) restaient, et le NuméroH libéré était
 *    redonné au prochain inscrit, qui héritait de tout.
 */

// Données partagées avec d'autres personnes (achats, produits commandés,
// documents officiels) : gardées pour elles, donc plus de clé étrangère vers users.
const TABLES_GARDEES = ['orders', 'exchange_products', 'suppliers', 'documents', 'document_validations', 'governments'];

// Données personnelles et liens : effacés avec le compte.
const DONNEES_PERSONNELLES = {
  friends: ['user_numero_h', 'friend_numero_h'],
  friend_requests: ['from_user', 'to_user'],
  friend_messages: ['numero_h'],
  conversations_pro: ['client_numero_h'],
  avis_verifies: ['numero_h'],
  friend_souvenirs: ['numero_h'],
  couple_links: ['numero_h1', 'numero_h2', 'husband_numero_h', 'wife_numero_h'],
  couple_messages: ['numero_h'],
  couple_activities: ['numero_h1', 'numero_h2'],
  partner_ratings: ['from_numero_h', 'to_numero_h'],
  parent_child_links: ['parent_numero_h', 'child_numero_h'],
  parent_child_messages: ['numero_h'],
  parent_child_activities: ['parent_numero_h', 'child_numero_h'],
  parent_child_ratings: ['parent_numero_h', 'child_numero_h'],
  sibling_links: ['numero_h1', 'numero_h2'],
  liens_famille_declares: ['demandeur_numero_h', 'cible_numero_h'],
  family_tree_confirmations: ['parentNumeroH', 'childNumeroH'],
  family_invitations: ['from_numero_h', 'to_numero_h'],
  family_documents: ['owner_numero_h'],
  galerie_personnelle: ['numero_h'],
  gallery_points: ['numero_h'],
  notes_personnelles: ['numero_h'],
  budget_personnel: ['numero_h'],
  budget_mouvements: ['numero_h'],
  emploi_du_temps: ['numero_h'],
  ia_conversations: ['numero_h'],
  info_cards: ['numero_h'],
  published_stories: ['numero_h'],
  residence_proofs: ['numero_h'],
  user_badges: ['numeroH'],
  notifications: ['recipient_numero_h'],
  message_reads: ['numero_h'],
  nouveautes_vues: ['numero_h'],
  push_subscriptions: ['numero_h'],
  sessions_appareils: ['numero_h'],
  // Accès donnés par un établissement à cette personne
  management_staff_access: ['numero_h'],
  professional_account_members: ['numero_h'],
  school_members: ['numero_h'],
  school_member_students: ['numero_h'],
  madrasa_members: ['numero_h'],
  madrasa_member_students: ['numero_h'],
  // Réseaux professionnels et religieux
  pro_connections: ['from_numero_h', 'to_numero_h'],
  pro_community_members: ['pro_numero_h', 'member_numero_h'],
  pro_network_profiles: ['numero_h'],
  imam_connections: ['imam_numero_h', 'connected_numero_h'],
  imam_community_members: ['imam_numero_h', 'fidele_numero_h'],
  imam_network_profiles: ['numero_h'],
};

const clesVers = (table, transaction) => sequelize.query(
  `SELECT con.conname AS nom, con.conrelid::regclass::text AS "table", a.attname AS colonne,
          a.attnotnull AS obligatoire, con.confdeltype AS effet, cible.attname AS "colonneCible"
     FROM pg_constraint con
     JOIN pg_attribute a     ON a.attrelid = con.conrelid AND a.attnum = con.conkey[1]
     JOIN pg_attribute cible ON cible.attrelid = con.confrelid AND cible.attnum = con.confkey[1]
    WHERE con.contype = 'f' AND con.confrelid = to_regclass(:table)`,
  { replacements: { table }, type: QueryTypes.SELECT, transaction }
);
// « regclass::text » met déjà des guillemets aux noms qui en ont besoin
const nu = (nom) => String(nom).replace(/^public\./, '').replace(/"/g, '');

let pret = null;
function preparer() {
  if (!pret) {
    pret = (async () => {
      await ensureNumerosSupprimes(sequelize);
      for (const c of await clesVers('users')) {
        if (TABLES_GARDEES.includes(nu(c.table))) {
          await sequelize.query(`ALTER TABLE ${c.table} DROP CONSTRAINT IF EXISTS "${c.nom}"`);
        }
      }
    })().catch((e) => { pret = null; throw e; });
  }
  return pret;
}

/** Efface les lignes de `table` où `colonne` = une des valeurs, et avant elles
 *  celles des autres tables qui en dépendent (réponses d'une question…). */
async function effacer(table, colonne, valeurs, transaction, profondeur = 0) {
  if (!valeurs.length || profondeur > 4) return;
  const ou = `"${colonne}"::text IN (:valeurs)`;
  for (const c of await clesVers(table, transaction)) {
    if (nu(c.table) === nu(table)) continue;
    const parents = await sequelize.query(
      `SELECT "${c.colonneCible}"::text AS v FROM ${table} WHERE ${ou}`,
      { replacements: { valeurs }, type: QueryTypes.SELECT, transaction }
    );
    await detacher(c, parents.map((p) => p.v), transaction, profondeur + 1);
  }
  await sequelize.query(`DELETE FROM ${table} WHERE ${ou}`, { replacements: { valeurs }, transaction });
}

/** Une ligne qui pointe vers ce qu'on supprime : le lien est vidé s'il est
 *  facultatif, sinon la ligne est effacée. */
async function detacher(cle, valeurs, transaction, profondeur = 0) {
  if (!valeurs.length) return;
  if (cle.obligatoire) return effacer(cle.table, cle.colonne, valeurs, transaction, profondeur);
  await sequelize.query(
    `UPDATE ${cle.table} SET "${cle.colonne}" = NULL WHERE "${cle.colonne}"::text IN (:valeurs)`,
    { replacements: { valeurs }, transaction }
  );
}

/** Solde encore présent sur les portefeuilles Moftal Pay de cette personne. */
export async function soldeMoftalPay(numeroH) {
  const [r] = await sequelize.query(
    'SELECT COALESCE(SUM(solde), 0) AS solde FROM professional_wallets WHERE owner_numero_h = :numeroH',
    { replacements: { numeroH }, type: QueryTypes.SELECT }
  ).catch((e) => { if (e?.parent?.code === '42P01') return [{ solde: 0 }]; throw e; });
  return Number(r?.solde || 0);
}

export async function supprimerCompte(user) {
  const numeroH = user.numeroH;
  await preparer();
  await fermerAutresSessions(numeroH); // tous ses appareils sont déconnectés
  await sequelize.transaction(async (transaction) => {
    const existantes = await sequelize.query(
      `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'`,
      { type: QueryTypes.SELECT, transaction }
    );
    const existe = new Set(existantes.map((c) => `${c.table_name}.${c.column_name}`));

    for (const [table, colonnes] of Object.entries(DONNEES_PERSONNELLES)) {
      for (const colonne of colonnes) {
        if (existe.has(`${table}.${colonne}`)) await effacer(table, colonne, [numeroH], transaction);
      }
    }
    // Ses annonces et ses établissements ne sont plus visibles ; les données des
    // clients, élèves, patients… restent récupérables par l'admin.
    for (const [table, colonne] of [['exchange_products', 'numero_h'], ['suppliers', 'numero_h'], ['professional_accounts', 'owner_numero_h'], ['management_tenants', 'owner_numero_h']]) {
      if (existe.has(`${table}.${colonne}`) && existe.has(`${table}.is_active`)) {
        await sequelize.query(`UPDATE "${table}" SET is_active = false WHERE "${colonne}" = :numeroH`, { replacements: { numeroH }, transaction });
      }
    }
    for (const cle of await clesVers('users', transaction)) await detacher(cle, [numeroH], transaction);

    await sequelize.query(
      'INSERT INTO numeros_supprimes (numero_h) VALUES (:numeroH) ON CONFLICT (numero_h) DO NOTHING',
      { replacements: { numeroH }, transaction }
    );
    await user.destroy({ transaction });
  });
}
