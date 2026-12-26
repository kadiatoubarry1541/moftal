import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const API = 'http://localhost:5002/api';
const motDePasse = 'motdepasse1';
const nouveauTel = () => `62${String(Date.now()).slice(-7)}`;
const refuserMesures = (page) => page.addInitScript(() => localStorage.setItem('accord-mesures-v1', 'non'));

// Première visite sur l'appareil : lire jusqu'en bas, cocher, accepter
async function lireEtAccepterConditions(page) {
  const accepter = page.getByRole('button', { name: 'Accepter ✓' });
  await expect(accepter).toBeDisabled();
  await page.getByText("Identification de la plateforme").first().locator('xpath=ancestor::*[contains(@class,"overflow-y-auto")]').evaluate((e) => e.scrollTo(0, e.scrollHeight));
  await page.getByRole('checkbox').check();
  await accepter.click();
  await expect(accepter).toBeHidden();
}

// Aucune erreur de script pendant un parcours
test.beforeEach(({ page }) => { page.erreurs = []; page.on('pageerror', (e) => page.erreurs.push(e.message)); });
test.afterEach(({ page }) => { expect(page.erreurs).toEqual([]); });

test('s\'inscrire, se reconnecter, télécharger ses données', async ({ page }) => {
  await refuserMesures(page);
  const tel = nouveauTel();
  await page.goto('/vivant');
  await page.getByPlaceholder(/620 00 00 00/).fill(tel);
  await page.getByPlaceholder('Au moins 6 caractères').fill(motDePasse);
  await page.getByPlaceholder('Retapez le mot de passe').fill(motDePasse);
  await page.getByRole('button', { name: /Créer mon compte/ }).click();
  await expect(page).toHaveURL(/\/compte$/);

  // Appareil remis à zéro : mauvais mot de passe refusé, le bon ouvre la session
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('accord-mesures-v1', 'non'); });
  await page.goto('/login');
  await lireEtAccepterConditions(page);
  await page.getByPlaceholder(/Téléphone, e-mail/).fill(tel);
  await page.locator('input[type=password]').fill('mauvais-mot');
  await page.locator('.actions .btn').click();
  await expect(page.getByText(/incorrect/i).first()).toBeVisible();
  await page.locator('input[type=password]').fill(motDePasse);
  await page.locator('.actions .btn').click();
  await expect(page).toHaveURL(/\/compte$/);

  await page.goto('/identite');
  const telechargement = page.waitForEvent('download');
  await page.getByRole('button', { name: /Télécharger mes données/ }).click();
  const donnees = JSON.parse(await readFile(await (await telechargement).path(), 'utf8'));
  expect(donnees.donnees.users[0].tel1).toBe(tel);
  expect(donnees.donnees.users[0].password).toBeUndefined();
});

test('vie privée : rien d\'extérieur n\'enregistre la visite sans accord', async ({ page }) => {
  const suivi = [];
  await page.route(/logr-in\.com/, (r) => { suivi.push(r.request().url()); return r.fulfill({ contentType: 'text/javascript', body: '' }); });
  await page.goto('/');
  const accepter = page.getByRole('button', { name: 'Accepter' });
  await expect(accepter).toBeVisible();
  await page.waitForTimeout(1000);
  expect(suivi).toHaveLength(0);
  await page.getByRole('button', { name: 'Refuser' }).click();
  await expect(accepter).toBeHidden();
  await page.reload();
  await expect(page.locator('#root > *').first()).toBeVisible();
  await expect(accepter).toBeHidden();
  expect(suivi).toHaveLength(0);
  // Changer d'avis depuis la politique de confidentialité
  await page.goto('/politique-confidentialite');
  await expect(page.getByText('Votre choix : refusé')).toBeVisible();
  await page.getByRole('button', { name: 'Accepter' }).click();
  await expect.poll(() => suivi.length).toBe(1);
});

test('pages publiques : titre, adresse officielle, mentions légales', async ({ page }) => {
  await refuserMesures(page);
  for (const [chemin, titre] of [['/services', /^Services et professionnels/], ['/echange', /^Échanges/], ['/mentions-legales', /^Mentions légales/]]) {
    await page.goto(chemin);
    await expect(page).toHaveTitle(titre);
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', `https://moftal.com${chemin}`);
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'index, follow');
  }
  await expect(page.getByRole('heading', { name: 'Mentions légales' })).toBeVisible();
  await page.goto('/login');
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex');
});

test('accès protégés : visiteur et simple membre', async ({ page, request }) => {
  await refuserMesures(page);
  await page.goto('/admin/audience');
  await expect(page).toHaveURL(/\/login/);
  const { token } = await (await request.post(`${API}/auth/register-quick`, { data: { telephone: nouveauTel(), password: motDePasse } })).json();
  for (const chemin of ['/audience/admin', '/erreurs/admin', '/admin/diagnostic-donnees']) {
    expect((await request.get(API + chemin)).status(), `${chemin} sans compte`).toBe(401);
    expect((await request.get(API + chemin, { headers: { Authorization: `Bearer ${token}` } })).status(), `${chemin} membre`).toBe(403);
  }
});

test('serveur : base joignable, plan du site, erreurs propres', async ({ request }) => {
  expect(await (await request.get(`${API}/health?base=1`)).json()).toMatchObject({ success: true, base: true });
  expect(await (await request.get(`${API}/sitemap.xml`)).text()).toContain('https://moftal.com/mentions-legales');
  const inconnue = await request.get(`${API}/nexiste-pas`);
  expect(inconnue.status()).toBe(404);
  expect(await inconnue.text()).not.toMatch(/at .*\.js/);
});
