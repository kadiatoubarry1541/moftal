// Rendez-vous de Services et commandes d'Échanges → gestion interne du pro.
//
// Dès que le pro accepte, la fiche se crée toute seule dans le bon onglet, et le
// client d'un rendez-vous dans sa liste de clients : rien à recopier. Un lien (gestion_liens) garde
// la trace de ce qui a été créé : accepter deux fois ne crée jamais deux fiches, et
// une annulation ou une livraison met à jour la fiche déjà créée.
import { sequelize } from '../config/database.js';
import ProfessionalAccount from '../models/ProfessionalAccount.js';
import User from '../models/User.js';
import { compteAGestionInterne } from '../middleware/gestionAccessGuard.js';
import { uneSeuleFois } from '../utils/uneSeuleFois.js';
import { sortirDuStock } from '../utils/articlesVente.js';
import { synchroniserProduit } from './syncEchange.js';
import { horsOperation } from '../utils/transactionCommune.js';

// Chaque gestion est chargée seulement quand une fiche la concerne
const gestion = (nom) => import(`../routes/${nom}-management.js`);

const SELECT = sequelize.QueryTypes.SELECT;

const preparer = () => uneSeuleFois('versGestion', () => sequelize.query(`
  CREATE TABLE IF NOT EXISTS gestion_liens (
    id           SERIAL PRIMARY KEY,
    source       VARCHAR(20) NOT NULL,
    source_id    VARCHAR(64) NOT NULL,
    tenant_code  VARCHAR(50) NOT NULL,
    cible_table  VARCHAR(60),
    cible_id     INTEGER,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS gestion_liens_source ON gestion_liens (source, source_id);
`));

// Liste des clients de chaque métier ; uniqueNom : un seul client par nom (contrainte en base)
const CLIENTS = {
  beauty: { table: 'beauty_clients', uniqueNom: true },
  artisan: { table: 'artisan_clients', uniqueNom: true },
  lawyer: { table: 'juridique_clients', uniqueNom: true },
  legal_advisor: { table: 'juridique_clients', uniqueNom: true },
  vendor: { table: 'retailer_clients', uniqueNom: true },
  commerce: { table: 'commerce_clients' },
  supplier: { table: 'supplier_clients' },
  enterprise: { table: 'enterprise_clients' },
  security_agency: { table: 'security_clients' },
};

/** Le client dans la liste du pro : retrouvé par téléphone puis par nom, sinon créé. */
export async function ficheClient(type, code, { nom, telephone }, transaction) {
  const c = CLIENTS[type];
  if (!c || !nom) return null;
  const tel = String(telephone || '').slice(0, 50);
  const chiffres = tel.replace(/\D/g, '').slice(-9);
  const [existant] = await sequelize.query(
    `SELECT id, telephone FROM "${c.table}" WHERE tenant_code = :code AND (
       (:chiffres <> '' AND RIGHT(REGEXP_REPLACE(COALESCE(telephone, ''), '[^0-9]', '', 'g'), 9) = :chiffres)
       OR (LOWER(TRIM(nom)) = LOWER(:nom) ${c.uniqueNom ? '' : "AND (:chiffres = '' OR COALESCE(telephone, '') = '')"}))
     ORDER BY (LOWER(TRIM(nom)) = LOWER(:nom)) DESC, id LIMIT 1`,
    { replacements: { code, nom, chiffres }, type: SELECT, transaction }
  );
  if (existant) {
    // Un numéro déjà écrit par le pro n'est jamais remplacé
    await sequelize.query(
      `UPDATE "${c.table}" SET is_active = true, telephone = CASE WHEN COALESCE(telephone, '') = '' THEN :tel ELSE telephone END WHERE id = :id`,
      { replacements: { id: existant.id, tel }, transaction }
    );
    return existant.id;
  }
  const [cree] = await sequelize.query(
    `INSERT INTO "${c.table}" (tenant_code, nom, telephone) VALUES (:code, :nom, :tel) RETURNING id`,
    { replacements: { code, nom, tel }, type: SELECT, transaction }
  );
  return cree.id;
}

const inserer = async (table, valeurs, transaction) => {
  const cols = Object.keys(valeurs);
  const [ligne] = await sequelize.query(
    `INSERT INTO "${table}" (${cols.join(', ')}) VALUES (${cols.map((c) => `:${c}`).join(', ')}) RETURNING id`,
    { replacements: valeurs, type: SELECT, transaction }
  );
  return { table, id: ligne.id };
};

