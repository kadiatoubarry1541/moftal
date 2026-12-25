import { ouvrirDocument } from "./documentImprimable";

export interface Certificat {
  id: string;
  title: string;
  description: string;
  receivedDate: string;
  issuedBy: string;
}

// Certificat imprimable (le navigateur propose aussi « Enregistrer en PDF »)
const echapper = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
export function imprimerCertificat(cert: Certificat, nom: string) {
  const date = cert.receivedDate ? new Date(cert.receivedDate).toLocaleDateString('fr-FR') : '';
  ouvrirDocument(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Certificat — ${echapper(cert.title)}</title>
<style>body{font-family:Georgia,serif;margin:0;padding:40px;color:#1f2937}.c{border:8px double #ca8a04;padding:48px;text-align:center;max-width:800px;margin:auto}
h1{font-size:40px;margin:0 0 8px;color:#a16207}h2{font-size:28px;margin:24px 0}p{font-size:18px;margin:8px 0}</style></head>
<body><div class="c"><div style="font-size:64px">🏅</div><h1>Certificat</h1><p>décerné à</p><h2>${echapper(nom || '')}</h2>
<p>pour avoir terminé la formation</p><h2>${echapper(cert.title)}</h2>${cert.description ? `<p>${echapper(cert.description)}</p>` : ''}
<p style="margin-top:32px">Le ${echapper(date)} — ${echapper(cert.issuedBy || 'Moftal')}</p></div>
</body></html>`, `certificat-${cert.title}`);
}
