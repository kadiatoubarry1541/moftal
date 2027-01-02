import express from 'express';
import { authenticate } from '../middleware/auth.js';
import ProWithdrawalRequest from '../models/ProWithdrawalRequest.js';
import ProfessionalAccount from '../models/ProfessionalAccount.js';
import ProfessionalWallet from '../models/ProfessionalWallet.js';
import { v4 as uuidv4 } from 'uuid';
import { avecAccesMoftalPay } from '../utils/compteMoftalPayPro.js';
import {
  RETRAIT_MIN, RETRAIT_MAX, RETRAIT_ANCIENNETE_MOIS, RETRAIT_DELAI_JOURS, COMMISSION_PCT,
  lireFraisPaiement, ecrireFraisPaiement, calculerRetrait, garderTaux, tauxDesDemandes,
} from '../utils/reglesMoftalPay.js';

const router = express.Router();
router.use(authenticate);

const fcfa = (n) => Number(n).toLocaleString('fr-FR');
const estAdmin = (u) => !!(u.isMasterAdmin || u.isAdmin || u.role === 'admin' || u.role === 'super-admin');

// Détail d'un retrait : taux gardé à la demande, sinon taux actuel (null si l'admin ne l'a pas encore écrit)
const detail = (d, taux, actuel) => {
  const pct = taux.get(String(d.id)) ?? actuel;
  return pct == null ? { fraisPct: null } : { fraisPct: pct, ...calculerRetrait(Number(d.montant), pct) };
};

// GET /api/withdrawal-requests/regles — règles et frais, affichés avant la demande
router.get('/regles', async (_req, res) => {
  try {
    res.json({ success: true, min: RETRAIT_MIN, max: RETRAIT_MAX, mois: RETRAIT_ANCIENNETE_MOIS, jours: RETRAIT_DELAI_JOURS, commissionPct: COMMISSION_PCT, fraisPct: await lireFraisPaiement() });
  } catch (e) { console.error('withdrawal-requests/regles:', e.message); res.status(500).json({ success: false, message: 'Erreur serveur.' }); }
});

// PUT /api/withdrawal-requests/admin/frais — l'admin écrit les frais de son contrat de paiement
router.put('/admin/frais', async (req, res) => {
  try {
    if (!estAdmin(req.user)) return res.status(403).json({ success: false, message: 'Accès réservé aux administrateurs.' });
    const pct = Number(String(req.body?.fraisPct ?? '').trim().replace(',', '.') || NaN);
    if (!(pct >= 0 && pct <= 20)) return res.status(400).json({ success: false, message: 'Écrivez un pourcentage entre 0 et 20.' });
    const arrondi = Math.round(pct * 100) / 100;
    await ecrireFraisPaiement(arrondi, req.user.numeroH);
    res.json({ success: true, fraisPct: arrondi });
  } catch (e) { console.error('withdrawal-requests/frais:', e.message); res.status(500).json({ success: false, message: 'Erreur serveur.' }); }
});