/** Crée la fiche une seule fois ; `creer` renvoie { table, id } ou null (client seulement). */
async function uneFois(source, sourceId, code, creer) {
  await preparer();
  return sequelize.transaction(async (t) => {
    const [pris] = await sequelize.query(
      `INSERT INTO gestion_liens (source, source_id, tenant_code) VALUES (:source, :sid, :code)
       ON CONFLICT (source, source_id) DO NOTHING RETURNING id`,
      { replacements: { source, sid: String(sourceId), code }, type: SELECT, transaction: t }
    );
    if (!pris) return false;
    const cible = await creer(t);
    await sequelize.query('UPDATE gestion_liens SET cible_table = :table, cible_id = :cible WHERE id = :id',
      { replacements: { table: cible?.table || null, cible: cible?.id || null, id: pris.id }, transaction: t });
    return true;
  });
}

async function lienDe(source, sourceId) {
  await preparer();
  const [lien] = await sequelize.query('SELECT * FROM gestion_liens WHERE source = :source AND source_id = :sid LIMIT 1',
    { replacements: { source, sid: String(sourceId) }, type: SELECT });
  return lien || null;
}

// Un échec ici n'annule pas la réponse donnée au client : il est écrit dans le
// journal et le pro est prévenu (la fonction renvoie false).
const sansBloquer = (quoi, fn) => async (...args) => {
  try { return await fn(...args); } catch (e) { console.error(`${quoi} → gestion :`, e.message); return false; }
};

// ─── RENDEZ-VOUS ─────────────────────────────────────────────────────────────

/** true : la fiche est dans la gestion. null : ce métier ou cette formule n'a rien à recevoir. */
export const rendezVousVersGestion = sansBloquer('Rendez-vous', async (compte, rdv) => {
  const code = compte?.tenant_code;
  const estClinique = ['clinic', 'health_worker'].includes(compte?.type);
  if (!code || !(CLIENTS[compte.type] || estClinique || compte.type === 'broker')) return null;
  if (!(await compteAGestionInterne(compte))) return null;
  if (CLIENTS[compte.type]?.table.startsWith('juridique')) await (await gestion('juridique')).preparerTablesJuridique();
  if (compte.type === 'broker') await (await gestion('immo')).preparerDemandesImmo();

  const date = rdv.appointmentDate || new Date().toISOString().slice(0, 10);
  const heure = String(rdv.appointmentTime || '').slice(0, 10);
  const service = String(rdv.service || '').trim();
  const note = `Rendez-vous pris sur Moftal${service ? ` : ${service}` : ''}`;
  const nom = String(rdv.patientName || 'Client').trim().slice(0, 200);

  await uneFois('rendez_vous', rdv.id, code, async (t) => {
    if (estClinique) {
      // Le dossier est retrouvé par le compte Moftal seulement : jamais par le nom
      // (deux patients peuvent porter le même nom).
      let [patient] = await sequelize.query('SELECT id FROM clinic_patients WHERE tenant_code = :code AND numero_h = :nh LIMIT 1',
        { replacements: { code, nh: rdv.patientNumeroH }, type: SELECT, transaction: t });
      if (!patient) {
        const u = await User.findByNumeroH(rdv.patientNumeroH);
        patient = await inserer('clinic_patients', {
          tenant_code: code, nom: u?.nomFamille || '—', prenom: u?.prenom || nom,
          numero_matricule: await (await gestion('clinic')).prochainMatricule(code, t), numero_h: rdv.patientNumeroH,
        }, t);
      }
      return inserer('clinic_appointments_mgmt', { tenant_code: code, patient_id: patient.id, service: service.slice(0, 100) || null, date_rdv: date, heure: heure || null, motif: note, statut: 'confirmed' }, t);
    }
    if (compte.type === 'broker') {
      return inserer('immo_demandes', { tenant_code: code, client_nom: nom, client_telephone: '', type_demande: 'visite', message: `${note} — le ${date.split('-').reverse().join('/')}${heure ? ` à ${heure}` : ''}` }, t);
    }
    const clientId = await ficheClient(compte.type, code, { nom }, t);
    if (compte.type === 'beauty') return inserer('beauty_bookings', { tenant_code: code, client_nom: nom, date_rdv: date, heure_rdv: heure, statut: 'confirme', notes: note }, t);
    if (CLIENTS[compte.type].table === 'juridique_clients') return inserer('juridique_bookings', { tenant_code: code, client_nom: nom, date_rdv: date, heure_rdv: heure, statut: 'confirme', notes: note }, t);
    if (compte.type === 'artisan') {
      return inserer('artisan_interventions', { tenant_code: code, client_id: clientId, titre: (service || 'Rendez-vous Moftal').slice(0, 300), date_debut: `${date} ${/^\d{1,2}:\d{2}$/.test(heure) ? heure : '00:00'}`, statut: 'confirmee', notes: note }, t);
    }
    return null;
  });
  return true;
});

