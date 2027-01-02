import type { Socket } from "socket.io-client";

// Secours d'un appel : quand les deux téléphones n'arrivent pas à se joindre directement
// (réseaux d'opérateurs différents), la voix passe par le serveur Moftal (socket.js).
// Qualité d'un appel téléphonique : 8000 mesures par seconde, un octet chacune (loi µ),
// soit environ 8 Ko par seconde. Rien n'est envoyé pendant les silences.
const FREQUENCE = 8000;
const RETARD_DEPART = 0.15;  // petite avance, pour que la voix ne soit pas hachée
const RETARD_MAX = 0.7;      // au-delà, on saute des morceaux plutôt que de prendre du retard
const SILENCE = 0.006;
const TRAINE = 4;            // morceaux encore envoyés après la dernière parole

const versMu = (x: number) => {
  const s = Math.max(-1, Math.min(1, x));
  return Math.round(((Math.sign(s) * Math.log1p(255 * Math.abs(s))) / Math.log(256) + 1) * 127.5);
};
const DE_MU = Float32Array.from({ length: 256 }, (_, o) => {
  const y = o / 127.5 - 1;
  return Math.sign(y) * ((Math.pow(256, Math.abs(y)) - 1) / 255);
});

/** Micro → 8000 Hz : moyenne des mesures d'origine, sans perdre le reste entre deux blocs. */
export function reducteur(frequence: number) {
  const pas = frequence / FREQUENCE;
  let somme = 0, nombre = 0, position = 0;
  return (bloc: Float32Array) => {
    const sortie: number[] = [];
    for (const x of bloc) {
      somme += x; nombre += 1; position += 1;
      if (position >= pas) { sortie.push(somme / nombre); somme = 0; nombre = 0; position -= pas; }
    }
    return sortie;
  };
}

/** Fait passer la voix par Moftal. Renvoie la fonction qui arrête tout. */
export function relayerVoix(socket: Socket, to: string, micro: MediaStream): () => void {
  const Contexte = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Contexte();
  void ctx.resume().catch(() => {});

  // Ce que je dis
  const source = ctx.createMediaStreamSource(micro);
  const capteur = ctx.createScriptProcessor(4096, 1, 1); // marche sur tous les téléphones, même anciens
  const reduire = reducteur(ctx.sampleRate);
  let traine = 0;
  capteur.onaudioprocess = (e) => {
    const son = reduire(e.inputBuffer.getChannelData(0));
    const force = Math.sqrt(son.reduce((t, x) => t + x * x, 0) / (son.length || 1));
    traine = force > SILENCE ? TRAINE : traine - 1;
    if (traine > 0) socket.volatile.emit("voix", { to, son: Uint8Array.from(son, versMu).buffer });
  };
  source.connect(capteur);
  capteur.connect(ctx.destination); // sa sortie est muette ; sans elle, certains navigateurs ne l'appellent pas

  // Ce que l'autre dit
  let suite = 0;
  const entendre = ({ from, son }: { from: string; son: ArrayBuffer }) => {
    if (from !== to || !son?.byteLength) return;
    const octets = new Uint8Array(son);
    const avance = suite - ctx.currentTime;
    if (avance > RETARD_MAX) return;
    if (avance < 0) suite = ctx.currentTime + RETARD_DEPART;
    const tampon = ctx.createBuffer(1, octets.length, FREQUENCE);
    const voie = tampon.getChannelData(0);
    octets.forEach((o, i) => { voie[i] = DE_MU[o]; });
    const lecture = ctx.createBufferSource();
    lecture.buffer = tampon;
    lecture.connect(ctx.destination);
    lecture.start(suite);
    suite += tampon.duration;
  };
  socket.on("voix", entendre);
  // Internet coupé un instant : on reprend l'appel dès que la connexion revient
  const reprendre = () => { socket.emit("voix-relais", { to }); };
  socket.on("connect", reprendre);

  return () => {
    socket.off("voix", entendre);
    socket.off("connect", reprendre);
    capteur.onaudioprocess = null;
    source.disconnect(); capteur.disconnect();
    void ctx.close().catch(() => {});
  };
}
