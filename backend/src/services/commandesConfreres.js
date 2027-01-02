// Commandes d'un confrère à l'autre (boutique → grossiste, restaurant → producteur…).
//
//   envoyee → acceptee (vendeur, avec une remise s'il veut) → expediee → recue (acheteur)
//   ou refusee (vendeur), ou annulee (acheteur avant l'accord, vendeur après)
//
//  - le vendeur choisit d'ouvrir son catalogue ; seuls ses confrères le voient, jamais son stock ;
//  - à l'accord, la vente et la sortie de stock s'écrivent dans la gestion du vendeur ;
//  - à la réception, l'acheteur range les articles dans ses propres produits ;
//  - l'argent se règle directement entre les deux, tout de suite ou plus tard : Moftal ne le
//    touche pas. Le vendeur écrit ce qu'il a reçu, et les deux voient ce qui reste à payer.
import { sequelize } from '../config/database.js';
import ProfessionalAccount from '../models/ProfessionalAccount.js';
import { compteAGestionInterne } from '../middleware/gestionAccessGuard.js';
import { sortirDuStock } from '../utils/articlesVente.js';
import { mouvementCommerce, rendreArticles } from '../utils/paiementsPro.js';
import { apresEnregistrement, toutOuRien } from '../utils/transactionCommune.js';
import { uneSeuleFois } from '../utils/uneSeuleFois.js';
import { lireLien, prevenirConfrere } from './confreres.js';
import { estJoignable } from './conversationsPro.js';
import { synchroniserStock } from './syncEchange.js';
import { ficheClient, preparerVenteMoftal, suivreVenteMoftal, venteMoftalVersGestion } from './versGestion.js';

const SOURCE = 'commande_confrere';
export const TOTAL_MAX = 2_000_000_000; // colonnes entières des gestions

export const SQL_CATALOGUES_CONFRERES = `
  CREATE TABLE IF NOT EXISTS "confreres_catalogues" (
    "professional_account_id" UUID        PRIMARY KEY,
    "minimum"                 BIGINT      NOT NULL DEFAULT 0 CHECK ("minimum" >= 0),
    "created_at"              TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`;
// Les noms sont gardés : la commande reste lisible si un des deux comptes est supprimé
export const SQL_COMMANDES_CONFRERES = `
  CREATE TABLE IF NOT EXISTS "commandes_confreres" (
    "id"           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    "lien_id"      UUID         NOT NULL,
    "acheteur"     UUID         NOT NULL,
    "vendeur"      UUID         NOT NULL,
    "nom_acheteur" VARCHAR(255) NOT NULL,
    "nom_vendeur"  VARCHAR(255) NOT NULL,
    "articles"     JSONB        NOT NULL,
    "sous_total"   BIGINT       NOT NULL CHECK ("sous_total" > 0),
    "remise"       BIGINT       NOT NULL DEFAULT 0 CHECK ("remise" >= 0 AND "remise" < "sous_total"),
    "recu"         BIGINT       NOT NULL DEFAULT 0 CHECK ("recu" >= 0),
    "note"         TEXT,
    "raison"       TEXT,
    "statut"       VARCHAR(20)  NOT NULL DEFAULT 'envoyee',
    "tenant_code"  VARCHAR(100),
    "created_at"   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    "updated_at"   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
  );`;
export const INDEX_COMMANDES_CONFRERES = [
  'CREATE INDEX IF NOT EXISTS idx_cmd_confreres_acheteur ON "commandes_confreres" ("acheteur", "created_at" DESC);',
  'CREATE INDEX IF NOT EXISTS idx_cmd_confreres_vendeur ON "commandes_confreres" ("vendeur", "created_at" DESC);',
];
export const ensureCommandesConfreres = () => uneSeuleFois('commandes_confreres', async () => {
  for (const sql of [SQL_CATALOGUES_CONFRERES, SQL_COMMANDES_CONFRERES, ...INDEX_COMMANDES_CONFRERES]) await sequelize.query(sql);
});

const lire = async (sql, replacements) => sequelize.query(sql, { replacements, type: 'SELECT' });
/** Erreur montrée telle quelle à l'utilisateur. */
export class Refus extends Error {
  constructor(message, status = 400, code) { super(message); this.status = status; this.code = code; }
}

