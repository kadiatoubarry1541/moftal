// Changements de la base numérotés et réversibles (backend/migrations/versions).
// Chaque fichier NNNN_nom.js exporte « appliquer(q) » et « annuler(q) », où q(sql)
// exécute une requête. Un changement passe en entier ou pas du tout (transaction),
// une seule fois, et il est noté dans la table « migrations_base ».
//
// Tout nouveau changement de la base va ici. miseAJourBase.js reste pour ce qui
// existait avant : il n'ajoute que ce qui manque et ne s'annule pas.
import { readdir } from 'fs/promises';
import { sequelize } from '../../config/database.js';

const DOSSIER = new URL('../../migrations/versions/', import.meta.url);
const VERROU = 724001; // deux serveurs qui démarrent ensemble : l'un attend l'autre

export async function listerFichiers(dossier = DOSSIER) {
  const fichiers = (await readdir(dossier)).filter((f) => /^\d{4}_[a-z0-9_]+\.js$/.test(f)).sort();
  const numeros = fichiers.map((f) => f.slice(0, 4));
  const double = numeros.find((n, i) => numeros.indexOf(n) !== i);
  if (double) throw new Error(`Deux changements de base portent le numéro ${double}`);
  return fichiers.map((f) => f.replace(/\.js$/, ''));
}

async function enTransaction(action) {
  return sequelize.transaction(async (transaction) => {
    const q = (sql, replacements) => sequelize.query(sql, { transaction, replacements }).then(([lignes]) => lignes);
    await q(`SELECT pg_advisory_xact_lock(${VERROU})`);
    await q(`CREATE TABLE IF NOT EXISTS migrations_base (
      nom VARCHAR(120) PRIMARY KEY, appliquee_le TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    return action(q);
  });
}

const charger = (nom, dossier) => import(new URL(`${nom}.js`, dossier).href);

export async function etatMigrations({ dossier = DOSSIER } = {}) {
  const fichiers = await listerFichiers(dossier);
  const faites = await enTransaction((q) => q('SELECT nom, appliquee_le FROM migrations_base'));
  return fichiers.map((nom) => ({ nom, appliqueeLe: faites.find((f) => f.nom === nom)?.appliquee_le || null }));
}

/** Applique, dans l'ordre, les changements pas encore faits. S'arrête au premier échec. */
export async function appliquerMigrations({ dossier = DOSSIER } = {}) {
  const appliquees = [];
  for (const nom of await listerFichiers(dossier)) {
    const { appliquer } = await charger(nom, dossier);
    const fait = await enTransaction(async (q) => {
      if ((await q('SELECT 1 FROM migrations_base WHERE nom = :nom', { nom })).length) return false;
      await appliquer(q);
      await q('INSERT INTO migrations_base (nom) VALUES (:nom)', { nom });
      return true;
    });
    if (fait) appliquees.push(nom);
  }
  return appliquees;
}

/** Annule le dernier changement appliqué. Renvoie son nom, ou null s'il n'y en a aucun. */
export async function annulerDerniereMigration({ dossier = DOSSIER } = {}) {
  return enTransaction(async (q) => {
    const [derniere] = await q('SELECT nom FROM migrations_base ORDER BY nom DESC LIMIT 1');
    if (!derniere) return null;
    const { annuler } = await charger(derniere.nom, dossier);
    await annuler(q);
    await q('DELETE FROM migrations_base WHERE nom = :nom', { nom: derniere.nom });
    return derniere.nom;
  });
}
