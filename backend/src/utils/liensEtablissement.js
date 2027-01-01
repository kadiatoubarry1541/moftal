// Liens officiels d'un établissement, créés une seule fois et jamais changés
// (ils sont imprimés sur les affiches et les QR codes) :
//   • site public     : /<secteur>/<nom>                      ex. /clinique/cliniqueespoir
//   • gestion privée  : /gestion/<secteur>/<nom>/<numéro>-<clé> ex. /gestion/clinique/cliniqueespoir/001-k7m4p9xq
// Le numéro est unique dans le secteur ; la clé est tirée au hasard, donc le nom
// et le numéro ne suffisent jamais. Et même avec le lien complet, il faut être
// connecté avec un compte autorisé dans cet établissement.
import { randomInt } from 'node:crypto';
import { sequelize } from '../config/database.js';

// Type en base → mot du lien, page du site public, page de la gestion.
// paiement : 'commande' = on paie en commandant ; 'service' = un client déjà connu
// paie le montant convenu ; null = pas de paiement (mosquée, ONG : dons remis directement)
export const SECTEURS = {
  clinic:          { mot: 'clinique',     vitrine: 'clinique',          gestion: 'gestion-clinique',     rendezVous: true, paiement: 'service' },
  health_worker:   { mot: 'medecin',      vitrine: 'clinique',          gestion: 'gestion-clinique',     rendezVous: true, paiement: 'service' },
  school:          { mot: 'ecole',        vitrine: 'ecole',             gestion: 'gestion-ecole',        rendezVous: true, paiement: 'service' },
  madrasa:         { mot: 'madrasa',      vitrine: 'madrasa',           gestion: 'gestion-madrasa',      rendezVous: true, paiement: 'service' },
  mosque:          { mot: 'mosquee',      vitrine: 'mosquee',           gestion: 'gestion-mosquee',      rendezVous: false, paiement: null },
  imam:            { mot: 'imam',         vitrine: 'imam',              gestion: 'gestion-imam',         rendezVous: false, paiement: null },
  reseau:          { mot: 'association',  vitrine: 'reseau-vitrine',    gestion: 'gestion-reseau',       rendezVous: false, paiement: null },
  ngo:             { mot: 'ong',          vitrine: 'ngo',               gestion: 'gestion-ngo',          rendezVous: false, paiement: null },
  enterprise:      { mot: 'entreprise',   vitrine: 'entreprise',        gestion: 'gestion-entreprise',   rendezVous: true, paiement: 'service' },
  scientist:       { mot: 'scientifique', vitrine: 'scientifique',      gestion: 'gestion-scientifique', rendezVous: true, paiement: 'service' },
  journalist:      { mot: 'journaliste',  vitrine: 'journaliste',       gestion: 'gestion-journaliste',  rendezVous: false, paiement: 'service' },
  security_agency: { mot: 'securite',     vitrine: 'securite',          gestion: 'gestion-securite',     rendezVous: true, paiement: 'service' },
  broker:          { mot: 'immobilier',   vitrine: 'immobilier',        gestion: 'gestion-immobilier',   rendezVous: true, paiement: 'service' },
  immobilier:      { mot: 'immobilier',   vitrine: 'immobilier',        gestion: 'gestion-immobilier',   rendezVous: true, paiement: 'service' },
  mairie:          { mot: 'mairie',       vitrine: 'mairie',            gestion: 'gestion-mairie',       rendezVous: true, paiement: 'service' },
  beauty:          { mot: 'beaute',       vitrine: 'beaute-vitrine',    gestion: 'gestion-beauty',       rendezVous: true, paiement: 'service' },
  artisan:         { mot: 'artisan',      vitrine: 'artisan',           gestion: 'gestion-artisan',      rendezVous: true, paiement: 'service' },
  lawyer:          { mot: 'avocat',       vitrine: 'juridique-vitrine', gestion: 'gestion-juridique',    rendezVous: true, paiement: 'service' },
  legal_advisor:   { mot: 'juriste',      vitrine: 'juridique-vitrine', gestion: 'gestion-juridique',    rendezVous: true, paiement: 'service' },
  // Ici les clients commandent ou réservent : pas de rendez-vous
  commerce:        { mot: 'commerce',     vitrine: 'commerce',          gestion: 'gestion-commerce',     rendezVous: false, paiement: 'commande' },
  supplier:        { mot: 'fournisseur',  vitrine: 'fournisseur',       gestion: 'gestion-fournisseur',  rendezVous: false, paiement: 'commande' },
  vendor:          { mot: 'vendeur',      vitrine: 'vendeur',           gestion: 'gestion-vendeur',      rendezVous: false, paiement: 'commande' },
  retailer:        { mot: 'vendeur',      vitrine: 'vendeur',           gestion: 'gestion-vendeur',      rendezVous: false, paiement: 'commande' },
  producer:        { mot: 'producteur',   vitrine: 'producteur',        gestion: 'gestion-producer',     rendezVous: false, paiement: 'commande' },
  restaurant:      { mot: 'restaurant',   vitrine: 'restaurant',        gestion: 'gestion-restaurant',   rendezVous: false, paiement: 'commande' },
  transport:       { mot: 'transport',    vitrine: 'transport',         gestion: 'gestion-transport',    rendezVous: false, paiement: 'service' },
};

