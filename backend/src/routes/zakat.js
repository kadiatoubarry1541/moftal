import express from 'express';
import rateLimit from 'express-rate-limit';
import { cleLimite, validationLimite } from '../utils/cleLimite.js';
import { authenticate, requireAdmin, isProvisionalNumeroH, estAdminUtilisateur } from '../middleware/auth.js';
import { sequelize } from '../config/database.js';
import ProfessionalWallet from '../models/ProfessionalWallet.js';
import ProfessionalAccount from '../models/ProfessionalAccount.js';
import { groupesDuResponsable } from '../utils/responsablesAide.js';
import { notifier } from '../utils/notifier.js';
import { formuleAvecMoftalPay } from '../utils/compteMoftalPayPro.js';

const router = express.Router();

// ─── Création des tables au démarrage ─────────────────────────────────────────
async function ensureZakatTables() {
  try {
    // Table des personnes en difficulté (présentées par les chefs de famille, imams, chefs de quartier ou l'admin)
    await sequelize.query(`
      CREATE TABLE IF NOT EXISTS "zakat_poor_people" (
        "id"               UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
        "numero_h"         VARCHAR(50)   DEFAULT '',
        "prenom"           VARCHAR(100)  NOT NULL,
        "nom_famille"      VARCHAR(100)  NOT NULL,
        "age"              INTEGER       DEFAULT 0,
        "location"         VARCHAR(200)  DEFAULT '',
        "situation"        TEXT          DEFAULT '',
        "needs"            TEXT[]        DEFAULT '{}',
        "urgency"          VARCHAR(20)   DEFAULT 'medium' CHECK (urgency IN ('low','medium','high','critical')),
        "religion"         VARCHAR(50)   DEFAULT 'Islam',
        "phone"            VARCHAR(50),
        "address"          VARCHAR(300)  DEFAULT '',
        "family_size"      INTEGER       DEFAULT 1,
        "occupation"       VARCHAR(200),
        "health_condition" VARCHAR(300),
        "is_active"        BOOLEAN       DEFAULT true,
        "solde_recu"       DECIMAL(15,2) DEFAULT 0,
        "total_recu"       DECIMAL(15,2) DEFAULT 0,
        "verified_by"      VARCHAR(100)  DEFAULT 'admin',
        "created_at"       TIMESTAMPTZ   DEFAULT NOW(),
        "updated_at"       TIMESTAMPTZ   DEFAULT NOW()
      );
    `);

    // Table des comptes Zakat des donateurs (chaque utilisateur qui veut donner)
    await sequelize.query(`
      CREATE TABLE IF NOT EXISTS "zakat_comptes_donateurs" (
        "id"           UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
        "numero_h"     VARCHAR(50)   NOT NULL UNIQUE,
        "nom_donateur" VARCHAR(200)  DEFAULT '',
        "solde"        DECIMAL(15,2) DEFAULT 0 CHECK (solde >= 0),
        "total_depose" DECIMAL(15,2) DEFAULT 0,
        "total_donne"  DECIMAL(15,2) DEFAULT 0,
        "created_at"   TIMESTAMPTZ   DEFAULT NOW(),
        "updated_at"   TIMESTAMPTZ   DEFAULT NOW()
      );
    `);

    // Table de toutes les opérations Zakat (dépôts + dons + paiements pauvres)
    await sequelize.query(`
      CREATE TABLE IF NOT EXISTS "zakat_operations" (
        "id"              UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
        "type"            VARCHAR(30)   NOT NULL CHECK (type IN ('depot','don_au_pauvre','paiement_clinique','paiement_fournisseur','calcul_zakat')),
        "de_numero_h"     VARCHAR(50),
        "de_nom"          VARCHAR(200)  DEFAULT '',
        "vers_id"         VARCHAR(100),
        "vers_nom"        VARCHAR(200)  DEFAULT '',
        "montant"         DECIMAL(15,2) NOT NULL CHECK (montant > 0),
        "currency"        VARCHAR(10)   DEFAULT 'GNF',
        "description"     TEXT,
        "statut"          VARCHAR(20)   DEFAULT 'confirme',
        "created_at"      TIMESTAMPTZ   DEFAULT NOW()
      );
    `);

    // Table des calculs de zakat
    await sequelize.query(`
      CREATE TABLE IF NOT EXISTS "zakat_calculs" (
        "id"             UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
        "numero_h"       VARCHAR(50)   NOT NULL,
        "nom"            VARCHAR(200)  DEFAULT '',
        "patrimoine"     DECIMAL(20,2) NOT NULL CHECK (patrimoine >= 0),
        "montant_zakat"  DECIMAL(20,2) NOT NULL DEFAULT 0,
        "currency"       VARCHAR(10)   DEFAULT 'GNF',
        "est_paye"       BOOLEAN       DEFAULT false,
        "paye_le"        TIMESTAMPTZ,
        "created_at"     TIMESTAMPTZ   DEFAULT NOW()
      );
    `);

    await sequelize.query(`CREATE INDEX IF NOT EXISTS idx_zakat_don_numero_h ON "zakat_comptes_donateurs" ("numero_h");`).catch(() => {});
    await sequelize.query(`CREATE INDEX IF NOT EXISTS idx_zakat_ops_de ON "zakat_operations" ("de_numero_h");`).catch(() => {});

    // Ajouter solde_recu si la table existait sans cette colonne
    await sequelize.query(`ALTER TABLE "zakat_poor_people" ADD COLUMN IF NOT EXISTS "solde_recu" DECIMAL(15,2) DEFAULT 0;`).catch(() => {});
    // Accord de la personne : ses contacts sont donnés au donateur qui la choisit
    await sequelize.query(`ALTER TABLE "zakat_poor_people" ADD COLUMN IF NOT EXISTS "contact_partage" BOOLEAN NOT NULL DEFAULT false;`).catch(() => {});
    // Qui présente la personne : « famille:… », « mosquee:… », « quartier:… » (vide = l'admin)
    await sequelize.query(`ALTER TABLE "zakat_poor_people" ADD COLUMN IF NOT EXISTS "groupe" VARCHAR(120);`).catch(() => {});
    await sequelize.query(`ALTER TABLE "zakat_poor_people" ADD COLUMN IF NOT EXISTS "groupe_nom" VARCHAR(255);`).catch(() => {});
    // Retirée par l'admin : un responsable ne peut pas la remettre lui-même
    await sequelize.query(`ALTER TABLE "zakat_poor_people" ADD COLUMN IF NOT EXISTS "retire_par_admin" BOOLEAN NOT NULL DEFAULT false;`).catch(() => {});
    await sequelize.query(`ALTER TABLE "zakat_poor_people" ADD COLUMN IF NOT EXISTS "total_recu" DECIMAL(15,2) DEFAULT 0;`).catch(() => {});

  } catch (err) {
    console.warn('⚠️ ensureZakatTables:', err.message);
  }
}

