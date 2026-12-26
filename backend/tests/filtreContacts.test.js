// Numéros et e-mails interdits dans les textes publics des pros (règle 5) — sans base.
import test from 'node:test';
import assert from 'node:assert/strict';
import { trouverContact, refusContact, masquerContacts } from '../src/utils/filtreContacts.js';

test('détecte numéros et e-mails, pas les prix', () => {
  for (const t of ['Appelez le 620 00 00 01', 'tel: +224 622.43.11.93', 'WhatsApp 625542759', 'salon@gmail.com', '+33 6 12 34 56 78', '00224 621 00 00 00', 'fixe 30 45 12 34']) {
    assert.ok(trouverContact(t), `devrait être détecté : ${t}`);
  }
  for (const t of ['Prix : 600 000 000 FG', 'Riz 290 000 FG le sac', 'Ouvert de 8h à 18h', 'Total 1 250 000 GNF', 'Lot 12345678', 'Promo 30 000 FG', '']) {
    assert.equal(trouverContact(t), null, `ne devrait pas être détecté : ${t}`);
  }
  assert.match(refusContact('Salon', ['Coiffure', 'Tresses : 620000001']), /numéro de téléphone/);
  assert.equal(refusContact('Salon', { services: ['Coiffure'] }, null), null);
});

test('un contact glissé dans une annonce du site est masqué, jamais un prix', () => {
  const vu = masquerContacts({ success: true, annonces: [{ titre: 'Riz à 600 000 FG', contenu: 'Appelez +224 622 33 44 55 ou a@b.com', prix: '650000000' }] });
  assert.equal(vu.annonces[0].titre, 'Riz à 600 000 FG');
  assert.equal(vu.annonces[0].contenu, 'Appelez … ou …');
  assert.equal(vu.annonces[0].prix, '650000000');
});

test('un lien vers une autre messagerie est refusé, un site normal est permis', () => {
  for (const t of ['https://wa.me/224620', 'http://api.whatsapp.com/send?phone=1', 'https://m.me/salon', 'www.messenger.com/t/x', 'https://t.me/abc', 'whatsapp://send?x', 'https://www.facebook.com/messages/t/1']) {
    assert.match(refusContact(t) || '', /autre messagerie/, `devrait être refusé : ${t}`);
  }
  for (const t of ['Mon site : https://www.moncoiffeur.com', 'https://sport.me/x', 'https://www.facebook.com/monsalon', 'https://boutique.com/whatsapp', 'https://t.media/x']) {
    assert.equal(refusContact(t), null, `devrait être permis : ${t}`);
  }
});
