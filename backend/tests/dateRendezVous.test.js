import test from 'node:test';
import assert from 'node:assert/strict';
import { refusDateRendezVous } from '../src/utils/dateRendezVous.js';

test('une date de rendez-vous passée ou illisible est refusée', () => {
  const le = new Date('2026-12-30T10:00:00Z');
  for (const bonne of ['', null, undefined, '2026-12-29', '2026-12-30', '2027-01-05', '2027-01-05T09:00']) assert.equal(refusDateRendezVous(bonne, le), null);
  assert.match(refusDateRendezVous('2026-12-28', le), /déjà passée/);
  for (const fausse of ['demain', '2027-02-31', '2027-13-01']) assert.match(refusDateRendezVous(fausse, le), /invalide/);
});