/** Rendez-vous refusé après avoir été accepté : la fiche passe à « annulé ». */
export const annulerRendezVousGestion = sansBloquer('Annulation', async (rdvId) => {
  const ANNULE = { beauty_bookings: 'annule', juridique_bookings: 'annule', artisan_interventions: 'annulee', immo_demandes: 'annulee', clinic_appointments_mgmt: 'cancelled' };
  const lien = await lienDe('rendez_vous', rdvId);
  if (!lien || !ANNULE[lien.cible_table]) return null;
  await sequelize.query(`UPDATE "${lien.cible_table}" SET statut = :s WHERE id = :id AND tenant_code = :code`,
    { replacements: { s: ANNULE[lien.cible_table], id: lien.cible_id, code: lien.tenant_code } });
  return true;
});

// ─── COMMANDES D'ÉCHANGES ────────────────────────────────────────────────────

const TABLE_DU_TYPE = { commerce: 'commerce_products', vendor: 'retailer_products', supplier: 'supplier_products', producer: 'producer_products' };

/**
 * L'établissement qui a vendu : celui du produit s'il vient d'une gestion, sinon
 * le commerce du vendeur s'il n'en a qu'un (jamais un choix au hasard).
 */
export async function vendeurDeLaCommande(commande) {
  const [produit] = commande.product_id ? await sequelize.query(
    `SELECT to_jsonb(p)->>'source_gestion' AS source FROM exchange_products p WHERE id = :id LIMIT 1`,
    { replacements: { id: commande.product_id }, type: SELECT }
  ) : [];
  const [table, id] = String(produit?.source || '').split(':');
  if (Object.values(TABLE_DU_TYPE).includes(table) && +id) {
    const [p] = await sequelize.query(`SELECT tenant_code FROM "${table}" WHERE id = :id LIMIT 1`, { replacements: { id: +id }, type: SELECT });
    const compte = p && await ProfessionalAccount.findOne({ where: { tenant_code: p.tenant_code, status: 'approved' } });
    if (compte && TABLE_DU_TYPE[compte.type] === table) return { compte, produitId: +id };
  }
  const comptes = await ProfessionalAccount.findAll({ where: { ownerNumeroH: commande.seller_numero_h, type: Object.keys(TABLE_DU_TYPE), status: 'approved', isActive: true } });
  return comptes.length === 1 ? { compte: comptes[0], produitId: null } : { compte: null, produitId: null };
}

const nomAcheteur = (c) => String(c.buyer_nom || 'Client').trim().slice(0, 200);

