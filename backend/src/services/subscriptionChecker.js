/**
 * subscriptionChecker.js
 *
 * Vérifie chaque jour les abonnements professionnels et envoie des emails
 * automatiques via Brevo (secours : Gmail SMTP).
 *
 * Cas traités :
 *   J-3  → Email "Votre abonnement expire dans 3 jours"
 *   J+0  → Email "Coupure dans 24h" + passage du compte en 'overdue'
 *   Blocage définitif ('blocked') :
 *     - Vendeurs Échange (moftal_vendor) : J+1, aucun délai de grâce —
 *       ils doivent payer chaque mois, bloqués dès qu'ils ne payent pas.
 *     - Tous les autres comptes pro (Visibilité / Gestion Interne) : seulement
 *       après 3 MOIS sans paiement (délai de grâce), qu'il s'agisse de la fin
 *       de l'essai gratuit ou de la fin d'une période payée.
 *     - Jamais pour les testeurs (inscrits avant le lancement, voir
 *       utils/lancement.js) : seul l'admin peut suspendre leur compte.
 */

import { Op } from 'sequelize';
import ProfessionalAccount from '../models/ProfessionalAccount.js';
import User from '../models/User.js';
import { GRACE_MOIS_VISIBILITE } from '../middleware/gestionAccessGuard.js';
import { sequelize } from '../config/database.js';
import { DATE_LANCEMENT, estTesteur } from '../utils/lancement.js';
import {
  sendSubscriptionExpiringSoonEmail,
  sendSubscriptionCutoffWarningEmail,
  sendSubscriptionExpiredEmail,
} from './emailService.js';

// ─── Utilitaire : début et fin d'une journée ─────────────────────────────────

function dayRange(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const start = new Date(d); start.setHours(0, 0, 0, 0);
  const end   = new Date(d); end.setHours(23, 59, 59, 999);
  return { start, end };
}

// ─── Récupère l'email du compte pro (ou celui du propriétaire) ───────────────

async function resolveProEmail(account) {
  if (account.email) return { proEmail: account.email, proName: account.name };
  const owner = await User.findOne({ where: { numeroH: account.ownerNumeroH } });
  if (!owner?.email) return { proEmail: null, proName: account.name };
  const fullName = `${owner.prenom || ''} ${owner.nomFamille || ''}`.trim() || account.name;
  return { proEmail: owner.email, proName: fullName || account.name };
}

// ─── Vérification principale ──────────────────────────────────────────────────

// Une seule vérification par jour, même si le serveur redémarre plusieurs fois
// (avant, chaque redémarrage renvoyait les mêmes e-mails).
async function premiereFoisAujourdhui() {
  await sequelize.query(`CREATE TABLE IF NOT EXISTS taches_quotidiennes (nom VARCHAR(50) NOT NULL, jour DATE NOT NULL, PRIMARY KEY (nom, jour))`);
  const [lignes] = await sequelize.query(
    `INSERT INTO taches_quotidiennes (nom, jour) VALUES ('abonnements', CURRENT_DATE) ON CONFLICT DO NOTHING RETURNING nom`
  );
  return lignes.length > 0;
}

function finDeGrace(validUntil, account) {
  const fin = new Date(validUntil);
  if (account.type === 'moftal_vendor') fin.setDate(fin.getDate() + 1);
  else fin.setMonth(fin.getMonth() + GRACE_MOIS_VISIBILITE);
  return fin;
}

// Jour déjà traité par ce serveur : retenu en mémoire, pour ne pas réveiller la
// base Neon toutes les heures juste pour demander « déjà fait aujourd'hui ? »
// (Neon facture le temps où la base est éveillée). La base n'est donc consultée
// qu'une fois par jour (et au redémarrage du serveur).
let jourDejaTraite = null;
const aujourdhuiUTC = () => new Date().toISOString().slice(0, 10);

