/**
 * subscriptionChecker.js
 *
 * Vérifie chaque jour les abonnements professionnels et envoie des emails
 * automatiques via Brevo (secours : Gmail SMTP).
 *
 * Cas traités :
 *   J-3  → Email "Votre abonnement expire dans 3 jours"
 *   J+0  → compte 'overdue' : il reste visible et reçoit des demandes, mais le pro
 *          n'accède plus à ses données jusqu'au paiement (e-mail + notification)
 *   +3 mois sans paiement → l'admin est prévenu. Le code ne bloque JAMAIS un
 *          compte : c'est l'admin, et lui seul, qui décide.
 */

import { Op } from 'sequelize';
import ProfessionalAccount from '../models/ProfessionalAccount.js';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import Professor from '../models/Professor.js';
import { GRACE_MOIS_VISIBILITE } from '../middleware/gestionAccessGuard.js';
import { sequelize } from '../config/database.js';
import { rappelerRendezVous } from './rappelsRendezVous.js';
import {
  sendSubscriptionExpiringSoonEmail,
  sendSubscriptionCutoffWarningEmail,
} from './emailService.js';

const ADMIN_NUMERO_H = 'G7C7P7R7E7F7 7';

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
    await rappelerRendezVous().catch((e) => console.error('Rappels de rendez-vous :', e.message));
    // Chargé ici : un souci côté paiements n'empêche jamais la vérification des abonnements
    await import('../utils/paiementsPro.js').then((m) => m.payerCommandesSansReponse()).catch((e) => console.error('Paiements automatiques :', e.message));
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
        resteOuvert: true,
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

      await Notification.createNotification({
        recipientNumeroH: account.ownerNumeroH,
        type: 'subscription_expired',
        title: account.isTrial ? 'Essai gratuit terminé' : 'Abonnement terminé',
        message: `« ${account.name} » reste visible et reçoit toujours des demandes. Réglez votre abonnement pour les voir et retrouver vos données : tout est gardé.`,
        relatedId: account.id,
        url: '/mes-comptes-pro',
      }).catch((e) => console.error('Notification abonnement :', e.message));

      if (!proEmail) continue;
      sendSubscriptionCutoffWarningEmail({
        proEmail,
        proName,
        expiredAt: account.subscriptionValidUntil,
      }).catch(err => console.error(`[J+0 overdue] ${account.name}:`, err.message));
      console.log(`  ⚠️ Abonnement terminé → ${account.name} (${proEmail})`);
    }

    // ── 3. Trois mois d'impayé atteints depuis hier → l'admin est prévenu ─────
    const limite = new Date();
    limite.setMonth(limite.getMonth() - GRACE_MOIS_VISIBILITE);
    const veille = new Date(limite.getTime() - 24 * 60 * 60 * 1000);
    const troisMois = await ProfessionalAccount.findAll({
      where: { subscriptionStatus: 'overdue', subscriptionValidUntil: { [Op.gt]: veille, [Op.lte]: limite } },
    });
    const profs = (debut, fin) => Professor.findAll({ where: { isActive: true, subscriptionValidUntil: { [Op.gt]: debut, [Op.lte]: fin } } });
    for (const p of await profs(new Date(Date.now() - 24 * 60 * 60 * 1000), new Date())) {
      await Notification.createNotification({
        recipientNumeroH: p.numeroH || p.createdBy,
        type: 'subscription_expired',
        title: 'Abonnement professeur terminé',
        message: 'Votre fiche reste visible et reçoit toujours des demandes. Réglez votre abonnement dans Éducation → Professeurs disponibles pour les voir : tout est gardé.',
      }).catch((e) => console.error('Notification professeur :', e.message));
    }
    troisMois.push(...await profs(veille, limite));
    if (troisMois.length) {
      await Notification.createNotification({
        recipientNumeroH: ADMIN_NUMERO_H,
        type: 'impaye_3_mois',
        title: "⏰ 3 mois d'impayé : à vous de décider",
        message: `${troisMois.map((c) => c.name).slice(0, 10).join(', ')}${troisMois.length > 10 ? '…' : ''}. Leur accès est déjà limité ; vous pouvez les bloquer depuis l'administration.`,
        url: '/admin',
      }).catch((e) => console.error('Notification admin :', e.message));
    }

    const total = expiringSoon.length + expiredYesterday.length + troisMois.length;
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
