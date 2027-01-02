import express from 'express';
import crypto from 'crypto';
import { Op } from 'sequelize';
import { authenticate } from '../middleware/auth.js';
import Payment from '../models/Payment.js';
import { computeAmountForPurpose, debloquerPaiement, DEBLOCAGE_EN_COURS } from './payment.js';

const router = express.Router();

const DJOMY_CLIENT_ID     = process.env.DJOMY_CLIENT_ID || '';
const DJOMY_CLIENT_SECRET = process.env.DJOMY_CLIENT_SECRET || '';
const DJOMY_BASE_URL      = process.env.DJOMY_ENV === 'production'
  ? 'https://djomy.africa'
  : 'https://sandbox.djomy.africa';

/**
 * Mode des paiements, pour le diagnostic admin (aucune clé n'est révélée) :
 * 'reel' = vrais paiements, 'test' = bac à sable Djomy (aucun argent encaissé),
 * 'non_configure' = identifiants absents.
 */
export function modePaiementDjomy() {
  if (!DJOMY_CLIENT_ID || !DJOMY_CLIENT_SECRET) return 'non_configure';
  return process.env.DJOMY_ENV === 'production' ? 'reel' : 'test';
}
if ((process.env.NODE_ENV === 'production' || process.env.RENDER) && modePaiementDjomy() !== 'reel') {
  console.error(modePaiementDjomy() === 'test'
    ? '🚨 Paiements Djomy en MODE TEST (DJOMY_ENV ≠ production) : aucun argent réel n\'est encaissé.'
    : '🚨 Paiements Djomy non configurés (DJOMY_CLIENT_ID / DJOMY_CLIENT_SECRET absents).');
}

function generateHmac(data, secret) {
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}

function getApiKey() {
  const sig = generateHmac(DJOMY_CLIENT_ID, DJOMY_CLIENT_SECRET);
  return `${DJOMY_CLIENT_ID}:${sig}`;
}

/** Erreur explicite pour tout ce qui concerne l'appel à Djomy (réseau, credentials, réponse invalide) */
class DjomyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DjomyError';
    this.userMessage = message;
  }
}

/** Appelle Djomy et distingue clairement : service injoignable / credentials manquants / réponse illisible */
async function djomyFetch(url, options) {
  if (!DJOMY_CLIENT_ID || !DJOMY_CLIENT_SECRET) {
    throw new DjomyError('Le paiement Djomy n\'est pas configuré sur le serveur (identifiants manquants).');
  }
  let res;
  try {
    res = await fetch(url, options);
  } catch (networkErr) {
    console.error('djomy: service injoignable —', networkErr.message);
    throw new DjomyError('Le service de paiement Djomy est actuellement injoignable. Réessayez dans quelques instants.');
  }
  let data;
  try {
    data = await res.json();
  } catch (parseErr) {
    console.error('djomy: réponse illisible (statut ' + res.status + ')');
    throw new DjomyError('Le service de paiement Djomy est actuellement indisponible (réponse invalide). Réessayez dans quelques instants.');
  }
  return { ok: res.ok, status: res.status, data };
}

async function getBearerToken() {
  const { data } = await djomyFetch(`${DJOMY_BASE_URL}/v1/auth/token`, {
    method: 'POST',
    headers: { 'X-API-KEY': getApiKey(), 'Content-Type': 'application/json' },
    body: JSON.stringify({})
  });
  const token = data.access_token || data.token || data.accessToken || '';
  if (!token) throw new DjomyError('Authentification Djomy refusée — vérifiez les identifiants configurés sur le serveur.');
  return token;
}

// Formater le numéro de téléphone guinéen en format international 00224XXXXXXXXX
// Retour après paiement : sur le site d'où vient le client (moftal.com ou
// gestions.moftal.com), page qui vérifie le paiement auprès du serveur
function urlsRetour(req, ref) {
  const origine = String(req.headers.origin || '');
  const base = /^https:\/\/([a-z0-9-]+\.)?moftal\.com$/.test(origine) ? origine : 'https://moftal.com';
  const page = `${base}/paiement/resultat?txRef=${encodeURIComponent(ref)}`;
  return { returnUrl: page, cancelUrl: `${page}&status=cancelled` };
}

function formatPhone(phone) {
  if (!phone) return '';
  const clean = phone.replace(/\D/g, '');
  if (clean.startsWith('00224')) return clean;
  if (clean.startsWith('224'))   return `00${clean}`;
  if (clean.startsWith('0'))     return `00224${clean.slice(1)}`;
  return `00224${clean}`;
}

