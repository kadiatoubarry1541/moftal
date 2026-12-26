import test from 'node:test';
import assert from 'node:assert/strict';
import { lireJson } from '../src/utils/lireJson.js';

test('champ JSON : jamais de panne sur une valeur illisible', () => {
  assert.deepEqual(lireJson('["a"]', []), ['a']);
  assert.deepEqual(lireJson('Maths, Physique', []), ['Maths', 'Physique']);
  assert.deepEqual(lireJson(['a'], []), ['a']);
  assert.deepEqual(lireJson('n importe quoi', {}), {});
  assert.deepEqual(lireJson('7', []), []);
  assert.deepEqual(lireJson('', {}), {});
});