ensureZakatTables();

// Toutes les routes nécessitent d'être connecté
router.use(authenticate);

// ─────────────────────────────────────────────────────────────────────────────
// SECTION DONATEUR — celui qui veut faire sa Zakat
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/zakat/mon-compte — voir son solde Zakat
router.get('/mon-compte', async (req, res) => {
  try {
    const { numeroH, prenom, nomFamille } = req.user;
    const nom = `${prenom || ''} ${nomFamille || ''}`.trim();

    // Compte pas encore mis à jour : aucun compte Zakat créé à son nom
    if (isProvisionalNumeroH(numeroH)) {
      return res.json({ success: true, profileIncomplete: true, compte: { solde: 0, totalDepose: 0, totalDonne: 0 }, operations: [] });
    }

    // Créer le compte s'il n'existe pas
    await sequelize.query(`
      INSERT INTO zakat_comptes_donateurs (numero_h, nom_donateur, created_at, updated_at)
      VALUES (:numeroH, :nom, NOW(), NOW())
      ON CONFLICT (numero_h) DO NOTHING
    `, { replacements: { numeroH, nom } });

    const [[compte]] = await sequelize.query(`
      SELECT solde, total_depose, total_donne FROM zakat_comptes_donateurs WHERE numero_h = :numeroH
    `, { replacements: { numeroH } });

    // Dernières opérations
    const [operations] = await sequelize.query(`
      SELECT type, de_nom, vers_nom, montant, description, created_at
      FROM zakat_operations
      WHERE de_numero_h = :numeroH
      ORDER BY created_at DESC LIMIT 20
    `, { replacements: { numeroH } });

    res.json({
      success: true,
      compte: {
        solde:       parseFloat(compte.solde)        || 0,
        totalDepose: parseFloat(compte.total_depose) || 0,
        totalDonne:  parseFloat(compte.total_donne)  || 0,
      },
      operations,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Le dépôt Zakat passe désormais par Djomy : le frontend (Zaka.tsx) appelle
// /api/djomy/initiate ou /api/djomy/gateway avec purpose='wallet_depot_zakat'.
// Le crédit du compte est effectué par handlePostPayment (payment.js) une fois
// le paiement confirmé — voir /api/zakat/mon-compte pour lire le solde à jour.

// Don de la main à la main (règle de la propriétaire) : le donateur choisit
// lui-même une personne dans la liste, reçoit son contact et lui donne directement.
// L'argent ne passe ni par Moftal ni par l'admin.
const limiteContacts = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20, // personne ne peut recopier toute la liste des numéros
  message: { success: false, message: 'Trop de demandes, réessayez plus tard.' },
  keyGenerator: cleLimite,
  validate: validationLimite,
});

// GET /api/zakat/pauvre/:id/contact — contact de la personne choisie (si elle est d'accord)
router.get('/pauvre/:id/contact', limiteContacts, async (req, res) => {
  try {
    const [[p]] = await sequelize.query(
      'SELECT phone, address, location, contact_partage FROM zakat_poor_people WHERE id = :id AND is_active = true',
      { replacements: { id: req.params.id } }
    );
    if (!p) return res.status(404).json({ success: false, message: "Cette personne n'est plus dans la liste." });
    if (!p.contact_partage || !p.phone) return res.json({ success: true, contact: null });
    res.json({ success: true, contact: { phone: p.phone, address: p.address || '', location: p.location || '' } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/zakat/don-direct/:id — le donateur note ce qu'il a remis lui-même.
// Simple historique : aucun solde ne bouge, puisque l'argent est déjà chez la personne.
router.post('/don-direct/:id', async (req, res) => {
  try {
    const m = Number(req.body?.montant);
    if (!Number.isInteger(m) || m <= 0 || m > 1e12) return res.status(400).json({ success: false, message: 'Montant invalide.' });
    const [[p]] = await sequelize.query('SELECT prenom, nom_famille FROM zakat_poor_people WHERE id = :id AND is_active = true', { replacements: { id: req.params.id } });
    if (!p) return res.status(404).json({ success: false, message: "Cette personne n'est plus dans la liste." });
    const nom = `${req.user.prenom || ''} ${req.user.nomFamille || ''}`.trim();
    await sequelize.query(`
      INSERT INTO zakat_operations (type, de_numero_h, de_nom, vers_id, vers_nom, montant, currency, description, statut, created_at)
      VALUES ('don_au_pauvre', :numeroH, :nom, :id, :vers, :m, 'GNF', 'Remis directement par le donateur', 'confirme', NOW())
    `, { replacements: { numeroH: req.user.numeroH, nom, id: req.params.id, vers: `${p.prenom} ${p.nom_famille}`, m } });
    res.json({ success: true, message: 'Votre don est noté. Merci !' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/zakat/donner-au-pauvre/:poorId — envoyer de l'argent à un pauvre
// INTERNE — gratuit — pas de passerelle de paiement
router.post('/donner-au-pauvre/:poorId', async (req, res) => {
  try {
    const { montant, description } = req.body;
    const { numeroH, prenom, nomFamille } = req.user;
    const { poorId } = req.params;

    if (!montant || parseFloat(montant) <= 0) {
      return res.status(400).json({ success: false, message: 'Montant invalide.' });
    }

    const m = parseFloat(parseFloat(montant).toFixed(2));
    const nomDonateur = `${prenom || ''} ${nomFamille || ''}`.trim();

    // Vérifier que la personne pauvre existe et est active
    const [[pauvre]] = await sequelize.query(`
      SELECT id, prenom, nom_famille FROM zakat_poor_people WHERE id = :poorId AND is_active = true
    `, { replacements: { poorId } });

    if (!pauvre) {
      return res.status(404).json({ success: false, message: 'Personne introuvable ou inactive.' });
    }

    // Débit du donateur, crédit du bénéficiaire et opération : tout ou rien
    // (une panne entre les deux ne fait plus disparaître l'argent)
    const nomPauvre = `${pauvre.prenom} ${pauvre.nom_famille}`;
    const debite = await sequelize.transaction(async (transaction) => {
      const [, meta] = await sequelize.query(`
        UPDATE zakat_comptes_donateurs
        SET solde = solde - :m, total_donne = total_donne + :m, updated_at = NOW()
        WHERE numero_h = :numeroH AND solde >= :m
      `, { replacements: { m, numeroH }, transaction });
      if ((meta?.rowCount ?? meta?.affectedRows ?? 0) === 0) return false;
      await sequelize.query(`
        UPDATE zakat_poor_people
        SET solde_recu = solde_recu + :m, total_recu = total_recu + :m, updated_at = NOW()
        WHERE id = :poorId
      `, { replacements: { m, poorId }, transaction });
      await sequelize.query(`
        INSERT INTO zakat_operations (type, de_numero_h, de_nom, vers_id, vers_nom, montant, currency, description, statut, created_at)
        VALUES ('don_au_pauvre', :numeroH, :nomDonateur, :poorId, :nomPauvre, :m, 'GNF', :desc, 'confirme', NOW())
      `, { replacements: { numeroH, nomDonateur, poorId, nomPauvre, m, desc: description || `Zakat de ${nomDonateur} → ${nomPauvre}` }, transaction });
      return true;
    });
    if (!debite) {
      return res.status(400).json({
        success: false,
        message: 'Solde Zakat insuffisant. Déposez d\'abord de l\'argent dans votre compte Zakat.'
      });
    }

    res.json({
      success: true,
      message: `${m.toLocaleString('fr-GN')} GNF envoyés à ${nomPauvre}. Que Allah accepte votre Zakat.`,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// SECTION PAUVRE — celui qui reçoit la Zakat
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/zakat/mon-solde-pauvre — pauvre voit son solde reçu
// L'utilisateur doit avoir son numeroH enregistré dans zakat_poor_people
router.get('/mon-solde-pauvre', async (req, res) => {
  try {
    const { numeroH } = req.user;

    const [[profil]] = await sequelize.query(`
      SELECT id, prenom, nom_famille, solde_recu, total_recu
      FROM zakat_poor_people
      WHERE numero_h = :numeroH AND is_active = true
    `, { replacements: { numeroH } });

    if (!profil) {
      return res.json({ success: true, inscrit: false, message: 'Vous n\'êtes pas inscrit comme bénéficiaire Zakat.' });
    }

    const [operations] = await sequelize.query(`
      SELECT type, de_nom, vers_nom, montant, description, created_at
      FROM zakat_operations
      WHERE vers_id = :poorId
      ORDER BY created_at DESC LIMIT 20
    `, { replacements: { poorId: profil.id } });

    res.json({
      success: true,
      inscrit: true,
      profil: {
        id: profil.id,
        prenom: profil.prenom,
        nomFamille: profil.nom_famille,
        soldeRecu: parseFloat(profil.solde_recu) || 0,
        totalRecu: parseFloat(profil.total_recu) || 0,
      },
      operations,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/zakat/payer-professionnel — pauvre paie une clinique ou un fournisseur
// INTERNE — gratuit — pas de passerelle de paiement
router.post('/payer-professionnel', async (req, res) => {
  try {
    const { montant, proAccountId, type, description } = req.body;
    // type = 'clinique' ou 'fournisseur'
    const { numeroH } = req.user;

    if (!montant || parseFloat(montant) <= 0) {
      return res.status(400).json({ success: false, message: 'Montant invalide.' });
    }
    if (!proAccountId) {
      return res.status(400).json({ success: false, message: 'Professionnel requis.' });
    }
    if (!['clinique', 'fournisseur'].includes(type)) {
      return res.status(400).json({ success: false, message: 'Type de paiement invalide. Choisir : clinique ou fournisseur.' });
    }

    const m = parseFloat(parseFloat(montant).toFixed(2));

    // Vérifier que l'utilisateur est bien un bénéficiaire Zakat
    const [[pauvre]] = await sequelize.query(`
      SELECT id, prenom, nom_famille, solde_recu FROM zakat_poor_people
      WHERE numero_h = :numeroH AND is_active = true
    `, { replacements: { numeroH } });

    if (!pauvre) {
      return res.status(403).json({ success: false, message: 'Vous n\'êtes pas inscrit comme bénéficiaire Zakat.' });
    }

    // Le professionnel est vérifié AVANT tout débit : compte approuvé et actif,
    // du secteur choisi (clinique → santé, fournisseur → alimentation). Sinon
    // l'argent de la Zakat pouvait partir vers n'importe quel compte.
    const proAccount = await ProfessionalAccount.findByPk(proAccountId);
    const typeAttendu = type === 'clinique' ? 'clinic' : 'supplier';
    if (!proAccount || proAccount.status !== 'approved' || proAccount.isActive === false || proAccount.type !== typeAttendu) {
      return res.status(404).json({ success: false, message: type === 'clinique' ? 'Clinique introuvable. Aucun débit effectué.' : 'Fournisseur introuvable. Aucun débit effectué.' });
    }
    // Sans Moftal Pay, le professionnel ne pourrait ni voir ni retirer cet argent
    if (!formuleAvecMoftalPay(proAccount.planType)) {
      return res.status(400).json({ success: false, message: `${proAccount.name} ne reçoit pas les paiements Moftal Pay. Aucun débit effectué.` });
    }

    // Débit du bénéficiaire, crédit du Moftal Pay Pro et opération : tout ou
    // rien, comptes verrouillés
    const typeOp = type === 'clinique' ? 'paiement_clinique' : 'paiement_fournisseur';
    const nomPauvre = `${pauvre.prenom} ${pauvre.nom_famille}`;
    const debite = await sequelize.transaction(async (transaction) => {
      const [, meta] = await sequelize.query(`
        UPDATE zakat_poor_people
        SET solde_recu = solde_recu - :m, updated_at = NOW()
        WHERE id = :poorId AND solde_recu >= :m
      `, { replacements: { m, poorId: pauvre.id }, transaction });
      if ((meta?.rowCount ?? meta?.affectedRows ?? 0) === 0) return false;

      let comptePro = await ProfessionalWallet.findOne({ where: { proAccountId }, transaction, lock: transaction.LOCK.UPDATE });
      if (!comptePro) {
        comptePro = await ProfessionalWallet.create({
          proAccountId,
          ownerNumeroH: proAccount.ownerNumeroH,
          nomPro:  proAccount.name,
          typePro: proAccount.type,
        }, { transaction });
      }
      await comptePro.update({
        solde:     Number(comptePro.solde)     + m,
        totalRecu: Number(comptePro.totalRecu) + m,
      }, { transaction });

      await sequelize.query(`
        INSERT INTO zakat_operations (type, de_numero_h, de_nom, vers_id, vers_nom, montant, currency, description, statut, created_at)
        VALUES (:typeOp, :numeroH, :nomPauvre, :proAccountId, :nomPro, :m, 'GNF', :desc, 'confirme', NOW())
      `, { replacements: {
        typeOp, numeroH, nomPauvre, proAccountId,
        nomPro: proAccount.name,
        m,
        desc: description || `Paiement ${type} depuis solde Zakat → ${proAccount.name}`
      }, transaction });
      return true;
    });
    if (!debite) {
      return res.status(400).json({
        success: false,
        message: `Solde Zakat insuffisant. Disponible : ${parseFloat(pauvre.solde_recu).toLocaleString('fr-GN')} GNF`
      });
    }

    res.json({
      success: true,
      gratuit: true,
      message: `${m.toLocaleString('fr-GN')} GNF payés à ${proAccount.name}. Paiement interne — aucun frais.`,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// ROUTES COMMUNES
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/zakat/poor-people — liste des personnes pauvres actives
router.get('/poor-people', async (req, res) => {
  try {
    const admin = estAdminUtilisateur(req.user);
    const [rows] = await sequelize.query(`
      SELECT id, numero_h, prenom, nom_famille, age, location, situation,
             needs, urgency, religion, phone, address, family_size,
             occupation, health_condition, is_active, solde_recu, total_recu,
             groupe_nom, created_at
      FROM zakat_poor_people
      WHERE is_active = true
      ORDER BY CASE urgency WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END, created_at DESC
    `);

    const people = rows.map(p => ({
      id: p.id,
      numeroH: p.numero_h,
      prenom: p.prenom,
      nomFamille: p.nom_famille,
      age: p.age,
      location: p.location,
      situation: p.situation,
      needs: p.needs || [],
      urgency: p.urgency,
      religion: p.religion,
      // Téléphone et adresse exacte d'une personne aidée : réservés à l'admin
      contactInfo: admin ? { phone: p.phone, address: p.address } : { phone: null, address: '' },
      familySize: p.family_size,
      occupation: p.occupation,
      healthCondition: p.health_condition,
      isActive: p.is_active,
      soldeRecu:  parseFloat(p.solde_recu)  || 0,
      totalRecu:  parseFloat(p.total_recu)  || 0,
      presentePar: p.groupe_nom || null,
      verifiedAt: p.created_at,
    }));

    res.json({ success: true, poorPeople: people });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/zakat/mes-dons — historique des dons du donateur connecté
router.get('/mes-dons', async (req, res) => {
  try {
    const [rows] = await sequelize.query(`
      SELECT id, type, de_nom, vers_nom, montant, currency, description, statut, created_at
      FROM zakat_operations
      WHERE de_numero_h = :numeroH AND type = 'don_au_pauvre'
      ORDER BY created_at DESC LIMIT 50
    `, { replacements: { numeroH: req.user.numeroH } });
    res.json({ success: true, dons: rows.map(r => ({ ...r, montant: parseFloat(r.montant) || 0 })) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/zakat/mes-calculs — mes calculs de zakat
router.get('/mes-calculs', async (req, res) => {
  try {
    const [rows] = await sequelize.query(`
      SELECT id, patrimoine, montant_zakat, currency, est_paye, paye_le, created_at
      FROM zakat_calculs WHERE numero_h = :numeroH ORDER BY created_at DESC LIMIT 20
    `, { replacements: { numeroH: req.user.numeroH } });
    res.json({ success: true, calculs: rows.map(r => ({ ...r, patrimoine: parseFloat(r.patrimoine), montantZakat: parseFloat(r.montant_zakat) })) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/zakat/calculer — calculer et enregistrer la zakat (2.5%)
router.post('/calculer', async (req, res) => {
  try {
    const { patrimoine, currency = 'GNF' } = req.body;
    if (patrimoine === undefined || isNaN(parseFloat(patrimoine)) || parseFloat(patrimoine) < 0) {
      return res.status(400).json({ success: false, message: 'Patrimoine invalide.' });
    }
    const p = parseFloat(patrimoine);
    const montantZakat = parseFloat((p * 0.025).toFixed(2));
    const nom = `${req.user.prenom || ''} ${req.user.nomFamille || ''}`.trim();

    await sequelize.query(`
      INSERT INTO zakat_calculs (numero_h, nom, patrimoine, montant_zakat, currency, created_at)
      VALUES (:numeroH, :nom, :p, :montantZakat, :currency, NOW())
    `, { replacements: { numeroH: req.user.numeroH, nom, p, montantZakat, currency: currency.toString().slice(0, 10) } });

    res.json({
      success: true,
      patrimoine: p,
      montantZakat,
      message: `Votre Zakat s'élève à ${montantZakat.toLocaleString('fr-GN')} ${currency} (2.5% de votre patrimoine).`,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// ROUTES ADMIN
// ─────────────────────────────────────────────────────────────────────────────

/** Fiche d'une personne en difficulté. */
async function lireFichePauvre(b = {}) {
  const texte = (v, max) => String(v ?? '').trim().slice(0, max);
  const f = {
    numeroH: texte(b.numeroH, 50), prenom: texte(b.prenom, 100), nomFamille: texte(b.nomFamille, 100),
    age: Math.max(0, parseInt(b.age) || 0), location: texte(b.location, 200), situation: texte(b.situation, 1000),
    needs: JSON.stringify((Array.isArray(b.needs) ? b.needs : String(b.needs ?? '').split(',')).map((n) => texte(n, 100)).filter(Boolean)),
    urgency: b.urgency || 'medium', religion: texte(b.religion, 50) || 'Islam',
    contactPartage: b.contactPartage === true,
    phone: texte(b.phone, 50) || null, address: texte(b.address, 300), familySize: Math.max(1, parseInt(b.familySize) || 1),
    occupation: texte(b.occupation, 200) || null, healthCondition: texte(b.healthCondition, 300) || null,
  };
  if (!f.prenom || !f.nomFamille || !f.location || !f.situation) return { erreur: 'Prénom, nom, localisation et situation sont requis.' };
  if (f.contactPartage && !f.phone) return { erreur: 'Écrivez le téléphone : le donateur en a besoin pour donner directement.' };
  if (f.age > 130) return { erreur: 'Âge invalide.' };
  if (!['low', 'medium', 'high', 'critical'].includes(f.urgency)) return { erreur: 'Niveau d\'urgence invalide.' };
  if (f.numeroH) {
    const [[membre]] = await sequelize.query('SELECT 1 AS ok FROM users WHERE numero_h = :n', { replacements: { n: f.numeroH } });
    if (!membre) return { erreur: 'Aucun membre avec ce NuméroH. Laissez vide si la personne n\'a pas de compte.' };
  }
  return { f };
}

// La même gestion pour l'admin (toute la liste) et pour un responsable (les
// personnes qu'il a présentées avec son groupe, jamais celles des autres).
async function chargerGroupes(req, res, next) {
  try {
    req.groupes = await groupesDuResponsable(req.user);
    next();
  } catch (err) {
    console.error('zakat/responsable:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
}
function responsableSeulement(req, res, next) {
  if (req.groupes.length) return next();
  res.status(403).json({ success: false, message: "Seuls les chefs de famille, les imams et les chefs de quartier peuvent présenter une personne." });
}
/** Condition SQL : tout pour l'admin, seulement ses groupes pour un responsable. */
const portee = (req) => (req.groupes ? ' AND groupe IN (:groupes)' : '');
const cles = (req) => (req.groupes ? { groupes: req.groupes.map((g) => g.cle) } : {});

/** Refus propres au groupe : un chef de famille ne présente que quelqu'un de sa famille. */
async function refusGroupe(f, groupe, id = null) {
  if (!f.numeroH) return null;
  if (groupe?.membres && !groupe.membres.includes(f.numeroH)) return "Cette personne n'est pas dans l'arbre de votre famille.";
  const [[deja]] = await sequelize.query(
    'SELECT 1 AS ok FROM zakat_poor_people WHERE numero_h = :n AND is_active = true AND (CAST(:id AS text) IS NULL OR id::text <> :id)',
    { replacements: { n: f.numeroH, id } }
  );
  return deja ? 'Cette personne est déjà dans la liste.' : null;
}

async function listerPersonnes(req, res) {
  try {
    const [rows] = await sequelize.query(`
      SELECT p.*, (SELECT COALESCE(SUM(o.montant), 0) FROM zakat_operations o WHERE o.type = 'don_au_pauvre' AND o.vers_id = p.id::text) AS dons
        FROM zakat_poor_people p WHERE true${portee(req)} ORDER BY p.is_active DESC, p.created_at DESC`, { replacements: cles(req) });
    res.json({
      success: true,
      ...(req.groupes ? { groupes: req.groupes.map(({ cle, type, nom }) => ({ cle, type, nom })) } : {}),
      personnes: rows.map((p) => ({
        id: p.id, numeroH: p.numero_h, prenom: p.prenom, nomFamille: p.nom_famille, age: p.age, location: p.location, situation: p.situation,
        needs: p.needs || [], urgency: p.urgency, religion: p.religion, phone: p.phone, address: p.address, familySize: p.family_size,
        occupation: p.occupation, healthCondition: p.health_condition, isActive: p.is_active, totalRecu: parseFloat(p.dons) || 0, solde: parseFloat(p.solde_recu) || 0,
        contactPartage: p.contact_partage === true, groupe: p.groupe || '', presentePar: p.groupe_nom || null, retireParAdmin: p.retire_par_admin === true,
      })),
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
}

async function ajouterPersonne(req, res) {
  try {
    const { f, erreur } = await lireFichePauvre(req.body);
    if (erreur) return res.status(400).json({ success: false, message: erreur });
    const groupe = req.groupes ? req.groupes.find((g) => g.cle === req.body.groupe) || (req.groupes.length === 1 ? req.groupes[0] : null) : null;
    if (req.groupes && !groupe) return res.status(400).json({ success: false, message: 'Choisissez au nom de qui vous présentez cette personne.' });
    const refus = await refusGroupe(f, groupe);
    if (refus) return res.status(400).json({ success: false, message: refus });
    const [[row]] = await sequelize.query(`
      INSERT INTO zakat_poor_people
        (numero_h, prenom, nom_famille, age, location, situation, needs, urgency, religion,
         phone, address, family_size, occupation, health_condition, contact_partage, verified_by, groupe, groupe_nom, created_at, updated_at)
      VALUES
        (:numeroH, :prenom, :nomFamille, :age, :location, :situation, ARRAY(SELECT jsonb_array_elements_text(CAST(:needs AS jsonb))), :urgency, :religion,
         :phone, :address, :familySize, :occupation, :healthCondition, :contactPartage, :verifiedBy, :groupe, :groupeNom, NOW(), NOW())
      RETURNING id
    `, { replacements: { ...f, verifiedBy: req.user.numeroH, groupe: groupe?.cle || null, groupeNom: groupe?.nom || null } });
    // La personne sait qu'elle est présentée, et par qui
    if (f.numeroH && f.numeroH !== req.user.numeroH) {
      await notifier(f.numeroH, 'zakat_presente', `${groupe?.nom || "L'administration"} vous a mis dans la liste des personnes à aider. Pas d'accord ? Demandez-lui de vous retirer.`, 'Liste des personnes à aider');
    }
    res.json({ success: true, message: 'Personne ajoutée.', id: row.id });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
}

/** Corriger une fiche, ou la remettre dans la liste. */
async function modifierPersonne(req, res) {
  try {
    const { f, erreur } = await lireFichePauvre(req.body);
    if (erreur) return res.status(400).json({ success: false, message: erreur });
    const [[fiche]] = await sequelize.query(`SELECT groupe, retire_par_admin FROM zakat_poor_people WHERE id::text = :id${portee(req)}`, { replacements: { id: req.params.id, ...cles(req) } });
    if (!fiche) return res.status(404).json({ success: false, message: 'Personne introuvable.' });
    if (req.groupes && fiche.retire_par_admin) return res.status(403).json({ success: false, message: "L'administration a retiré cette personne de la liste." });
    const refus = await refusGroupe(f, req.groupes?.find((g) => g.cle === fiche.groupe), req.params.id);
    if (refus) return res.status(400).json({ success: false, message: refus });
    await sequelize.query(`
      UPDATE zakat_poor_people SET numero_h = :numeroH, prenom = :prenom, nom_famille = :nomFamille, age = :age, location = :location,
        situation = :situation, needs = ARRAY(SELECT jsonb_array_elements_text(CAST(:needs AS jsonb))), urgency = :urgency, religion = :religion,
        phone = :phone, address = :address, family_size = :familySize, occupation = :occupation, health_condition = :healthCondition, contact_partage = :contactPartage,
        is_active = true, retire_par_admin = false, updated_at = NOW()
      WHERE id::text = :id
    `, { replacements: { ...f, id: req.params.id } });
    res.json({ success: true, message: 'Fiche enregistrée.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
}

async function retirerPersonne(req, res) {
  try {
    const [lignes] = await sequelize.query(
      `UPDATE zakat_poor_people SET is_active = false, retire_par_admin = retire_par_admin OR :parAdmin, updated_at = NOW() WHERE id::text = :id${portee(req)} RETURNING id`,
      { replacements: { id: req.params.id, parAdmin: !req.groupes, ...cles(req) } }
    );
    if (!lignes.length) return res.status(404).json({ success: false, message: 'Personne introuvable.' });
    res.json({ success: true, message: 'Personne retirée de la liste.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
}

// Responsables : chefs de famille, imams, chefs de quartier
router.get('/responsable/acces', chargerGroupes, (req, res) => res.json({ success: true, responsable: req.groupes.length > 0 }));
router.get('/responsable/pauvres', chargerGroupes, responsableSeulement, listerPersonnes);
router.post('/responsable/pauvre', chargerGroupes, responsableSeulement, ajouterPersonne);
router.put('/responsable/pauvre/:id', chargerGroupes, responsableSeulement, modifierPersonne);
router.delete('/responsable/pauvre/:id', chargerGroupes, responsableSeulement, retirerPersonne);

// Admin : toute la liste, y compris les personnes retirées
router.get('/admin/pauvres', requireAdmin, listerPersonnes);
router.post(['/admin/pauvre', '/admin/ajouter-pauvre'], requireAdmin, ajouterPersonne);
router.put('/admin/pauvre/:id', requireAdmin, modifierPersonne);
router.delete('/admin/pauvre/:id', requireAdmin, retirerPersonne);

// GET /api/zakat/admin/toutes-operations — Admin voit tout
router.get('/admin/toutes-operations', requireAdmin, async (req, res) => {
  try {
    const [rows] = await sequelize.query(`
      SELECT type, de_nom, vers_nom, montant, currency, description, statut, created_at
      FROM zakat_operations ORDER BY created_at DESC LIMIT 200
    `);
    res.json({ success: true, operations: rows });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/zakat/admin/crediter-pauvre — Admin crédite manuellement un pauvre (pour test ou aide directe)
router.post('/admin/crediter-pauvre', requireAdmin, async (req, res) => {
  try {
    const { poorId, montant, note } = req.body;
    if (!poorId || !montant || parseFloat(montant) <= 0) {
      return res.status(400).json({ success: false, message: 'ID et montant requis.' });
    }
    const m = parseFloat(parseFloat(montant).toFixed(2));

    // Solde et historique : tout ou rien, et seulement si la personne existe
    const credite = await sequelize.transaction(async (transaction) => {
      const [lignes] = await sequelize.query(`
        UPDATE zakat_poor_people SET solde_recu = solde_recu + :m, total_recu = total_recu + :m, updated_at = NOW()
        WHERE id = :poorId AND is_active = true RETURNING id
      `, { replacements: { m, poorId }, transaction });
      if (!lignes.length) return false;
      await sequelize.query(`
        INSERT INTO zakat_operations (type, de_numero_h, de_nom, vers_id, montant, currency, description, statut, created_at)
        VALUES ('don_au_pauvre', :adminH, 'Admin', :poorId, :m, 'GNF', :note, 'confirme', NOW())
      `, { replacements: { adminH: req.user.numeroH, poorId, m, note: note || 'Crédit admin direct' }, transaction });
      return true;
    });
    if (!credite) return res.status(404).json({ success: false, message: 'Bénéficiaire introuvable. Rien n\'a été crédité.' });

    res.json({ success: true, message: `${m.toLocaleString('fr-GN')} GNF crédités.` });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
