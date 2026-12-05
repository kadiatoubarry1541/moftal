// « Autour de moi » : distance réelle, montrée arrondie (le point exact reste secret).
import test from 'node:test';
import assert from 'node:assert/strict';
import { distanceMetres, distancePublique } from '../src/utils/positionPro.js';

test('distance entre deux points', () => {
  assert.equal(Math.round(distanceMetres(9.6705, -13.6061, 9.6705, -13.6061)), 0);
  const m = distanceMetres(9.6705, -13.6061, 9.6745, -13.6061);
  assert.ok(m > 430 && m < 460, `≈ 445 m, obtenu ${m}`);
  // Conakry → Labé ≈ 220 km à vol d'oiseau
  const km = distanceMetres(9.5370, -13.6773, 11.3182, -12.2833) / 1000;
  assert.ok(km > 230 && km < 270, `obtenu ${km}`);
});

test('distance publique arrondie vers le haut', () => {
  assert.equal(distancePublique(0), 200);
  assert.equal(distancePublique(150), 200);
  assert.equal(distancePublique(201), 400);
  assert.equal(distancePublique(999), 1000);
  assert.equal(distancePublique(1001), 1500);
  assert.equal(distancePublique(2300), 2500);
});