/** À appeler après chaque changement de statut (acceptée, livrée, annulée). */
export const commandeVersGestion = sansBloquer('Commande', async (commande, statut) => {
  if (statut === 'annulee') {
    const lien = await lienDe('commande', commande.id);
    if (lien?.cible_table === 'supplier_orders') {
      await sequelize.query(`UPDATE supplier_orders SET statut = 'annulee' WHERE id = :id AND tenant_code = :code`, { replacements: { id: lien.cible_id, code: lien.tenant_code } });
    } else if (lien?.cible_table === 'producer_orders') {
      await (await gestion('producer')).changerStatutCommande(lien.tenant_code, lien.cible_id, 'annule');
    }
    return null;
  }
  const { compte, produitId } = await vendeurDeLaCommande(commande);
  const code = compte?.tenant_code;
  // Les montants des gestions sont en francs guinéens : une autre monnaie fausserait les comptes
  if (!code || !/^(fg|gnf)$/i.test(commande.currency || 'FG') || !(await compteAGestionInterne(compte))) return null;

  // Commande passée par Moftal : le pro voit quoi préparer, jamais qui est le client (règle 8).
  const prive = commande.par_moftal !== false;
  const client = prive ? { nom: 'Client Moftal', telephone: '' } : { nom: nomAcheteur(commande), telephone: commande.buyer_telephone };
  const fiche = (t) => (prive ? null : ficheClient(compte.type, code, client, t));
  const total = Math.round(+commande.total || 0);
  const note = [`Commande Échanges n° ${commande.id} : ${commande.quantite} × ${commande.product_title}`, !prive && commande.adresse && `Adresse : ${commande.adresse}`, !prive && commande.message].filter(Boolean).join(' — ');

  if (compte.type === 'supplier' || compte.type === 'producer') {
    await uneFois('commande', commande.id, code, async (t) => {
      const clientId = await fiche(t);
      return compte.type === 'supplier'
        ? inserer('supplier_orders', { tenant_code: code, client_nom: client.nom, client_id: clientId, montant_total: total, statut: 'en_cours', notes: note }, t)
        : inserer('producer_orders', { tenant_code: code, client_nom: client.nom, client_telephone: client.telephone, product_id: produitId, quantite: commande.quantite, montant_total: total, statut: 'en_attente', notes: note }, t);
    });
    if (statut === 'livree') {
      const lien = await lienDe('commande', commande.id);
      if (lien?.cible_table === 'supplier_orders') {
        await sequelize.query(`UPDATE supplier_orders SET statut = 'livree' WHERE id = :id AND tenant_code = :code`, { replacements: { id: lien.cible_id, code } });
      } else if (lien?.cible_table === 'producer_orders') {
        await (await gestion('producer')).changerStatutCommande(code, lien.cible_id, 'livre');
        if (produitId) await synchroniserProduit('producer_products', produitId, code).catch(() => {});
      }
    }
    return true;
  }

  // Commerce et vendeur : le client connu dès l'acceptation, la vente (et le stock) à la livraison
  if (!prive) {
    await uneFois('commande_client', commande.id, code, async (t) => ({ table: CLIENTS[compte.type].table, id: await fiche(t) }));
  }
  if (statut !== 'livree') return prive ? null : true;
  const estCommerce = compte.type === 'commerce';
  if (estCommerce) await (await gestion('commerce')).ensureCommerceExtras(); else await (await gestion('retailer')).preparerSorties();
  const ligne = { nom: commande.product_title, product_id: produitId, prix_unitaire: +commande.unit_price || 0, quantite: commande.quantite };
  await uneFois('commande', commande.id, code, async (t) => {
    const sorti = produitId ? await sortirDuStock(TABLE_DU_TYPE[compte.type], { id: produitId, code, quantite: commande.quantite }, t) : 0;
    if (estCommerce) {
      if (sorti) await (await gestion('commerce')).logStockMovement(code, produitId, -sorti, 'vente', t);
      return inserer('commerce_sales', { tenant_code: code, client_nom: client.nom, total, montant_recu: total, notes: note, items: JSON.stringify([{ ...ligne, sorti }]) }, t);
    }
    const vente = await inserer('retailer_sales', { tenant_code: code, client_nom: client.nom, total, notes: note }, t);
    await inserer('retailer_sale_items', { sale_id: vente.id, tenant_code: code, ...ligne, sous_total: total, sorti }, t);
    return vente;
  });
  if (produitId) await synchroniserProduit(TABLE_DU_TYPE[compte.type], produitId, code).catch(() => {});
  return true;
});

// ─── COMMANDES PAYÉES SUR MOFTAL (site du pro ou Échange) ────────────────────
// La vente s'écrit toute seule dans la gestion dès le paiement, puis suit la commande :
// prête, remise, annulée. Le pro n'a rien à recopier, et ne peut pas la compter deux fois.
// Le stock, lui, est sorti et rendu par utils/paiementsPro.js.

const VENTES_MOFTAL = { commerce: 'commerce', vendor: 'retailer', retailer: 'retailer', producer: 'producer', supplier: 'supplier', restaurant: 'restaurant' };