// Produits vendus à un confrère : le prix de gros d'abord, sinon le prix de vente
const PRODUITS = {
  supplier: { table: 'supplier_products', prix: 'COALESCE(NULLIF(prix_gros, 0), prix_detail)' },
  producer: { table: 'producer_products', prix: 'prix_unitaire' },
  commerce: { table: 'commerce_products', prix: 'prix_vente' },
  vendor: { table: 'retailer_products', prix: 'prix_vente' },
};
export const peutVendre = async (compte) => !!PRODUITS[compte?.type] && !!compte.tenant_code && (await compteAGestionInterne(compte));

export async function catalogueDe(compteId) {
  const [c] = await lire('SELECT minimum FROM confreres_catalogues WHERE professional_account_id = :id', { id: compteId });
  return c ? { minimum: Number(c.minimum) } : null;
}
export async function reglerCatalogue(compte, { ouvert, minimum }) {
  if (ouvert && !(await peutVendre(compte))) throw new Refus('Votre formule ou votre métier n\'a pas de liste de produits à vendre.', 403);
  await sequelize.query(ouvert
    ? `INSERT INTO confreres_catalogues (professional_account_id, minimum) VALUES (:id, :minimum)
       ON CONFLICT (professional_account_id) DO UPDATE SET minimum = :minimum`
    : 'DELETE FROM confreres_catalogues WHERE professional_account_id = :id', { replacements: { id: compte.id, minimum } });
}

/** Le vendeur d'une relation acceptée, catalogue ouvert ; sinon refus. */
async function vendeurDuLien(moi, lienId) {
  const lien = await lireLien(lienId);
  const ferme = new Refus("Cet établissement n'a pas ouvert son catalogue.", 404);
  if (!lien || lien.statut !== 'accepted' || ![lien.de, lien.vers].includes(moi.id)) throw ferme;
  const vendeur = await ProfessionalAccount.findByPk(lien.de === moi.id ? lien.vers : lien.de, { attributes: { exclude: ['photo', 'photoFacade', 'justificatifDocument'] } });
  const catalogue = vendeur && await catalogueDe(vendeur.id);
  if (!catalogue || !estJoignable(vendeur) || !(await peutVendre(vendeur))) throw ferme;
  return { vendeur, ...catalogue };
}

async function produitsEnVente(vendeur, ids) {
  const { table, prix } = PRODUITS[vendeur.type];
  const lignes = await lire(
    `SELECT id, nom, categorie, unite, ROUND(${prix}) AS prix FROM ${table}
      WHERE tenant_code = :code AND is_active = true AND ${prix} > 0 ${ids ? 'AND id IN (:ids)' : ''} ORDER BY nom, id LIMIT 2000`,
    { code: vendeur.tenant_code, ids });
  return lignes.map((p) => ({ ...p, prix: Number(p.prix) }));
}

/** Ce qu'un confrère voit : nom, catégorie, unité et prix. Jamais le stock. */
export async function voirCatalogue(moi, lienId) {
  const { vendeur, minimum } = await vendeurDuLien(moi, lienId);
  return { vendeur: vendeur.name, minimum, produits: await produitsEnVente(vendeur) };
}

export async function passerCommande(moi, { lienId, articles, total, note }) {
  const { vendeur, minimum } = await vendeurDuLien(moi, lienId);
  const voulus = new Map();
  for (const a of (Array.isArray(articles) ? articles : []).slice(0, 200)) {
    const [id, q] = [Number(a?.id), Number(a?.quantite)];
    if (!Number.isInteger(id) || id < 1 || id > 2_000_000_000 || !Number.isInteger(q) || q < 1 || q > 100_000) throw new Refus('Quantité invalide.');
    voulus.set(id, q);
  }
  if (!voulus.size) throw new Refus('Choisissez au moins un article.');
  const produits = await produitsEnVente(vendeur, [...voulus.keys()]);
  if (produits.length !== voulus.size) throw new Refus("Un article n'est plus disponible. Rechargez le catalogue.", 409);
  const lignes = produits.map((p) => ({ id: p.id, nom: p.nom, unite: p.unite, prix: p.prix, quantite: voulus.get(p.id), montant: p.prix * voulus.get(p.id) }));
  const sousTotal = lignes.reduce((t, l) => t + l.montant, 0);
  if (sousTotal !== Number(total)) throw new Refus('Un prix vient de changer. Rechargez le catalogue.', 409);
  if (sousTotal < minimum) throw new Refus(`Commande minimum chez cet établissement : ${minimum.toLocaleString('fr-FR')} GNF.`);
  if (sousTotal > TOTAL_MAX) throw new Refus('Cette commande est trop grande.');
  const valeurs = { lienId, moi: moi.id, vendeur: vendeur.id, nomA: moi.name, nomV: vendeur.name, articles: JSON.stringify(lignes), sousTotal, note: String(note || '').trim().slice(0, 500) || null };
  return toutOuRien(sequelize, async () => {
    // Bouton touché deux fois, ou réseau qui renvoie : une seule commande
    await sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:moi))', { replacements: valeurs });
    const [deja] = await lire(
      `SELECT id FROM commandes_confreres WHERE acheteur = :moi AND vendeur = :vendeur AND statut = 'envoyee'
          AND articles = CAST(:articles AS JSONB) AND created_at > NOW() - INTERVAL '1 minute'`, valeurs);
    if (deja) return deja.id;
    const [c] = await lire(
      `INSERT INTO commandes_confreres (lien_id, acheteur, vendeur, nom_acheteur, nom_vendeur, articles, sous_total, note)
       VALUES (:lienId, :moi, :vendeur, :nomA, :nomV, CAST(:articles AS JSONB), :sousTotal, :note) RETURNING id`, valeurs);
    apresEnregistrement(() => prevenirConfrere(vendeur.id, `« ${moi.name} » vous commande pour ${sousTotal.toLocaleString('fr-FR')} GNF : ${lignes.length} article(s).`, 'commandes'));
    return c.id;
  });
}

