// Suppression définitive d'un compte (par la personne ou par l'admin).
//
// Une trentaine de tables (messages, produits, commandes, documents…) pointent
// vers « users » : effacer la ligne échouait dès que la personne avait écrit un
// seul message, et le compte ne pouvait jamais être supprimé. Quand des contenus
// partagés avec d'autres personnes y sont rattachés, le compte est vidé de toutes
// ses informations personnelles et fermé pour toujours ; il ne reste que
// « Compte supprimé » à côté des anciens messages.
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import User from '../models/User.js';

/** Rôle d'un compte vidé : exclu des listes de l'administration. */
export const ROLE_SUPPRIME = 'supprime';

const GARDES = new Set(['numeroH', 'wallet', 'walletCurrency', 'generation', 'type', 'genre', 'created_at', 'updated_at', 'createdAt', 'updatedAt']);

export async function supprimerCompte(user) {
  try {
    // Transaction : un refus de la base n'efface rien à moitié
    await User.sequelize.transaction((t) => user.destroy({ transaction: t }));
    return { efface: true };
  } catch (e) {
    if ((e?.original?.code || e?.parent?.code) !== '23503') throw e;
  }
  const vide = {};
  for (const [nom, def] of Object.entries(User.rawAttributes)) {
    if (GARDES.has(nom) || def.primaryKey) continue;
    if (def.allowNull !== false) vide[nom] = null;
  }
  Object.assign(vide, {
    prenom: 'Compte', nomFamille: 'supprimé', role: ROLE_SUPPRIME, isActive: false, isVerified: false,
    password: await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10), // plus aucune connexion possible
  });
  await User.update(vide, { where: { numeroH: user.numeroH }, validate: false, hooks: false });
  return { efface: false };
}