/** Tables et colonnes nécessaires, créées AVANT de toucher aux produits. */
export const preparerVenteMoftal = (type) => horsOperation(async () => {
  await preparer();
  if (type === 'commerce') await (await gestion('commerce')).ensureCommerceExtras();
  if (VENTES_MOFTAL[type] === 'retailer') await (await gestion('retailer')).preparerSorties();
  if (type === 'producer') await (await gestion('producer')).preparerSortiCommande();
  if (type === 'restaurant') await (await import('../routes/pro-public.js')).preparerColonnesCommandeSite();
});

/**
 * La vente dans la gestion, avec le paiement (même transaction) : tout, ou rien.
 * `articles` : { nom, prix, quantite, montant?, sorti, stock: { id } } ; `total` : la part du pro, sans la livraison.
 * Commande d'un confrère (commandesConfreres.js) : même chemin, au nom de l'établissement qui achète.
 */
export async function venteMoftalVersGestion(p, compte, {
  numero, total, source = 'paiement_pro', client_nom = 'Client Moftal', client_id = null, type_paiement = 'moftal_pay', recu = total, titre = 'Commande Moftal',
}) {
  const metier = VENTES_MOFTAL[compte.type];
  const code = compte.tenant_code;
  if (!metier || !code) return;
  const [etablissement] = await sequelize.query('SELECT 1 FROM management_tenants WHERE tenant_code = :code', { replacements: { code }, type: SELECT });
  if (!etablissement) return;
  const liste = p.articles.map((a) => `${a.quantite} × ${a.nom}`).join(', ');
  const note = [`${titre} N° ${numero}`, p.motif].filter(Boolean).join(' — ');
  const montant = (a) => a.montant ?? a.prix * a.quantite;
  const fiches = [];
  const ligne = (a) => ({ nom: String(a.nom).slice(0, 200), product_id: a.stock?.id || null, prix_unitaire: a.prix, quantite: a.quantite, sorti: a.sorti || 0 });

  if (metier === 'commerce') {
    fiches.push(await inserer('commerce_sales', { tenant_code: code, client_nom, total, montant_recu: recu, type_paiement, notes: note, items: JSON.stringify(p.articles.map(ligne)) }));
  } else if (metier === 'retailer') {
    const vente = await inserer('retailer_sales', { tenant_code: code, client_nom, total, type_paiement, notes: note });
    for (const a of p.articles) await inserer('retailer_sale_items', { sale_id: vente.id, tenant_code: code, ...ligne(a), sous_total: montant(a) });
    fiches.push(vente);
  } else if (metier === 'producer') {
    // Une fiche par produit : chaque commande du producteur ne porte que sur un produit
    for (const a of p.articles) {
      fiches.push(await inserer('producer_orders', { tenant_code: code, client_nom, client_telephone: '', product_id: a.stock?.id || null, quantite: a.quantite, montant_total: montant(a), statut: 'en_attente', notes: `${note} — ${a.nom}`, sorti: a.sorti || 0 }));
    }
  } else if (metier === 'supplier') {
    fiches.push(await inserer('supplier_orders', { tenant_code: code, client_nom, client_id, montant_total: total, statut: 'en_attente', notes: `${note} — ${liste}` }));
  } else {
    fiches.push(await inserer('resto_orders', {
      tenant_code: code, items: JSON.stringify(p.articles.map(({ nom, prix, quantite }) => ({ nom, prix, quantite }))), total,
      type_service: p.mode_service || 'emporter', type_paiement: 'moftal_pay', statut: 'nouvelle', client_nom, source: 'site',
      notes: [note, 'déjà payée', p.mode_service === 'livraison' && 'Moftal vient chercher'].filter(Boolean).join(' — '),
    }));
  }
  for (const [i, f] of fiches.entries()) {
    await sequelize.query('INSERT INTO gestion_liens (source, source_id, tenant_code, cible_table, cible_id) VALUES (:source, :sid, :code, :table, :id)',
      { replacements: { source, sid: `${p.id}:${i}`, code, table: f.table, id: f.id } });
  }
}

// Étape de la commande → statut de la fiche. « Partie » = remise au client ou prise par Moftal.
const PARTIE = ['recuperee', 'livree', 'validee'];
const STATUT_FICHE = {
  producer_orders: { prete: 'pret', partie: 'livre', annulee: 'annule' },
  supplier_orders: { prete: 'en_cours', partie: 'livree', annulee: 'annulee' },
  resto_orders: { prete: 'pret', partie: 'servi', annulee: 'annule' },
};