export const totalDe = (c) => Number(c.sous_total) - Number(c.remise);
export const numeroDe = (c) => String(c.id).slice(0, 6).toUpperCase();

/** Ce qui est montré : le stock du vendeur n'en sort jamais. */
export async function commandesDe(compteId) {
  const lignes = await lire(
    `SELECT c.*, l.statut AS lien FROM commandes_confreres c LEFT JOIN confreres_pro l ON l.id = c.lien_id
      WHERE :id IN (c.acheteur, c.vendeur) ORDER BY c.created_at DESC LIMIT 300`, { id: compteId });
  const vue = (c) => ({
    id: c.id, numero: numeroDe(c), lienId: c.lien === 'accepted' ? c.lien_id : null, autre: c.acheteur === compteId ? c.nom_vendeur : c.nom_acheteur,
    articles: c.articles.map(({ nom, unite, prix, quantite }) => ({ nom, unite, prix, quantite })),
    sousTotal: Number(c.sous_total), remise: Number(c.remise), total: totalDe(c), recu: Number(c.recu),
    note: c.note, raison: c.raison, statut: c.statut, date: c.created_at,
  });
  return { passees: lignes.filter((c) => c.acheteur === compteId).map(vue), recues: lignes.filter((c) => c.vendeur === compteId).map(vue) };
}

/** La commande, réservée jusqu'à la fin de l'opération. `cote` : 'acheteur' ou 'vendeur'. */
async function prendre(id, moi, cote, statuts) {
  const [c] = await lire(`SELECT * FROM commandes_confreres WHERE id = :id AND ${cote} = :moi FOR UPDATE`, { id, moi: moi.id });
  if (!c) throw new Refus('Commande introuvable.', 404);
  if (!statuts.includes(c.statut)) throw new Refus('Cette commande a déjà changé. Actualisez la page.', 409);
  return c;
}
const ecrire = (c, valeurs) => {
  Object.assign(c, valeurs);
  return sequelize.query(
    'UPDATE commandes_confreres SET statut = :statut, remise = :remise, recu = :recu, raison = :raison, tenant_code = :code, articles = CAST(:articles AS JSONB), updated_at = NOW() WHERE id = :id',
    { replacements: { id: c.id, statut: c.statut, remise: c.remise, recu: c.recu, raison: c.raison, code: c.tenant_code, articles: JSON.stringify(c.articles) } });
};
const annoncer = (compteId, texte) => apresEnregistrement(() => prevenirConfrere(compteId, texte, 'commandes'));
const gnf = (n) => `${Number(n).toLocaleString('fr-FR')} GNF`;

/** La remise est répartie sur les articles : la somme des lignes fait toujours le total. */
function repartir(articles, sousTotal, remise) {
  let reste = remise;
  articles.forEach((a, i) => {
    const plein = a.prix * a.quantite;
    const part = i === articles.length - 1 ? reste : Math.floor((remise / sousTotal) * plein);
    a.montant = plein - part;
    reste -= part;
  });
  // Un dernier article très peu cher ne descend pas sous zéro
  const dernier = articles.at(-1);
  if (dernier.montant < 0) { articles.reduce((x, y) => (y.montant > x.montant ? y : x)).montant += dernier.montant; dernier.montant = 0; }
}

