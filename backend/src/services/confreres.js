// Réseau « Mes confrères » : mise en relation d'un établissement avec un autre
// (clinique ↔ médecin, boutique ↔ grossiste…), ouvert à toutes les formules.
//
// Protection des données (règle 9 de CLAUDE.md) :
//  - seuls les établissements approuvés par l'admin y entrent ;
//  - un confrère ne voit que le nom, le logo, le métier et la ville : jamais le
//    téléphone, l'e-mail, l'adresse, le nom de la personne, ni aucune donnée de gestion ;
//  - on ne s'écrit qu'après l'accord des deux ; chacun peut retirer, bloquer,
//    signaler, ou ne plus apparaître dans la recherche ;
//  - produits et prix : seulement si le vendeur ouvre son catalogue (commandesConfreres.js).
//
// Une ligne par paire d'établissements : son id est aussi celui de leur discussion
// (friend_messages.link_id).
import { sequelize } from '../config/database.js';
import ProfessionalAccount from '../models/ProfessionalAccount.js';
import { abonnementAJour } from '../middleware/gestionAccessGuard.js';
import { notifierMembreEtablissement, notifierUtilisateur } from '../utils/notificationsEtablissement.js';
import { uneSeuleFois } from '../utils/uneSeuleFois.js';

export const SQL_CONFRERES = `
  CREATE TABLE IF NOT EXISTS "confreres_pro" (
    "id"          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    "de_compte"   UUID        NOT NULL,
    "vers_compte" UUID        NOT NULL,
    "statut"      VARCHAR(20) NOT NULL DEFAULT 'pending',
    "bloque_par"  UUID,
    "created_at"  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updated_at"  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK ("de_compte" <> "vers_compte")
  );`;
export const INDEX_CONFRERES = [
  'CREATE UNIQUE INDEX IF NOT EXISTS ux_confreres_paire ON "confreres_pro" (LEAST("de_compte", "vers_compte"), GREATEST("de_compte", "vers_compte"));',
  'CREATE INDEX IF NOT EXISTS idx_confreres_de ON "confreres_pro" ("de_compte");',
  'CREATE INDEX IF NOT EXISTS idx_confreres_vers ON "confreres_pro" ("vers_compte");',
];
/** Établissements qui ont choisi de ne plus apparaître dans la recherche. */
export const SQL_CONFRERES_RETIRES = `
  CREATE TABLE IF NOT EXISTS "confreres_retires" (
    "professional_account_id" UUID        PRIMARY KEY,
    "created_at"              TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`;

export const ensureConfreres = () => uneSeuleFois('confreres_pro', async () => {
  for (const sql of [SQL_CONFRERES, ...INDEX_CONFRERES, SQL_CONFRERES_RETIRES]) await sequelize.query(sql);
});

/** Le lien entre deux établissements, par son id. */
export async function lireLien(id) {
  await ensureConfreres();
  const [lien] = await sequelize.query(
    'SELECT id, de_compte AS de, vers_compte AS vers, statut, bloque_par AS "bloquePar", updated_at AS "majLe" FROM confreres_pro WHERE id = :id',
    { replacements: { id }, type: 'SELECT' }
  );
  return lien || null;
}

/** Discussions entre confrères de cette personne (liens acceptés, ou déjà écrits). */
export async function discussionsConfreresDe(numeroH) {
  await ensureConfreres();
  return sequelize.query(
    `SELECT DISTINCT c.id FROM confreres_pro c
       JOIN professional_accounts p ON p.id IN (c.de_compte, c.vers_compte)
      WHERE p.owner_numero_h = :nh AND c.statut IN ('accepted', 'ended')`,
    { replacements: { nh: numeroH }, type: 'SELECT' }
  );
}

/** Prévient un établissement. Abonnement non payé : il sait seulement qu'un confrère l'attend (règle 6). */
export async function prevenirConfrere(compteId, message, onglet = '') {
  const c = await ProfessionalAccount.findByPk(compteId, { attributes: ['id', 'ownerNumeroH', 'tenant_code', 'type', 'subscriptionStatus', 'subscriptionValidUntil', 'gestionInterneValidUntil'] });
  if (!c) return;
  const texte = (await abonnementAJour(c)) ? message : 'Un confrère vous attend dans votre réseau. Réglez votre abonnement pour le voir et lui répondre.';
  const options = { titre: '🤝 Mes confrères', url: `/confreres/${c.id}${onglet && `?onglet=${onglet}`}` };
  if (c.tenant_code) await notifierMembreEtablissement(c.tenant_code, c.ownerNumeroH, 'confrere', texte, options);
  else await notifierUtilisateur(c.ownerNumeroH, 'confrere', texte, options);
}
