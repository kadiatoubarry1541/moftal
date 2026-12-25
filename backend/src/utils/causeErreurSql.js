/**
 * Vraie cause d'une panne de base, gardée pour la requête HTTP en cours.
 *
 * Beaucoup de routes attrapent l'erreur puis répondent « Erreur serveur lors
 * de… » : la cause (identifiant invalide, doublon, colonne absente…) était
 * perdue. Une donnée invalide passait donc pour une panne (500, renvoyée sans
 * fin par le mode hors ligne) et le journal Diagnostic n'expliquait rien.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { Sequelize, Model } from 'sequelize';

const contexte = new AsyncLocalStorage();

// « UPDATE table SET … WHERE id=:id AND tenant_code=:code » (et rien d'autre) :
// aucune ligne touchée veut dire que la fiche n'existe pas (ou plus).
const MODIF_PAR_ID = /^\s*UPDATE\s[\s\S]*\sWHERE\s+(?:id\s*=\s*\S+\s+AND\s+tenant_code\s*=\s*\S+|tenant_code\s*=\s*\S+\s+AND\s+id\s*=\s*\S+)\s*(?:RETURNING[\s\S]*)?;?\s*$/i;
function noterModification(sql, resultat) {
  const memoire = contexte.getStore();
  const texte = typeof sql === 'string' ? sql : sql?.query;
  if (!memoire || typeof texte !== 'string' || !/^\s*(UPDATE|INSERT|DELETE)\b/i.test(texte)) return;
  const meta = Array.isArray(resultat) ? resultat[1] : null;
  const lignes = typeof meta === 'number' ? meta : meta?.rowCount;
  if (!Number.isInteger(lignes)) { memoire.modifie = true; return; } // nombre inconnu : on ne conclut rien
  if (lignes > 0) memoire.modifie = true;
  else if (MODIF_PAR_ID.test(texte)) memoire.introuvable = true;
}

const requeteOriginale = Sequelize.prototype.query;
Sequelize.prototype.query = async function query(...args) {
  try {
    const resultat = await requeteOriginale.apply(this, args);
    noterModification(args[0], resultat);
    return resultat;
  } catch (e) {
    const memoire = contexte.getStore();
    if (memoire) {
      const origine = e?.original || e?.parent || e;
      memoire.derniere = { code: origine?.code || null, message: origine?.message || e?.message || '' };
      // Une liste ou un objet reçu à la place d'un texte casse la requête (42601)
      const rep = args[1]?.replacements;
      if (origine?.code === '42601' && rep && Object.values(rep).some((v) => v && typeof v === 'object' && !(v instanceof Date))) {
        memoire.derniere = { code: '22TAB', message: `cannot be an array or an object — ${origine.message}` };
      }
      // Un nombre reçu à la place d'un texte (« type: 7 ») : donnée invalide, pas une panne
      if (origine?.code === '42883' && /operator does not exist: (character varying|text) = (integer|numeric|boolean)/.test(origine.message || '')) {
        memoire.derniere = { code: '22TYP', message: origine.message };
      }
    }
    throw e;
  }
};

// Refus décidés AVANT la requête : champ obligatoire vide ou mauvais format
// (validation du modèle), paramètre absent de l'adresse (WHERE … undefined).
const noterRefusAvantRequete = (e) => {
  const memoire = contexte.getStore();
  if (!memoire) return;
  if (e?.name === 'SequelizeValidationError') memoire.derniere = { code: '22VAL', message: e.message };
  else if (/^WHERE parameter .* has invalid "undefined" value/.test(e?.message || '')) memoire.derniere = { code: '22IND', message: e.message };
};
const surveiller = (cible, noms) => {
  for (const nom of noms) {
    const originale = cible[nom];
    cible[nom] = async function surveillee(...args) {
      try { return await originale.apply(this, args); }
      catch (e) { noterRefusAvantRequete(e); throw e; }
    };
  }
};
surveiller(Model, ['findAll', 'count', 'update', 'destroy', 'bulkCreate']);
surveiller(Model.prototype, ['save']);

/** Ouvre la mémoire de la requête (premier middleware). */
export function suivreErreursSql(req, res, next) {
  const memoire = { derniere: null };
  res.locals.erreurSql = memoire;
  contexte.run(memoire, next);
}

/** Dernière erreur de base de cette requête : { code, message } ou null. */
export const erreurSqlDe = (res) => res.locals?.erreurSql?.derniere || null;

/** Donnée refusée (classe 22 : valeur invalide ; classe 23 : contrainte), pas une panne. */
export const estRefusDeDonnee = (erreur) => /^2[23]/.test(erreur?.code || '');

/** Une fiche visée par son identifiant n'existe pas, et rien d'autre n'a été modifié. */
export const ficheIntrouvable = (res) => {
  const m = res.locals?.erreurSql;
  return !!m && m.introuvable === true && m.modifie !== true;
};