async function accepter(moi, id, { remise, quandMeme }) {
  if (!(await peutVendre(moi))) throw new Refus('Votre formule ne permet plus de vendre à vos confrères.', 403);
  const { table } = PRODUITS[moi.type];
  await preparerVenteMoftal(moi.type);
  return toutOuRien(sequelize, async () => {
    const c = await prendre(id, moi, 'vendeur', ['envoyee']);
    const r = Number(remise || 0);
    if (!Number.isInteger(r) || r < 0 || r >= Number(c.sous_total)) throw new Refus('Remise invalide.');
    const manque = [];
    for (const a of [...c.articles].sort((x, y) => x.id - y.id)) {
      a.sorti = await sortirDuStock(table, { id: a.id, code: moi.tenant_code, quantite: a.quantite });
      a.stock = { table, id: a.id };
      if (a.sorti) await mouvementCommerce(table, moi.tenant_code, a.id, -a.sorti, 'commande confrère');
      if (a.sorti < a.quantite) manque.push(`${a.nom} (${a.sorti} sur ${a.quantite})`);
    }
    // Rien n'est gardé : l'opération entière est annulée
    if (manque.length && !quandMeme) throw new Refus(`Pas assez dans votre stock : ${manque.join(', ')}.`, 409, 'STOCK');
    repartir(c.articles, Number(c.sous_total), r);
    await ecrire(c, { statut: 'acceptee', remise: r, tenant_code: moi.tenant_code });
    await venteMoftalVersGestion({ ...c, motif: c.note }, moi, {
      numero: numeroDe(c), total: totalDe(c), source: SOURCE, titre: 'Commande confrère', type_paiement: 'confrere', recu: 0,
      client_nom: c.nom_acheteur.slice(0, 200), client_id: moi.type === 'supplier' ? await ficheClient('supplier', moi.tenant_code, { nom: c.nom_acheteur.trim() }) : null,
    });
    apresEnregistrement(() => synchroniserStock(table, moi.tenant_code));
    annoncer(c.acheteur, `« ${moi.name} » a accepté votre commande ${numeroDe(c)} : ${gnf(totalDe(c))}${r ? ` (remise de ${gnf(r)})` : ''}.`);
  });
}

const fermer = (cote, depuis, statut) => async (moi, id, { raison }) => toutOuRien(sequelize, async () => {
  const motif = String(raison || '').trim().slice(0, 300) || null;
  const c = await prendre(id, moi, cote, depuis);
  if (Number(c.recu) > 0) throw new Refus("Vous avez déjà reçu de l'argent pour cette commande. Rendez-le, remettez « reçu » à 0, puis annulez.", 409);
  const etaitAcceptee = c.statut !== 'envoyee';
  if (etaitAcceptee) {
    await preparerVenteMoftal();
    await rendreArticles(c, moi);
    await suivreVenteMoftal(c, 'a_rembourser', SOURCE);
  }
  await ecrire(c, { statut, raison: motif });
  annoncer(cote === 'vendeur' ? c.acheteur : c.vendeur, `« ${moi.name} » ${statut === 'refusee' ? 'ne peut pas fournir' : 'a annulé'} la commande ${numeroDe(c)}${motif ? ` : ${motif}` : '.'}`);
});

const expedier = (moi, id) => toutOuRien(sequelize, async () => {
  const c = await prendre(id, moi, 'vendeur', ['acceptee']);
  await ecrire(c, { statut: 'expediee' });
  await suivreVenteMoftal(c, 'recuperee', SOURCE);
  annoncer(c.acheteur, `Commande ${numeroDe(c)} envoyée par « ${moi.name} ». Confirmez quand vous l'avez reçue.`);
});

/** Somme TOTALE reçue à ce jour : une erreur se corrige en réécrivant le bon montant. */
const paiement = (moi, id, { recu }) => toutOuRien(sequelize, async () => {
  const c = await prendre(id, moi, 'vendeur', ['acceptee', 'expediee', 'recue']);
  const somme = Number(recu);
  if (recu === '' || recu == null || !Number.isInteger(somme) || somme < 0 || somme > totalDe(c)) throw new Refus(`Écrivez un montant entre 0 et ${gnf(totalDe(c))}.`);
  await ecrire(c, { recu: somme });
  await sequelize.query(
    `UPDATE commerce_sales SET montant_recu = :somme WHERE tenant_code = :code AND id IN
       (SELECT cible_id FROM gestion_liens WHERE source = '${SOURCE}' AND cible_table = 'commerce_sales' AND source_id LIKE :debut)`,
    { replacements: { somme, code: c.tenant_code, debut: `${c.id}:%` } });
  annoncer(c.acheteur, `« ${moi.name} » a reçu ${gnf(somme)} pour la commande ${numeroDe(c)}. ${somme < totalDe(c) ? `Reste à payer : ${gnf(totalDe(c) - somme)}.` : 'Tout est payé.'}`);
});