// ─────────────────────────────────────────────────────────
// POST /api/withdrawal-requests
// Le professionnel soumet une demande de retrait
// ─────────────────────────────────────────────────────────
router.post('/', async (req, res) => {
  try {
    const { proAccountId, motif, coordonneesPaiement } = req.body;
    const montant = Number(req.body.montant);
    const { numeroH, prenom, nomFamille } = req.user;
    if (!Number.isInteger(montant)) {
      return res.status(400).json({ success: false, message: 'Montant invalide.' });
    }

    if (!proAccountId || !montant || montant < RETRAIT_MIN) {
      return res.status(400).json({ success: false, message: `Le montant minimum de retrait est de ${fcfa(RETRAIT_MIN)} GNF.` });
    }

    const pro = await ProfessionalAccount.findOne({
      where: { id: proAccountId, ownerNumeroH: numeroH, status: 'approved' }
    });
    if (!pro) {
      return res.status(403).json({ success: false, message: 'Compte professionnel introuvable ou accès refusé.' });
    }

    // ── RÈGLE 1 : formule Gestion Interne, vendeur de l'Échange, ou argent déjà reçu ────
    if (!(await avecAccesMoftalPay([pro])).length) {
      return res.status(403).json({
        success: false,
        message: 'Les retraits font partie de Moftal Pay, inclus dans la formule Visibilité + Gestion Interne.'
      });
    }

    // ── RÈGLE 2 : L'établissement doit avoir 1 mois d'ancienneté sur la plateforme ──
    const ilYAUnMois = new Date();
    ilYAUnMois.setMonth(ilYAUnMois.getMonth() - RETRAIT_ANCIENNETE_MOIS);
    // (le modèle nomme la date de création « created_at » : « createdAt » était
    // toujours vide, et la règle ne bloquait jamais rien). Date introuvable = refus.
    const creeLe = new Date(pro.created_at ?? pro.getDataValue?.('created_at') ?? pro.createdAt ?? NaN);
    if (Number.isNaN(creeLe.getTime()) || creeLe > ilYAUnMois) {
      const dateEligible = new Date(Number.isNaN(creeLe.getTime()) ? Date.now() : creeLe.getTime());
      dateEligible.setMonth(dateEligible.getMonth() + RETRAIT_ANCIENNETE_MOIS);
      return res.status(403).json({
        success: false,
        message: `Retrait impossible. Votre établissement doit être actif depuis au moins ${RETRAIT_ANCIENNETE_MOIS} mois sur la plateforme. Vous serez éligible le ${dateEligible.toLocaleDateString('fr-FR')}.`
      });
    }

    // ── RÈGLE 3 : Maximum 10 000 000 GNF par retrait ───────────────────────────
    if (montant > RETRAIT_MAX) {
      return res.status(400).json({
        success: false,
        message: `Le montant maximum par retrait est de ${fcfa(RETRAIT_MAX)} GNF.`
      });
    }

    // ── RÈGLE 4 : 1 seul retrait validé par semaine ───────────────────────────
    const { Op } = await import('sequelize');
    const retraitRecent = await ProWithdrawalRequest.findOne({
      where: { proAccountId, statut: 'valide', valideAt: { [Op.gte]: new Date(Date.now() - RETRAIT_DELAI_JOURS * 864e5) } },
      order: [['valideAt', 'DESC']],
    });
    if (retraitRecent) {
      const prochain = new Date(new Date(retraitRecent.valideAt).getTime() + RETRAIT_DELAI_JOURS * 864e5);
      return res.status(400).json({
        success: false,
        message: `Un seul retrait par semaine. Prochain retrait possible à partir du ${prochain.toLocaleDateString('fr-FR')}.`
      });
    }

    const fraisPct = await lireFraisPaiement();

    // ── RÈGLES 5 et 6, et création : dans une transaction, compte verrouillé ──
    // (deux demandes envoyées en même temps ne passent plus toutes les deux)
    const receiptRef = `MF-RET-${uuidv4().slice(0, 8).toUpperCase()}`;
    const resultat = await ProWithdrawalRequest.sequelize.transaction(async (transaction) => {
      const wallet = await ProfessionalWallet.findOne({ where: { proAccountId: pro.id }, transaction, lock: transaction.LOCK.UPDATE });
      if (!wallet || Number(wallet.solde) < montant) {
        return { erreur: `Solde insuffisant. Disponible : ${Number(wallet?.solde || 0).toLocaleString()} GNF` };
      }
      const demandeExistante = await ProWithdrawalRequest.findOne({
        where: { proAccountId, statut: 'en_attente' }, transaction
      });
      if (demandeExistante) {
        return { erreur: 'Une demande de retrait est déjà en attente. Attendez la décision de l\'administrateur.' };
      }
      const demande = await ProWithdrawalRequest.create({
        proAccountId,
        proAccountName: pro.name,
        proAccountType: pro.type,
        proLogoUrl: pro.photo || null,
        ownerNumeroH: numeroH,
        ownerNom: `${prenom || ''} ${nomFamille || ''}`.trim(),
        montant,
        motif: motif || null,
        coordonneesPaiement: coordonneesPaiement || null,
        receiptRef
      }, { transaction });
      await garderTaux(demande.id, fraisPct, transaction);
      // Numéro gardé dans le portefeuille : il est proposé au prochain retrait
      const numero = String(coordonneesPaiement || '').trim();
      if (numero && numero.length <= 50) await ProfessionalWallet.update({ orangeMoneyNumero: numero }, { where: { proAccountId }, transaction });
      return { demande };
    });
    if (resultat.erreur) return res.status(400).json({ success: false, message: resultat.erreur });
    const demande = resultat.demande;

    res.json({
      success: true,
      message: 'Votre demande de retrait a été envoyée. L\'administrateur la traitera dans les plus brefs délais.',
      demandeId: demande.id,
      receiptRef
    });
  } catch (err) {
    console.error('withdrawal-requests/create:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ─────────────────────────────────────────────────────────
// GET /api/withdrawal-requests/mes-demandes
// Le professionnel voit ses propres demandes
// ─────────────────────────────────────────────────────────
router.get('/mes-demandes', async (req, res) => {
  try {
    const { numeroH } = req.user;
    const demandes = await ProWithdrawalRequest.findAll({
      where: { ownerNumeroH: numeroH },
      order: [['created_at', 'DESC']],
      limit: 20
    });

    const [taux, actuel] = [await tauxDesDemandes(demandes.map((d) => d.id)), await lireFraisPaiement()];
    res.json({
      success: true,
      demandes: demandes.map(d => ({
        ...detail(d, taux, actuel),
        id:                  d.id,
        proAccountId:        d.proAccountId,
        ownerNom:            d.ownerNom,
        proAccountName:      d.proAccountName,
        proAccountType:      d.proAccountType,
        proLogoUrl:          d.proLogoUrl,
        montant:             Number(d.montant),
        motif:               d.motif,
        coordonneesPaiement: d.coordonneesPaiement,
        statut:              d.statut,
        raisonRejet:         d.raisonRejet,
        receiptRef:          d.receiptRef,
        valideParNom:        d.valideParNom,
        valideAt:            d.valideAt,
        creeLe:              d.created_at
      }))
    });
  } catch (err) {
    console.error('withdrawal-requests/mes-demandes:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ─────────────────────────────────────────────────────────
// GET /api/withdrawal-requests/admin/toutes
// ADMIN SEULEMENT — Voir toutes les demandes en attente
// ─────────────────────────────────────────────────────────
router.get('/admin/toutes', async (req, res) => {
  try {
    const { isMasterAdmin, isAdmin, role } = req.user;
    if (!isMasterAdmin && !isAdmin && role !== 'admin' && role !== 'super-admin') {
      return res.status(403).json({ success: false, message: 'Accès réservé aux administrateurs.' });
    }

    const demandes = await ProWithdrawalRequest.findAll({
      order: [['created_at', 'DESC']],
      limit: 100
    });

    const [taux, actuel] = [await tauxDesDemandes(demandes.map((d) => d.id)), await lireFraisPaiement()];
    res.json({
      success: true,
      demandes: demandes.map(d => ({
        ...detail(d, taux, actuel),
        id:                  d.id,
        proAccountId:        d.proAccountId,
        proAccountName:      d.proAccountName,
        proAccountType:      d.proAccountType,
        proLogoUrl:          d.proLogoUrl,
        ownerNumeroH:        d.ownerNumeroH,
        ownerNom:            d.ownerNom,
        montant:             Number(d.montant),
        motif:               d.motif,
        coordonneesPaiement: d.coordonneesPaiement,
        statut:              d.statut,
        raisonRejet:         d.raisonRejet,
        receiptRef:          d.receiptRef,
        valideParNom:        d.valideParNom,
        valideAt:            d.valideAt,
        creeLe:              d.created_at
      }))
    });
  } catch (err) {
    console.error('withdrawal-requests/admin/toutes:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ─────────────────────────────────────────────────────────
// PUT /api/withdrawal-requests/admin/:id/valider
// ADMIN — Valider une demande de retrait + générer reçu
// ─────────────────────────────────────────────────────────
router.put('/admin/:id/valider', async (req, res) => {
  try {
    const { isMasterAdmin, isAdmin, role, prenom, nomFamille, numeroH } = req.user;
    if (!isMasterAdmin && !isAdmin && role !== 'admin' && role !== 'super-admin') {
      return res.status(403).json({ success: false, message: 'Accès réservé aux administrateurs.' });
    }

    // Frais du service de paiement + 1 % : sans ce taux, Moftal pourrait perdre de l'argent
    const fraisPct = (await tauxDesDemandes([req.params.id])).get(String(req.params.id)) ?? await lireFraisPaiement();
    if (fraisPct == null) return res.status(409).json({ success: false, message: 'Écrivez d\'abord les frais de votre service de paiement, en haut de cette page.' });

    // Validation dans une transaction : demande et compte verrouillés, solde
    // revérifié. Deux clics (ou deux admins) ne débitent jamais deux fois, et
    // un solde ne devient jamais négatif.
    const verdict = await ProWithdrawalRequest.sequelize.transaction(async (transaction) => {
      const d = await ProWithdrawalRequest.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!d) return { statut: 404, message: 'Demande introuvable.' };
      if (d.statut !== 'en_attente') return { statut: 400, message: 'Cette demande a déjà été traitée.' };
      const m = Number(d.montant);
      const wallet = await ProfessionalWallet.findOne({ where: { proAccountId: d.proAccountId }, transaction, lock: transaction.LOCK.UPDATE });
      if (!wallet || Number(wallet.solde) < m) {
        return { statut: 400, message: `Solde insuffisant pour ce retrait (disponible : ${Number(wallet?.solde || 0).toLocaleString()} GNF).` };
      }
      await wallet.update({
        solde:       Number(wallet.solde) - m,
        totalRetire: Number(wallet.totalRetire) + m
      }, { transaction });
      await d.update({
        statut:       'valide',
        validePar:    numeroH,
        valideParNom: `${prenom || ''} ${nomFamille || ''}`.trim(),
        valideAt:     new Date()
      }, { transaction });
      await garderTaux(d.id, fraisPct, transaction);
      // Commission du retrait : comptée dans les revenus de la plateforme
      await ProWithdrawalRequest.sequelize.query(
        `INSERT INTO platform_commissions (source_type, source_ref, montant_brut, taux, commission, payeur_numero_h)
         VALUES ('retrait_pro', :ref, :brut, 1, :commission, :payeur)`,
        { replacements: { ref: d.receiptRef, brut: m, commission: calculerRetrait(m, fraisPct).commission, payeur: d.ownerNumeroH }, transaction }
      );
      return { statut: 200, demande: d };
    });
    if (verdict.statut !== 200) return res.status(verdict.statut).json({ success: false, message: verdict.message });
    const demande = verdict.demande;

    const montant = Number(demande.montant);
    const { frais, commission, net: montantNet } = calculerRetrait(montant, fraisPct);
    const numOM = demande.coordonneesPaiement;

    const reçuData = {
      id:                  demande.receiptRef,
      type:                'retrait_pro',
      montant,
      montantNet,
      commission,
      frais,
      date:                new Date().toISOString(),
      acteurNom:           demande.ownerNom,
      beneficiaireNom:     demande.proAccountName,
      beneficiaireContact: numOM,
      description:         demande.motif || 'Retrait professionnel validé',
      proNom:              demande.proAccountName,
      logoUrl:             demande.proLogoUrl,
    };

    res.json({
      success: true,
      message: `Demande validée. Envoyez manuellement ${fcfa(montantNet)} GNF vers Orange Money ${numOM} pour ${demande.proAccountName}. (Frais de paiement ${fraisPct} % : ${fcfa(frais)} GNF, commission 1 % : ${fcfa(commission)} GNF)`,
      reçu: reçuData
    });
  } catch (err) {
    console.error('withdrawal-requests/admin/valider:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ─────────────────────────────────────────────────────────
// PUT /api/withdrawal-requests/admin/:id/rejeter
// ADMIN — Rejeter une demande de retrait
// ─────────────────────────────────────────────────────────
router.put('/admin/:id/rejeter', async (req, res) => {
  try {
    const { isMasterAdmin, isAdmin, role, prenom, nomFamille, numeroH } = req.user;
    if (!isMasterAdmin && !isAdmin && role !== 'admin' && role !== 'super-admin') {
      return res.status(403).json({ success: false, message: 'Accès réservé aux administrateurs.' });
    }

    const { raisonRejet } = req.body;
    const demande = await ProWithdrawalRequest.findByPk(req.params.id);
    if (!demande) return res.status(404).json({ success: false, message: 'Demande introuvable.' });
    if (demande.statut !== 'en_attente') {
      return res.status(400).json({ success: false, message: 'Cette demande a déjà été traitée.' });
    }

    // Seulement si elle attend encore : une validation faite au même instant
    // (compte déjà débité) n'est jamais transformée en refus.
    const [nb] = await ProWithdrawalRequest.update({
      statut: 'rejete',
      validePar: numeroH,
      valideParNom: `${prenom || ''} ${nomFamille || ''}`.trim(),
      valideAt: new Date(),
      raisonRejet: raisonRejet || null
    }, { where: { id: demande.id, statut: 'en_attente' } });
    if (nb !== 1) return res.status(409).json({ success: false, message: 'Cette demande vient d\'être traitée.' });

    res.json({
      success: true,
      message: `Demande de retrait de ${demande.proAccountName} rejetée.`
    });
  } catch (err) {
    console.error('withdrawal-requests/admin/rejeter:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

export default router;
