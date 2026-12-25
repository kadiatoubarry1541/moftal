import test from 'node:test';
import assert from 'node:assert/strict';
import { refusArticles } from '../src/utils/articlesVente.js';
import { uneSeuleFois } from '../src/utils/uneSeuleFois.js';

test('une vente avec une quantité ou un prix négatif est refusée', () => {
  assert.equal(refusArticles([{ nom: 'Riz', quantite: 2, prix_unitaire: 5000 }]), null);
  assert.equal(refusArticles([{ nom: 'Riz', prix_unitaire: '5000' }]), null);
  assert.match(refusArticles([{ nom: 'Riz', quantite: -2, prix_unitaire: 5000 }]), /Quantité invalide/);
  assert.match(refusArticles([{ nom: 'Riz', quantite: 1, prix_unitaire: -5 }]), /Prix invalide/);
  assert.match(refusArticles('x'), /liste/);
});

test('une préparation de table ne tourne qu’une fois, et réessaie après un échec', async () => {
  let n = 0;
  const preparer = async () => { n += 1; if (n === 1) throw new Error('base endormie'); };
  await assert.rejects(uneSeuleFois('essai', preparer));
  await Promise.all([uneSeuleFois('essai', preparer), uneSeuleFois('essai', preparer), uneSeuleFois('essai', preparer)]);
  assert.equal(n, 2);
});

test('la vraie cause SQL : refus de donnée (400), NaN, fiche introuvable', { skip: !process.env.TEST_DB }, async () => {
  const { sequelize } = await import('../src/config/database.js');
  const { suivreErreursSql, erreurSqlDe, estRefusDeDonnee, ficheIntrouvable } = await import('../src/utils/causeErreurSql.js');
  const { erreursDonnees } = await import('../src/middleware/erreursDonnees.js');
  const dansUneRequete = (fn) => new Promise((resolve, reject) => {
    const res = {
      locals: {}, statusCode: 200,
      status(c) { this.statusCode = c; return this; },
      json(corps) { this.corps = corps; return this; },
    };
    const req = { method: 'GET', originalUrl: '/api/essai', headers: {} };
    suivreErreursSql(req, res, () => { erreursDonnees(req, res, () => {}); fn(res).then(() => resolve(res), reject); });
  });
  try {
    const r1 = await dansUneRequete(async (res) => {
      try { await sequelize.query('SELECT :id::uuid', { replacements: { id: 'abc' } }); }
      catch { res.status(500).json({ success: false, message: 'Erreur serveur lors de la lecture' }); }
    });
    assert.equal(erreurSqlDe(r1).code, '22P02');
    assert.ok(estRefusDeDonnee(erreurSqlDe(r1)));
    assert.equal(r1.statusCode, 400);
    assert.match(r1.corps.message, /introuvable/);

    // Une vraie panne reste une panne
    const r2 = await dansUneRequete(async (res) => {
      try { await sequelize.query('SELECT colonne_absente'); } catch { res.status(500).json({ success: false, message: 'Erreur serveur' }); }
    });
    assert.equal(r2.statusCode, 500);

    const [[ligne]] = await sequelize.query('SELECT :n::int AS n', { replacements: { n: NaN } });
    assert.equal(ligne.n, null);

    await sequelize.query('DROP TABLE IF EXISTS essai_fiches; CREATE TABLE essai_fiches (id INT, tenant_code TEXT, nom TEXT)');
    await sequelize.query(`INSERT INTO essai_fiches VALUES (1, 'A', 'x')`);
    const modifier = (id) => dansUneRequete(() => sequelize.query(
      'UPDATE essai_fiches SET nom=:nom WHERE id=:id AND tenant_code=:code', { replacements: { nom: 'y', id, code: 'A' } }));
    assert.equal(ficheIntrouvable(await modifier(1)), false);
    assert.equal(ficheIntrouvable(await modifier(2)), true);
  } finally {
    await sequelize.query('DROP TABLE IF EXISTS essai_fiches');
    await sequelize.close();
  }
});