// ─── Réception : ranger les articles dans la gestion de l'acheteur ───────────

const RANGE = ['commerce', 'vendor', 'supplier'];
const peutRanger = async (moi) => RANGE.includes(moi.type) && (await peutVendre(moi));

/** Mes produits, et pour chaque article celui qui porte le même nom. null : pas de stock à remplir ici. */
export async function rangementDe(moi, id) {
  const [c] = await lire('SELECT articles FROM commandes_confreres WHERE id = :id AND acheteur = :moi', { id, moi: moi.id });
  if (!c) throw new Refus('Commande introuvable.', 404);
  if (!(await peutRanger(moi))) return null;
  const produits = await lire(`SELECT id, nom, unite FROM ${PRODUITS[moi.type].table} WHERE tenant_code = :code AND is_active = true ORDER BY nom, id LIMIT 2000`, { code: moi.tenant_code });
  const cle = (s) => String(s).trim().toLowerCase();
  return { produits, propose: c.articles.map((a) => produits.find((p) => cle(p.nom) === cle(a.nom))?.id || null) };
}

async function recevoir(moi, id, { rangement }) {
  const range = await peutRanger(moi);
  const choix = range && Array.isArray(rangement) ? rangement : [];
  const commerce = moi.type === 'commerce';
  if (choix.length && commerce) {
    const g = await import('../routes/commerce-management.js');
    await g.ensureCommerceExtras(); await g.ensureSuppliersTables();
  }
  return toutOuRien(sequelize, async () => {
    const c = await prendre(id, moi, 'acheteur', ['acceptee', 'expediee']);
    const code = moi.tenant_code;
    const faits = new Set();
    let fournisseur = null;
    for (const r of [...choix].sort((x, y) => Number(x?.produit) - Number(y?.produit))) {
      const a = Number.isInteger(r?.article) ? c.articles[r.article] : null;
      const [produit, quantite] = [Number(r?.produit), Number(r?.quantite)];
      if (!a || faits.has(r.article) || !Number.isInteger(produit) || produit < 1 || !Number.isInteger(quantite) || quantite < 1 || quantite > 10_000_000) throw new Refus('Quantité invalide.');
      faits.add(r.article);
      const [maj] = await lire(`UPDATE ${PRODUITS[moi.type].table} SET stock = COALESCE(stock, 0) + :quantite WHERE id = :produit AND tenant_code = :code RETURNING id`, { quantite, produit, code });
      if (!maj) throw new Refus('Produit introuvable.', 404);
      if (!commerce) continue;
      await mouvementCommerce('commerce_products', code, produit, quantite, 'achat_fournisseur');
      fournisseur ||= (await lire('SELECT id FROM commerce_suppliers WHERE tenant_code = :code AND LOWER(TRIM(nom)) = LOWER(TRIM(:nom)) AND is_active = true ORDER BY id LIMIT 1', { code, nom: c.nom_vendeur }))[0]
        || (await lire('INSERT INTO commerce_suppliers (tenant_code, nom) VALUES (:code, :nom) RETURNING id', { code, nom: c.nom_vendeur }))[0];
      await sequelize.query(
        'INSERT INTO commerce_purchases (tenant_code, supplier_id, product_id, quantite, prix_unitaire, total) VALUES (:code, :f, :produit, :quantite, :pu, :total)',
        { replacements: { code, f: fournisseur.id, produit, quantite, pu: Math.round(a.montant / quantite), total: a.montant } });
    }
    await ecrire(c, { statut: 'recue' });
    await suivreVenteMoftal(c, 'livree', SOURCE);
    if (faits.size) apresEnregistrement(() => synchroniserStock(PRODUITS[moi.type].table, code));
    annoncer(c.vendeur, `« ${moi.name} » a bien reçu la commande ${numeroDe(c)}.`);
  });
}

export const ACTIONS_COMMANDE = {
  accepter, expedier, paiement, recevoir,
  refuser: fermer('vendeur', ['envoyee'], 'refusee'),
  annuler: fermer('acheteur', ['envoyee'], 'annulee'),
  'annuler-vente': fermer('vendeur', ['acceptee', 'expediee'], 'annulee'),
};