/** La fiche suit la commande. À appeler dans l'opération qui change l'étape. */
export async function suivreVenteMoftal(p, statut, source = 'paiement_pro') {
  const etape = statut === 'prete' ? 'prete' : PARTIE.includes(statut) ? 'partie' : statut === 'a_rembourser' ? 'annulee' : null;
  if (!etape) return;
  const liens = await sequelize.query("SELECT cible_table AS table, cible_id AS id FROM gestion_liens WHERE source = :source AND source_id LIKE :debut",
    { replacements: { source, debut: `${p.id}:%` }, type: SELECT });
  for (const { table, id } of liens) {
    const replacements = { id, code: p.tenant_code };
    if (STATUT_FICHE[table]) {
      const livraison = table === 'producer_orders' && etape === 'partie' ? ', date_livraison = COALESCE(date_livraison, NOW())' : '';
      await sequelize.query(`UPDATE ${table} SET statut = :s${livraison} WHERE id = :id AND tenant_code = :code`, { replacements: { ...replacements, s: STATUT_FICHE[table][etape] } });
    } else if (etape === 'annulee' && table === 'commerce_sales') {
      await sequelize.query('UPDATE commerce_sales SET annulee = true WHERE id = :id AND tenant_code = :code', { replacements });
    } else if (etape === 'annulee' && table === 'retailer_sales') {
      // Cette gestion n'a pas de vente « annulée » : elle est retirée, comme quand le pro la supprime
      await sequelize.query('DELETE FROM retailer_sale_items WHERE sale_id = :id AND tenant_code = :code', { replacements });
      await sequelize.query('DELETE FROM retailer_sales WHERE id = :id AND tenant_code = :code', { replacements });
    }
  }
}

/** La commande Moftal derrière une fiche de gestion : { source, id }, ou null. */
async function commandeDeLaFiche(table, id, code) {
  if (!/^\d{1,9}$/.test(String(id))) return null;
  await preparer();
  const [lien] = await sequelize.query(
    "SELECT source, source_id FROM gestion_liens WHERE source IN ('paiement_pro', 'commande_confrere') AND cible_table = :table AND cible_id = :id AND tenant_code = :code LIMIT 1",
    { replacements: { table, id: Number(id), code }, type: SELECT });
  return lien ? { source: lien.source, id: lien.source_id.split(':')[0] } : null;
}

const VENTE_MOFTAL = 'Cette vente vient d\'une commande payée sur Moftal : elle se met à jour toute seule. Ouvrez « Paiements et commandes reçus » pour la traiter.';

const VENTE_CONFRERE = 'Cette vente vient de la commande d\'un confrère : elle se met à jour toute seule. Ouvrez « Mes confrères », puis « Commandes », pour la traiter.';
const messageVente = (c) => (c.source === 'commande_confrere' ? VENTE_CONFRERE : VENTE_MOFTAL);
/** Message de refus si cette fiche suit une commande Moftal, sinon null. */
export async function refusVenteMoftal(table, id, code) {
  const c = await commandeDeLaFiche(table, id, code);
  return c && messageVente(c);
}

/**
 * À placer après la vérification d'accès, sur ce qui change une vente. Une vente Moftal ne se
 * modifie pas à la main (le client a payé) ; mais « prêt » dit ici prévient aussi Moftal et le client.
 */
export const garderVenteMoftal = (table) => async (req, res, next) => {
  try {
    const c = await commandeDeLaFiche(table, req.params.id, req.params.tenantCode);
    if (!c) return next();
    const statut = req.method === 'PATCH' ? req.body?.statut : null;
    if (['en_production', 'en_preparation'].includes(statut)) return next();
    if (c.source === 'paiement_pro' && statut && statut === STATUT_FICHE[table]?.prete) {
      const { commandePrete } = await import('../utils/paiementsPro.js');
      if (await commandePrete({ id: c.id })) return res.json({ success: true });
    }
    return res.status(409).json({ success: false, message: messageVente(c) });
  } catch (e) { console.error('Vente Moftal :', e.message); return res.status(500).json({ success: false, message: 'Erreur serveur' }); }
};
