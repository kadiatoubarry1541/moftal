import test from 'node:test';
import assert from 'node:assert/strict';
import { nomsVides } from '../src/utils/nomsVides.js';

test('un nom fait seulement d’espaces est traité comme absent, à l’ajout', () => {
  const passe = (method, body) => { const req = { method, body }; nomsVides(req, null, () => {}); return req.body; };
  assert.deepEqual(passe('POST', { nom: '   ', titre: ' Fête ', prix: 5 }), { titre: 'Fête', prix: 5 });
  assert.deepEqual(passe('PUT', { nom: '  ' }), { nom: '  ' });
  assert.equal(passe('POST', undefined), undefined);
});
