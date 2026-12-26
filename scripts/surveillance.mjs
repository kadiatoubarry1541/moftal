#!/usr/bin/env node
// Contrôle de moftal.com. Sans rien installer (Node 22).
//   node scripts/surveillance.mjs --simple   → site et serveur seulement ; échoue si panne
//   node scripts/surveillance.mjs            → tout, avec ticket GitHub (GITHUB_TOKEN)
import tls from 'node:tls';

const SITE = process.env.SITE || 'https://moftal.com';
const SIMPLE = process.argv.includes('--simple');
const LENT_MS = 6000;         // réponse trop lente (3 essais de suite)
const CERTIFICAT_JOURS = 14;  // prévenir avant la fin du certificat
const SAUVEGARDE_HEURES = 36;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// Une seule réponse ratée n'est pas une panne : 3 essais, espacés de 15 secondes
async function controler(nom, action, { essais = 3, attente = 15000 } = {}) {
  for (let i = 1; ; i++) {
    try { await action(); console.log(`✅ ${nom}`); return null; } catch (e) {
      console.log(`${i < essais ? '…' : '❌'} ${nom} : ${e.message}`);
      if (i >= essais) return `${nom} : ${e.message}`;
      await pause(attente);
    }
  }
}

async function page(chemin, contient, delai = 30000) {
  const debut = Date.now();
  const r = await fetch(SITE + chemin, { signal: AbortSignal.timeout(delai), headers: { 'User-Agent': 'surveillance' }, cache: 'no-store' });
  const texte = await r.text();
  if (r.status !== 200) throw new Error(`réponse ${r.status}`);
  if (!texte.includes(contient)) throw new Error('contenu inattendu');
  return Date.now() - debut;
}
const assezVite = async (promesse) => {
  const duree = await promesse;
  if (duree > LENT_MS) throw new Error(`trop lent (${(duree / 1000).toFixed(1)} s)`);
};

const certificat = () => new Promise((ok, non) => {
  const hote = new URL(SITE).hostname;
  const s = tls.connect({ host: hote, port: 443, servername: hote, timeout: 15000 }, () => {
    const reste = Math.floor((new Date(s.getPeerCertificate().valid_to) - Date.now()) / 86400000);
    s.end();
    if (reste < CERTIFICAT_JOURS) non(new Error(`expire dans ${reste} jours`)); else ok();
  });
  s.on('error', non);
  s.on('timeout', () => s.destroy(new Error('pas de réponse')));
});

async function github(chemin, options = {}) {
  const r = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}${chemin}`, {
    ...options, headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' },
    body: options.body && JSON.stringify(options.body),
  });
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  return r.json();
}
async function sauvegarde() {
  const { workflow_runs: [derniere] } = await github('/actions/workflows/sauvegarde-base.yml/runs?status=success&per_page=1');
  const heures = derniere ? (Date.now() - new Date(derniere.created_at)) / 3600000 : Infinity;
  if (heures > SAUVEGARDE_HEURES) throw new Error(derniere ? `dernière réussie il y a ${Math.round(heures)} h` : 'aucune réussie');
}

async function prevenir(problemes) {
  const ETIQUETTE = 'surveillance';
  const [ticket] = await github(`/issues?state=open&labels=${ETIQUETTE}&per_page=1`);
  const texte = problemes.map((p) => `- ${p}`).join('\n');
  if (problemes.length && !ticket) {
    await github('/issues', { method: 'POST', body: {
      title: '🚨 Moftal : problème détecté en ligne', labels: [ETIQUETTE],
      body: `${texte}\n\nCe ticket se ferme tout seul quand tout remarche. Que faire : \`docs/MISE_EN_PRODUCTION.md\`.`,
    } });
    console.log('Ticket ouvert.');
    return true;
  }
  // Le détail change (« il y a 40 h » → « 41 h ») : on ne récrit que si la liste des contrôles en échec change
  const noms = (t) => [...String(t || '').matchAll(/^- ([^:]+) :/gm)].map((m) => m[1]).sort().join('|');
  if (problemes.length && noms(ticket.body) !== noms(texte)) {
    await github(`/issues/${ticket.number}/comments`, { method: 'POST', body: { body: `Le problème a changé :\n${texte}` } });
    await github(`/issues/${ticket.number}`, { method: 'PATCH', body: { body: texte } });
  } else if (!problemes.length && ticket) {
    await github(`/issues/${ticket.number}/comments`, { method: 'POST', body: { body: '✅ Tout remarche.' } });
    await github(`/issues/${ticket.number}`, { method: 'PATCH', body: { state: 'closed' } });
    console.log('Ticket fermé.');
  }
  return false;
}

const controles = [
  controler('Site', () => assezVite(page('/', 'id="root"'))),
  controler('Serveur', () => assezVite(page('/api/health', '"success":true'))),
];
if (!SIMPLE) {
  controles.push(
    controler('Plan du site', () => page('/robots.txt', 'Sitemap:')),
    controler('Certificat HTTPS', certificat),
    controler('Sauvegarde de la base', sauvegarde),
  );
  // Une fois par heure, et à chaque lancement à la main ou tant qu'un ticket est ouvert
  const ouvert = await github('/issues?state=open&labels=surveillance&per_page=1').catch(() => []);
  if (new Date().getUTCMinutes() < 22 || process.env.GITHUB_EVENT_NAME !== 'schedule' || ouvert.length) {
    controles.push(controler('Base de données', () => page('/api/health?base=1', '"base":true', 40000)));
  }
}
const problemes = (await Promise.all(controles)).filter(Boolean);
if (SIMPLE) process.exitCode = problemes.length ? 1 : 0;
// Échec (e-mail) seulement à l'ouverture du ticket : une panne = une alerte, pas une toutes les 15 min
else if (await prevenir(problemes)) process.exitCode = 1;