export async function runSubscriptionCheck() {
  const jour = aujourdhuiUTC();
  if (jourDejaTraite === jour) return;
  try {
    const premiereFois = await premiereFoisAujourdhui();
    jourDejaTraite = jour;
    if (!premiereFois) return;
  } catch (err) {
    console.error('❌ [SubscriptionChecker] Registre du jour :', err.message);
    return;
  }
  console.log(`\n📧 [SubscriptionChecker] Vérification quotidienne — ${new Date().toLocaleDateString('fr-FR')}`);

  try {
    // ── 1. Comptes expirant dans 3 jours → alerte préventive ─────────────────
    const { start: in3Start, end: in3End } = dayRange(3);
    const expiringSoon = await ProfessionalAccount.findAll({
      where: {
        subscriptionStatus: 'active',
        subscriptionValidUntil: { [Op.between]: [in3Start, in3End] },
      },
    });

    for (const account of expiringSoon) {
      const { proEmail, proName } = await resolveProEmail(account);
      if (!proEmail) continue;
      sendSubscriptionExpiringSoonEmail({
        proEmail,
        proName,
        expiresAt: account.subscriptionValidUntil,
        resteOuvert: account.type !== 'moftal_vendor',
      }).catch(err => console.error(`[J-3] ${account.name}:`, err.message));
      console.log(`  ⏰ J-3 → ${account.name} (${proEmail})`);
    }

    // ── 2. Comptes expirés (hier, ou pendant un arrêt du serveur) → overdue ──
    // Tous les comptes encore « actifs » dont la date est passée : un jour sans
    // vérification ne laisse plus un compte actif pour toujours.
    const { start: todayStart } = dayRange(0);
    const expiredYesterday = await ProfessionalAccount.findAll({
      where: {
        subscriptionStatus: 'active',
        subscriptionValidUntil: { [Op.lt]: todayStart },
      },
    });

    for (const account of expiredYesterday) {
      const { proEmail, proName } = await resolveProEmail(account);

      // Marquer comme 'overdue'
      await account.update({ subscriptionStatus: 'overdue' });

      if (!proEmail) continue;
      sendSubscriptionCutoffWarningEmail({
        proEmail,
        proName,
        expiredAt: account.subscriptionValidUntil,
        coupureLe: finDeGrace(account.subscriptionValidUntil, account),
        sansBlocage: estTesteur(account),
      }).catch(err => console.error(`[J+0 overdue] ${account.name}:`, err.message));
      console.log(`  🚨 Coupure 24h → ${account.name} (${proEmail})`);
    }

    // ── 3a. Vendeurs Échange en 'overdue' depuis hier → bloqués immédiatement ──
    // (aucun délai de grâce : ils doivent payer chaque mois pour publier)
    const { start: twoDaysAgoStart, end: twoDaysAgoEnd } = dayRange(-2);
    const toBlockVendeurs = await ProfessionalAccount.findAll({
      where: {
        type: 'moftal_vendor',
        subscriptionStatus: 'overdue',
        subscriptionValidUntil: { [Op.lt]: twoDaysAgoEnd },
      },
    });

    for (const account of toBlockVendeurs) {
      await account.update({ subscriptionStatus: 'blocked' });

      const { proEmail, proName } = await resolveProEmail(account);
      if (!proEmail) continue;
      sendSubscriptionExpiredEmail({
        proEmail,
        proName,
        expiredAt: account.subscriptionValidUntil,
      }).catch(err => console.error(`[blocked vendeur] ${account.name}:`, err.message));
      console.log(`  ❌ Bloqué (vendeur, sans délai) → ${account.name} (${proEmail})`);
    }

    // ── 3b. Visibilité / Gestion Interne : bloqués seulement après 3 MOIS ─────
    // sans paiement (délai de grâce), comptés depuis la fin de l'essai gratuit
    // ou depuis la fin de la dernière période payée.
    const graceCutoff = new Date();
    graceCutoff.setMonth(graceCutoff.getMonth() - GRACE_MOIS_VISIBILITE);

    const toBlockAutres = await ProfessionalAccount.findAll({
      where: {
        type: { [Op.ne]: 'moftal_vendor' },
        created_at: { [Op.gte]: DATE_LANCEMENT },
        subscriptionStatus: 'overdue',
        subscriptionValidUntil: { [Op.lt]: graceCutoff },
      },
    });

    for (const account of toBlockAutres) {
      await account.update({ subscriptionStatus: 'blocked' });

      const { proEmail, proName } = await resolveProEmail(account);
      if (!proEmail) continue;
      sendSubscriptionExpiredEmail({
        proEmail,
        proName,
        expiredAt: account.subscriptionValidUntil,
      }).catch(err => console.error(`[blocked] ${account.name}:`, err.message));
      console.log(`  ❌ Bloqué (3 mois d'impayé) → ${account.name} (${proEmail})`);
    }

    const toBlock = [...toBlockVendeurs, ...toBlockAutres];
    const total = expiringSoon.length + expiredYesterday.length + toBlock.length;
    console.log(`  ✅ Vérification terminée — ${total} compte(s) traité(s)\n`);
  } catch (err) {
    console.error('❌ [SubscriptionChecker] Erreur :', err.message);
  }
}

// ─── Démarrage du timer quotidien ─────────────────────────────────────────────

export function startSubscriptionChecker() {
  // Lancer immédiatement au démarrage du serveur
  runSubscriptionCheck();

  // Puis toutes les heures : la vérification ne tourne qu'une fois par jour
  // (registre en base), même si le serveur a redémarré entre-temps
  const INTERVAL_MS = 60 * 60 * 1000;
  setInterval(runSubscriptionCheck, INTERVAL_MS);

  console.log('✅ [SubscriptionChecker] Démarré — vérification une fois par jour');
}