// Complète le paiement (marque 'completed' + débloque ce qui a été acheté) une seule fois,
// même si le webhook ET le polling de statut arrivent tous les deux — évite de doubler
// l'action (ex: ajouter les points deux fois) pour un même paiement.
async function completeIfNeeded(payment) {
  if (!payment || payment.status === 'completed') return;
  // Passage à « completed » atomique : si le webhook et le suivi de statut
  // arrivent en même temps, un seul des deux crédite (jamais deux fois). La marque
  // « en cours » est posée en même temps : un arrêt du serveur juste après ne fait
  // rien oublier, le déblocage est repris au démarrage suivant.
  const [lignes] = await Payment.sequelize.query(
    `UPDATE payments SET status = 'completed', deblocage_erreur = :marque, updated_at = NOW()
      WHERE id = :id AND status <> 'completed' RETURNING id`,
    { replacements: { id: payment.id, marque: DEBLOCAGE_EN_COURS } }
  );
  payment.status = 'completed';
  if (!lignes?.length) return;
  await debloquerPaiement(payment);
}

// Paiement refusé / annulé chez Djomy : marqué « failed » (au lieu de rester
// « en attente » pour toujours). Un paiement déjà réussi n'est jamais touché.
async function marquerEchoue(payment) {
  if (!payment) return;
  await Payment.update(
    { status: 'failed' },
    { where: { id: payment.id, status: 'pending' } }
  );
}

