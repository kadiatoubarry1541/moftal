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
async function ficheClient(type, code, { nom, telephone }, transaction) {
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