/** « Clinique Espoir & Santé » → « cliniqueespoirsante » */
export function nomCourt(nom) {
  const s = String(nom || '').replace(/œ/gi, 'oe').replace(/æ/gi, 'ae')
    .normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40);
  return s || 'etablissement';
}

// Ni 0/o, ni 1/l/i : la clé se lit et se dicte sans erreur
const LETTRES = 'abcdefghjkmnpqrstuvwxyz23456789';
const nouvelleCle = () => Array.from({ length: 8 }, () => LETTRES[randomInt(LETTRES.length)]).join('');

let tablePrete = null;
const preparerTable = () => (tablePrete ||= sequelize.query(`
  CREATE TABLE IF NOT EXISTS "etablissement_liens" (
    "tenant_code" VARCHAR(100) PRIMARY KEY,
    "secteur"     VARCHAR(30)  NOT NULL,
    "nom_court"   VARCHAR(60)  NOT NULL,
    "numero"      INTEGER      NOT NULL,
    "cle"         VARCHAR(20)  NOT NULL,
    "created_at"  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE ("secteur", "nom_court"),
    UNIQUE ("secteur", "numero")
  )`).catch((e) => { tablePrete = null; throw e; }));

const SELECT = sequelize.QueryTypes.SELECT;

const enForme = (l) => ({
  vitrine: `/${l.secteur}/${l.nom_court}`,
  gestion: `/gestion/${l.secteur}/${l.nom_court}/${String(l.numero).padStart(3, '0')}-${l.cle}`,
});

/** Liens de l'établissement, créés au besoin. null si le secteur n'a pas de gestion. */
export async function assurerLiens(tenantCode) {
  await preparerTable();
  const lire = (transaction) => sequelize.query('SELECT * FROM etablissement_liens WHERE tenant_code = :code',
    { replacements: { code: tenantCode }, type: SELECT, transaction });
  const [deja] = await lire();
  if (deja) return enForme(deja);
  const [t] = await sequelize.query('SELECT type, name FROM management_tenants WHERE tenant_code = :code LIMIT 1',
    { replacements: { code: tenantCode }, type: SELECT });
  const secteur = SECTEURS[t?.type]?.mot;
  if (!secteur) return null;
  return sequelize.transaction(async (transaction) => {
    // Un seul à la fois dans un secteur : jamais deux fois le même nom ou numéro
    await sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:cle))', { replacements: { cle: `liens-${secteur}` }, transaction });
    const [entretemps] = await lire(transaction);
    if (entretemps) return enForme(entretemps);
    const pris = new Set((await sequelize.query('SELECT nom_court FROM etablissement_liens WHERE secteur = :secteur',
      { replacements: { secteur }, type: SELECT, transaction })).map((r) => r.nom_court));
    const base = nomCourt(t.name);
    let nom = base;
    for (let i = 2; pris.has(nom); i += 1) nom = `${base}-${i}`;
    const [{ n }] = await sequelize.query('SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM etablissement_liens WHERE secteur = :secteur',
      { replacements: { secteur }, type: SELECT, transaction });
    const lien = { secteur, nom_court: nom, numero: Number(n), cle: nouvelleCle() };
    await sequelize.query(
      'INSERT INTO etablissement_liens (tenant_code, secteur, nom_court, numero, cle) VALUES (:code, :secteur, :nom_court, :numero, :cle)',
      { replacements: { code: tenantCode, ...lien }, transaction });
    return enForme(lien);
  });
}

/** Établissement d'un lien public, ou null. */
export async function trouverParNom(secteur, nom) {
  await preparerTable();
  const [l] = await sequelize.query(
    `SELECT l.*, t.type FROM etablissement_liens l JOIN management_tenants t ON t.tenant_code = l.tenant_code
      WHERE l.secteur = :secteur AND l.nom_court = :nom LIMIT 1`,
    { replacements: { secteur: String(secteur).toLowerCase(), nom: String(nom).toLowerCase() }, type: SELECT });
  return l || null;
}