// Référence unique (deux personnes qui paient au même instant n'ont jamais la même)
const nouvelleReference = (purpose) => `MF-${purpose}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

// Frais d'école, commande ou service : un paiement ouvert il y a moins de 5 minutes attend peut-être encore
// la confirmation sur le téléphone. Un deuxième ferait payer deux fois la même chose.
async function paiementDejaEnCours(purpose, relatedId) {
  if (!['school_fee', 'madrasa_fee', 'paiement_pro'].includes(purpose)) return false;
  return !!(await Payment.findOne({
    where: { purpose, relatedId: String(relatedId), status: 'pending', createdAt: { [Op.gt]: new Date(Date.now() - 5 * 60 * 1000) } },
  }));
}
const PAIEMENT_EN_COURS = 'Ce paiement est déjà en cours. Confirmez-le sur votre téléphone, ou attendez 5 minutes avant de recommencer.';

// Paiement enregistré AVANT d'appeler Djomy : une confirmation qui arrive tout de
// suite, ou une panne juste après l'appel, retrouve toujours le paiement.
const ouvrirPaiement = ({ ref, user, amount, purpose, relatedId, paymentMethod }) => Payment.create({
  txRef: ref, payerNumeroH: user.numeroH, amount, currency: 'GNF', purpose,
  relatedId: relatedId || null, status: 'pending', paymentMethod,
});

// Par numéro de transaction Djomy, sinon par notre propre référence
async function retrouverPaiement({ transactionId, merchantPaymentReference } = {}) {
  const parTransaction = transactionId ? await Payment.findOne({ where: { gatewayRef: String(transactionId) } }) : null;
  if (parTransaction || !merchantPaymentReference) return parTransaction;
  return Payment.findOne({ where: { txRef: String(merchantPaymentReference) } });
}
const STATUTS_ECHEC = new Set(['FAILED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'REJECTED', 'DECLINED']);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/djomy/initiate
// Paiement direct sans redirection (Orange Money, MTN MoMo)
// Le client reçoit un SMS/notification pour confirmer depuis son téléphone
// ─────────────────────────────────────────────────────────────────────────────
router.post('/initiate', authenticate, async (req, res) => {
  try {
    const { paymentMethod, payerPhone, purpose, relatedId, description } = req.body;
    const user = req.user;

    if (!paymentMethod || !payerPhone || !purpose) {
      return res.status(400).json({
        success: false,
        message: 'paymentMethod, payerPhone et purpose sont requis.'
      });
    }

    const allowedDirect = ['OM', 'MOMO', 'KULU', 'SOUTRA_MONEY'];
    if (!allowedDirect.includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: `Pour ${paymentMethod}, utilisez le paiement par redirection (/api/djomy/gateway).`
      });
    }

    // Ne jamais faire confiance à un montant envoyé par le frontend — recalculé ici.
    const priced = await computeAmountForPurpose(purpose, relatedId, user);
    if (priced.error) {
      return res.status(400).json({ success: false, message: priced.error });
    }
    const amount = priced.amount;
    if (await paiementDejaEnCours(purpose, relatedId)) {
      return res.status(409).json({ success: false, message: PAIEMENT_EN_COURS });
    }

    const token = await getBearerToken();
    const ref = nouvelleReference(purpose);

    const payload = {
      paymentMethod,
      payerIdentifier: formatPhone(payerPhone),
      amount,
      countryCode: 'GN',
      description: description || 'Paiement Moftal',
      merchantPaymentReference: ref,
      ...urlsRetour(req, ref),
      metadata:   { userId: user.numeroH, ref }
    };

    const paiement = await ouvrirPaiement({ ref, user, amount, purpose, relatedId, paymentMethod });
    const { ok: djomyOk, status: djomyStatus, data } = await djomyFetch(`${DJOMY_BASE_URL}/v1/payments`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'X-API-KEY':     getApiKey(),
        'Content-Type':  'application/json'
      },
      body: JSON.stringify(payload)
    });

    if (djomyOk) {
      const transactionId = String(data.transactionId || data.data?.transactionId || data.id || ref);
      await paiement.update({ gatewayRef: transactionId });
      res.json({ success: true, reference: ref, transactionId, ...data });
    } else {
      await marquerEchoue(paiement);
      res.status(djomyStatus).json({
        success: false,
        message: data.message || 'Erreur Djomy.',
        details: data
      });
    }
  } catch (err) {
    console.error('djomy/initiate:', err);
    res.status(err instanceof DjomyError ? 502 : 500).json({ success: false, message: err.userMessage || 'Erreur serveur.' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/djomy/gateway
// Paiement avec redirection vers le portail Djomy (tous moyens dont Visa/MC)
// Retourne une URL vers laquelle rediriger le client
// ─────────────────────────────────────────────────────────────────────────────
router.post('/gateway', authenticate, async (req, res) => {
  try {
    const { payerPhone, allowedPaymentMethods, purpose, relatedId, description } = req.body;
    const user = req.user;

    if (!purpose) {
      return res.status(400).json({ success: false, message: 'purpose est requis.' });
    }

    // Ne jamais faire confiance à un montant envoyé par le frontend — recalculé ici.
    const priced = await computeAmountForPurpose(purpose, relatedId, user);
    if (priced.error) {
      return res.status(400).json({ success: false, message: priced.error });
    }
    const amount = priced.amount;
    if (await paiementDejaEnCours(purpose, relatedId)) {
      return res.status(409).json({ success: false, message: PAIEMENT_EN_COURS });
    }

    const token = await getBearerToken();
    const ref   = nouvelleReference(purpose);

    const payload = {
      amount,
      countryCode: 'GN',
      payerNumber: formatPhone(payerPhone || '600000000'),
      allowedPaymentMethods: allowedPaymentMethods || ['OM', 'MOMO', 'CARD', 'PAYCARD'],
      description: description || 'Paiement Moftal',
      merchantPaymentReference: ref,
      ...urlsRetour(req, ref),
      metadata:   { userId: user.numeroH, ref }
    };

    const paiement = await ouvrirPaiement({ ref, user, amount, purpose, relatedId, paymentMethod: 'CARD' });
    const { ok: djomyOk, status: djomyStatus, data } = await djomyFetch(`${DJOMY_BASE_URL}/v1/payments/gateway`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'X-API-KEY':     getApiKey(),
        'Content-Type':  'application/json'
      },
      body: JSON.stringify(payload)
    });

    if (djomyOk) {
      const transactionId = String(data.transactionId || data.data?.transactionId || data.id || ref);
      await paiement.update({ gatewayRef: transactionId });
      const redirectUrl = data.redirectUrl || data.paymentUrl || data.url || data.data?.redirectUrl;
      res.json({ success: true, reference: ref, transactionId, redirectUrl, ...data });
    } else {
      await marquerEchoue(paiement);
      res.status(djomyStatus).json({
        success: false,
        message: data.message || 'Erreur Djomy.',
        details: data
      });
    }
  } catch (err) {
    console.error('djomy/gateway:', err);
    res.status(err instanceof DjomyError ? 502 : 500).json({ success: false, message: err.userMessage || 'Erreur serveur.' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/djomy/status/:transactionId
// Vérifier le statut d'un paiement — complète aussi le paiement si Djomy confirme
// un succès et qu'il n'a pas encore été débloqué (filet de sécurité si le webhook
// n'est pas encore arrivé ou a échoué).
// ─────────────────────────────────────────────────────────────────────────────
router.get('/status/:transactionId', authenticate, async (req, res) => {
  try {
    const token = await getBearerToken();

    const { ok: djomyOk, data } = await djomyFetch(
      `${DJOMY_BASE_URL}/v1/payments/${encodeURIComponent(req.params.transactionId)}/status`,
      {
        headers: {
          'Authorization': `Bearer ${token}`,
          'X-API-KEY':     getApiKey()
        }
      }
    );
    const status = data.status || data.data?.status || '';

    if (djomyOk && status === 'SUCCESS') {
      const payment = await Payment.findOne({
        where: { gatewayRef: req.params.transactionId, payerNumeroH: req.user.numeroH }
      });
      // Comme le webhook : rien n'est débloqué si le montant payé est inférieur au montant dû
      const paye = data.paidAmount ?? data.data?.paidAmount;
      if (payment && paye != null && Number(paye) < Number(payment.amount)) {
        console.warn(`djomy/status: montant insuffisant (${paye} < ${payment.amount}) pour`, req.params.transactionId);
      } else {
        await completeIfNeeded(payment);
      }
    }

    if (djomyOk && STATUTS_ECHEC.has(String(status).toUpperCase())) {
      await marquerEchoue(await Payment.findOne({
        where: { gatewayRef: req.params.transactionId, payerNumeroH: req.user.numeroH }
      }));
    }

    res.json({ success: djomyOk, ...data });
  } catch (err) {
    console.error('djomy/status:', err);
    res.status(err instanceof DjomyError ? 502 : 500).json({ success: false, message: err.userMessage || 'Erreur serveur.' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/djomy/webhook
// Réception des notifications de paiement Djomy
// ─────────────────────────────────────────────────────────────────────────────
router.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  try {
    const signature = String(req.headers['x-webhook-signature'] || '');
    // Texte exact reçu (req.rawBody, voir server.js) : la signature Djomy porte
    // sur ces octets, pas sur un JSON re-sérialisé.
    const bodyStr = req.rawBody || (Buffer.isBuffer(req.body) ? req.body.toString() : JSON.stringify(req.body));

    // Vérification de la signature HMAC — jamais de notification acceptée sans clé
    if (!DJOMY_CLIENT_SECRET) {
      console.error('djomy/webhook: DJOMY_CLIENT_SECRET absent, notification refusée');
      return res.status(503).json({ error: 'Paiement non configuré' });
    }
    const expectedSig = `v1:${generateHmac(bodyStr, DJOMY_CLIENT_SECRET)}`;
    const a = Buffer.from(signature);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      console.warn('djomy/webhook: signature invalide');
      return res.status(400).json({ error: 'Signature invalide' });
    }

    const event = typeof req.body === 'object' && !Buffer.isBuffer(req.body) ? req.body : JSON.parse(bodyStr);
    console.log('📩 Djomy webhook:', event.eventType, '| transaction:', event.data?.transactionId);

    if (event.eventType === 'payment.success') {
      const { transactionId, paidAmount, merchantPaymentReference, paymentMethod, currency } = event.data || {};
      console.log(`✅ Paiement Djomy réussi: ${paidAmount} ${currency} via ${paymentMethod} — réf: ${merchantPaymentReference}`);

      const payment = await retrouverPaiement({ transactionId, merchantPaymentReference });

      if (!payment) {
        console.warn('djomy/webhook: paiement introuvable pour', transactionId, merchantPaymentReference);
      } else if (paidAmount != null && Number(paidAmount) < Number(payment.amount)) {
        // Montant payé inférieur au montant dû : on ne débloque rien
        console.warn(`djomy/webhook: montant insuffisant (${paidAmount} < ${payment.amount}) pour`, transactionId);
      } else {
        await completeIfNeeded(payment);
      }
    }

    if (event.eventType === 'payment.failed') {
      const { transactionId, merchantPaymentReference } = event.data || {};
      console.warn('❌ Paiement Djomy échoué:', transactionId);
      await marquerEchoue(await retrouverPaiement({ transactionId, merchantPaymentReference }));
    }

    res.json({ received: true });
  } catch (err) {
    console.error('djomy/webhook:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

export default router;
