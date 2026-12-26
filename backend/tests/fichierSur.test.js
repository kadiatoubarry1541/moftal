// Envoi de fichiers : le contenu réel est vérifié, jamais seulement le nom et le
// type annoncés. Une page web ou un programme déguisé est refusé (400).
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import multer from 'multer';
import { memoireVerifiee } from '../src/utils/fichierSur.js';
import uploadDisque, { handleUploadError } from '../src/middleware/upload.js';
import { estMotDePassePublie } from '../src/utils/motsDePassePublies.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), Buffer.alloc(40)]);
const PAGE = Buffer.from('\ufeff  <!doctype html><script>alert(1)</script>');

test('fichier déguisé refusé, vrai fichier accepté', async (t) => {
  const app = express();
  const repondre = (req, res) => res.json({ mimetype: req.file.mimetype, taille: req.file.size, chemin: req.file.path });
  app.post('/memoire', multer({ storage: memoireVerifiee(), limits: { fileSize: 5000 } }).single('f'), repondre);
  app.post('/disque', uploadDisque.single('f'), repondre);
  app.use(handleUploadError);
  app.use((e, _req, res, _next) => res.status(e.status || 500).json({ message: e.message }));
  const serveur = app.listen(0);
  t.after(() => serveur.close());
  const envoyer = async (contenu, nom, type, route = 'memoire') => {
    const corps = new FormData();
    corps.append('f', new Blob([contenu], { type }), nom);
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}/${route}`, { method: 'POST', body: corps });
    return { status: r.status, d: await r.json() };
  };

  for (const [contenu, nom, type] of [
    [PAGE, 'video.mp4', 'text/html'],
    [PAGE, 'video.mp4', 'video/mp4'],
    [Buffer.from('\ufeff<html>', 'utf16le'), 'son.mp3', 'audio/mpeg'],
    [Buffer.from('<svg onload="alert(1)"/>'), 'logo.svg', 'image/svg+xml'],
    [Buffer.from('MZ\x90\0'), 'photo.jpg', 'image/jpeg'],
    [Buffer.from('bonjour'), 'photo.jpg', 'image/jpeg'],
    [Buffer.from('bonjour'), 'cours.pdf', 'application/pdf'],
    [PNG, 'photo.html', 'image/png'],
  ]) {
    assert.equal((await envoyer(contenu, nom, type)).status, 400, `${nom} (${type}) doit être refusé`);
  }
  let r = await envoyer(PNG, 'blob', 'image/png');
  assert.deepEqual([r.status, r.d.mimetype, r.d.taille], [200, 'image/png', PNG.length]);
  r = await envoyer(MP4, 'film.mp4', 'video/mp4');
  assert.deepEqual([r.status, r.d.mimetype], [200, 'video/mp4']);
  r = await envoyer(Buffer.from('%PDF-1.7 …'), 'cours.pdf', 'application/pdf');
  assert.deepEqual([r.status, r.d.mimetype], [200, 'application/pdf']);
  // Type inattendu : gardé « à télécharger », jamais affiché comme une page
  r = await envoyer(MP4, 'film.mp4', 'text/html');
  assert.deepEqual([r.status, r.d.mimetype], [200, 'application/octet-stream']);
  assert.equal((await envoyer(Buffer.alloc(6000, 1), 'gros.mp4', 'video/mp4')).status, 400, 'limite de taille');

  assert.equal((await envoyer(PAGE, 'photo.jpg', 'image/jpeg', 'disque')).status, 400);
  r = await envoyer(PNG, 'photo.png', 'image/png', 'disque');
  assert.equal(r.status, 200);
  await (await import('node:fs/promises')).unlink(r.d.chemin);
});

test('mots de passe déjà publiés reconnus', () => {
  assert.equal(estMotDePassePublie(['admin', '1234'].join('')), true);
  assert.equal(estMotDePassePublie('une-phrase-jamais-publiee-8241'), false);
  assert.equal(estMotDePassePublie(''), false);
});
