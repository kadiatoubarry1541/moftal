import { trHors } from "../i18n/traduction";
// ─────────────────────────────────────────────────────────────────────────────
// Mode hors connexion — toutes les gestions internes (/api/<secteur>-mgmt)
//
// Installe une surcouche sur window.fetch, limitée aux API de gestion interne
// et de site vitrine santé / éducation :
//   • Lecture (GET)  : réseau d'abord ; chaque réponse est gardée sur l'appareil
//     (IndexedDB). Sans connexion, la dernière copie gardée est renvoyée.
//   • Écriture (POST/PUT/DELETE) : sans connexion, l'opération est sauvegardée
//     dans une file d'attente locale, l'écran est mis à jour tout de suite, et
//     tout est envoyé au serveur (dans l'ordre) dès que la connexion revient.
// ─────────────────────────────────────────────────────────────────────────────

const DB_NAME = "moftal-offline";
const DB_VERSION = 2;
const STORE_CACHE = "responses";
const STORE_QUEUE = "outbox";
// Clés des opérations déjà reçues par le serveur : une sauvegarde ancienne
// rechargée plus tard ne les renvoie jamais une deuxième fois
const STORE_ENVOYES = "envoyes";

// API dont les lectures sont gardées sur l'appareil
const CACHE_PATTERNS = [
  /\/api\/[a-z]+-mgmt\//,
  /\/api\/clinic-public\//,
  /\/api\/pro-public\/(school|madrasa)\//,
  /\/api\/professionals\/my-accounts/,
  /\/api\/professionals\/admin\/tenants/,
  /\/api\/payment\/acces-gestion-interne/,
];

// API dont les écritures peuvent être mises en file d'attente
const QUEUE_PATTERNS = [
  /\/api\/[a-z]+-mgmt\//,
  /\/api\/clinic-public\/[^/]+\/(quick-request|request-appointment|reviews)$/,
  /\/api\/pro-public\/(school|madrasa)\/[^/]+\/(enroll-request|reviews)$/,
];

// Opérations qui ont besoin du serveur tout de suite (calculs / recherche côté serveur)
// (le pointage des cours doit porter l'heure exacte du serveur ; l'encaissement
// en ligne ne se fait jamais en différé). Les accès des employés, eux, se
// préparent hors connexion : le serveur vérifie les droits du propriétaire à l'envoi.
const ONLINE_ONLY_PATTERNS = [
  /\/pharmacy\/dispense\//,
  /\/enseignant\/(debut|fin)$/,
  // Demandes et avis des visiteurs publics : jamais gardés dans le téléphone,
  // le visiteur doit voir une vraie erreur s'il n'y a pas de connexion
  /\/api\/clinic-public\/[^/]+\/(quick-request|request-appointment|reviews)$/,
  /\/api\/pro-public\/(school|madrasa)\/[^/]+\/(enroll-request|reviews)$/,
  /\/quick-request$/, /\/request-appointment$/, /\/enroll-request$/,
];

// Base « tenant » d'une URL : /api/clinic-mgmt/CODE
const TENANT_BASE = /^(.*\/api\/[a-z]+-mgmt\/[^/]+)(\/.*)?$/;

const GET_TIMEOUT_MS = 8000;
const TEMP_PREFIX = "hors-ligne-";

type ChampFormulaire =
  | { nom: string; texte: string }
  | { nom: string; fichier: ArrayBuffer; type: string; nomFichier: string };

// Limite des fichiers gardés sur l'appareil pour une seule opération
const MAX_FICHIERS_HORS_LIGNE = 30 * 1024 * 1024;

async function lireFormulaire(fd: FormData): Promise<ChampFormulaire[] | null> {
  const champs: ChampFormulaire[] = [];
  let total = 0;
  for (const [nom, valeur] of fd.entries()) {
    if (typeof valeur === "string") { champs.push({ nom, texte: valeur }); continue; }
    total += valeur.size;
    if (total > MAX_FICHIERS_HORS_LIGNE) return null;
    // Contenu copié (ArrayBuffer) : se garde partout, même après fermeture de l'app
    champs.push({ nom, fichier: await valeur.arrayBuffer(), type: valeur.type, nomFichier: (valeur as File).name || "fichier" });
  }
  return champs;
}

function refaireFormulaire(champs: ChampFormulaire[], idMap: Record<string, string>): FormData {
  const fd = new FormData();
  for (const c of champs) {
    if ("texte" in c) fd.append(c.nom, replaceIds(c.texte, idMap));
    else fd.append(c.nom, new Blob([c.fichier], { type: c.type }), c.nomFichier);
  }
  return fd;
}

interface QueueItem {
  id?: number;
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
  /** Formulaire avec fichiers (photo, PDF…) : champs texte et contenu des fichiers */
  form?: ChampFormulaire[];
  tempId?: string;
  createdAt: number;
  /** NuméroH de la personne qui a fait l'opération : jamais envoyée au nom d'une autre */
  proprietaire?: string;
  /** Refusée par le serveur : gardée (jamais effacée en silence) et montrée à l'écran */
  rejete?: boolean;
  message?: string;
  /** Échecs « erreur serveur » (500) d'affilée pour cette opération */
  essais?: number;
}

export interface OfflineStatus {
  online: boolean;
  pending: number;
  syncing: boolean;
  lastSyncOk: number; // nombre d'opérations envoyées lors de la dernière synchro
  lastErrors: string[];
  /** Opérations refusées par le serveur, à corriger ou retirer */
  rejetes: { id: number; libelle: string; message: string }[];
}

let status: OfflineStatus = {
  online: typeof navigator === "undefined" ? true : navigator.onLine,
  pending: 0,
  syncing: false,
  lastSyncOk: 0,
  lastErrors: [],
  rejetes: [],
};
const listeners = new Set<(s: OfflineStatus) => void>();

function setStatus(patch: Partial<OfflineStatus>) {
  status = { ...status, ...patch };
  listeners.forEach((l) => l(status));
}

export function getOfflineStatus() {
  return status;
}

export function subscribeOfflineStatus(fn: (s: OfflineStatus) => void) {
  listeners.add(fn);
  fn(status);
  return () => {
    listeners.delete(fn);
  };
}

// ─── IndexedDB (petit utilitaire sans dépendance) ────────────────────────────

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CACHE)) db.createObjectStore(STORE_CACHE);
      if (!db.objectStoreNames.contains(STORE_QUEUE)) db.createObjectStore(STORE_QUEUE, { keyPath: "id", autoIncrement: true });
      if (!db.objectStoreNames.contains(STORE_ENVOYES)) db.createObjectStore(STORE_ENVOYES);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function idb<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        req.onsuccess = () => resolve(req.result as T);
        req.onerror = () => reject(req.error);
      })
  );
}

// Prévenir (fichier de sauvegarde…) à chaque changement des données gardées
const changementsLocaux = new Set<() => void>();
export function surChangementLocal(fn: () => void) {
  changementsLocaux.add(fn);
  return () => { changementsLocaux.delete(fn); };
}
function signalerChangement<T>(p: Promise<T>): Promise<T> {
  return p.then((r) => { changementsLocaux.forEach((fn) => { try { fn(); } catch { /* écouteur en erreur */ } }); return r; });
}

const cacheGet = (key: string) => idb<{ data: unknown; ts: number } | undefined>(STORE_CACHE, "readonly", (s) => s.get(key));
const cacheEcrire = (key: string, data: unknown, ts = Date.now()) => signalerChangement(idb(STORE_CACHE, "readwrite", (s) => s.put({ data, ts }, key)));
const cachePut = (key: string, data: unknown) => cacheEcrire(key, data);
// Données JSON gardées sur l'appareil (réponses du serveur, envois en attente) :
// leur forme dépend de chaque route, elles sont lues champ par champ.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
// Copie gardée lue comme un objet (vide si absente ou d'une autre forme)
const donneesDe = (e: { data: unknown } | undefined) => (e && e.data && typeof e.data === "object" ? e.data : {}) as Json;
const cacheKeys = () => idb<IDBValidKey[]>(STORE_CACHE, "readonly", (s) => s.getAllKeys());
const queueAll = () => idb<QueueItem[]>(STORE_QUEUE, "readonly", (s) => s.getAll());
const queueAdd = (item: QueueItem) => signalerChangement(idb(STORE_QUEUE, "readwrite", (s) => s.add(item)));
const queueDelete = (id: number) => signalerChangement(idb(STORE_QUEUE, "readwrite", (s) => s.delete(id)));
const queuePut = (item: QueueItem) => signalerChangement(idb(STORE_QUEUE, "readwrite", (s) => s.put(item)));
const noterEnvoye = (cle: string) => idb(STORE_ENVOYES, "readwrite", (s) => s.put(Date.now(), cle));
const dejaEnvoye = (cle: string) => idb<number | undefined>(STORE_ENVOYES, "readonly", (s) => s.get(cle));

// Ce que l'opération concerne, en mots simples
function libelleOperation(item: QueueItem): string {
  const segs = pathOf(item.url).split("/").filter(Boolean);
  const i = segs.findIndex((p) => p.endsWith("-mgmt"));
  const quoi = segs.slice(i + 2).filter((p) => !/^\d+$/.test(p) && !p.startsWith(TEMP_PREFIX)).join(" › ") || "enregistrement";
  const action = item.method === "POST" ? "Ajout" : item.method === "DELETE" ? "Suppression" : "Modification";
  return `${action} · ${quoi}`;
}

async function refreshPending() {
  try {
    const qui = userScope();
    const mes = (await queueAll()).filter((q) => !q.proprietaire || q.proprietaire === qui);
    setStatus({
      pending: mes.filter((q) => !q.rejete).length,
      rejetes: mes.filter((q) => q.rejete).map((q) => ({ id: q.id!, libelle: libelleOperation(q), message: q.message || "Refusée par le serveur" })),
    });
  } catch {
    /* IndexedDB indisponible */
  }
}

/** Une opération refusée : la renvoyer (après correction côté serveur) */
export async function reessayerOperation(id: number) {
  const item = (await queueAll()).find((q) => q.id === id);
  if (!item) return;
  await queuePut({ ...item, rejete: false, message: undefined, essais: 0 });
  await refreshPending();
  void syncNow();
}

/** Une opération refusée : la retirer définitivement (après confirmation de la personne) */
export async function retirerOperation(id: number) {
  await queueDelete(id);
  await refreshPending();
}

// ─── Utilitaires ─────────────────────────────────────────────────────────────

// Les données gardées sont propres à l'utilisateur connecté sur l'appareil.
function userScope(): string {
  try {
    const s = JSON.parse(localStorage.getItem("session_user") || "null");
    return s?.numeroH || s?.numero_h || "anon";
  } catch {
    return "anon";
  }
}

function absUrl(url: string) {
  return new URL(url, window.location.href).href;
}

function cacheKey(url: string) {
  return `${userScope()}|${absUrl(url)}`;
}

function pathOf(url: string) {
  return new URL(url, window.location.href).pathname;
}

function matches(url: string, patterns: RegExp[]) {
  const path = pathOf(url);
  return patterns.some((p) => p.test(path));
}

function headersToObject(h?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {};
  if (!h) return out;
  new Headers(h).forEach((v, k) => (out[k] = v));
  return out;
}

function jsonResponse(data: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

function isNetworkError(e: unknown) {
  return e instanceof TypeError || (typeof e === "object" && e !== null && "name" in e && e.name === "AbortError");
}

// Réponse JSON quelconque : un objet est lu champ par champ après vérification
type Objet = Record<string, unknown>;
const estObjet = (v: unknown): v is Objet => !!v && typeof v === "object" && !Array.isArray(v);
const champsDe = (v: unknown): Objet => (estObjet(v) ? v : {});

// Parcourt une réponse JSON et applique fn sur chaque tableau d'objets rencontré
function mapArrays(data: unknown, fn: (arr: unknown[]) => unknown[]): unknown {
  if (Array.isArray(data)) return fn(data.map((x) => mapArrays(x, fn)));
  if (data && typeof data === "object") {
    const out: Objet = {};
    for (const [k, v] of Object.entries(data)) out[k] = mapArrays(v, fn);
    return out;
  }
  return data;
}

function findById(data: unknown, id: string): Objet | null {
  if (Array.isArray(data)) {
    for (const x of data) {
      const f = findById(x, id);
      if (f) return f;
    }
  } else if (estObjet(data)) {
    if (data.id != null && String(data.id) === id) return data;
    for (const v of Object.values(data)) {
      const f = findById(v, id);
      if (f) return f;
    }
  }
  return null;
}

// ─── Mise à jour optimiste des copies locales ────────────────────────────────

async function eachCachedUnder(base: string, fn: (key: string, data: unknown, path: string) => unknown) {
  const scope = userScope() + "|";
  const keys = (await cacheKeys()).map(String).filter((k) => k.startsWith(scope + base));
  for (const key of keys) {
    const entry = await cacheGet(key);
    if (!entry) continue;
    const path = new URL(key.slice(scope.length)).pathname;
    const next = fn(key, entry.data, path);
    if (next !== undefined) await cachePut(key, next);
  }
}

async function applyOptimistic(url: string, method: string, body: unknown, tempId?: string): Promise<Objet | null> {
  const full = absUrl(url);
  const m = full.match(TENANT_BASE);
  if (!m) return null;
  const base = m[1];
  const sub = new URL(full).pathname.slice(new URL(base).pathname.length) || "/";
  const segs = sub.split("/").filter(Boolean);
  // Contenu de l'envoi (formulaire JSON) lu champ par champ
  const corps = (body && typeof body === "object" ? body : {}) as Json;

  // Appel du jour (école / madrasa) : la copie locale de ce jour reflète l'appel fait
  if (method === "POST" && sub === "/attendance" && corps && Array.isArray(corps.records) && /^\d{4}-\d{2}-\d{2}$/.test(corps.date || "")) {
    const cle = cacheKey(`${base}/attendance?date=${corps.date}`);
    const entry = await cacheGet(cle).catch((): undefined => undefined);
    const anciens: Json[] = Array.isArray(donneesDe(entry).attendance) ? donneesDe(entry).attendance : [];
    const ids = new Set(corps.records.map((r: Json) => String(r.student_id)));
    const attendance = [
      ...anciens.filter((a) => !ids.has(String(a.student_id))),
      ...corps.records.map((r: Json) => ({ ...r, est_present: r.statut !== "absent", date_presence: corps.date, _horsLigne: true })),
    ];
    await cachePut(cle, { ...donneesDe(entry), success: true, attendance, records: attendance, date: corps.date });
    return { success: true };
  }

  // Parent relié sans connexion (école / madrasa) : visible tout de suite dans
  // la liste des membres ; le serveur retrouve la personne à l'envoi
  if (method === "POST" && sub === "/members/add" && tempId && corps) {
    const identifiant = String(corps.numero_h || corps.telephone || "");
    const membre = {
      id: tempId, numero_h: corps.numero_h || identifiant, telephone_compte: corps.telephone || null, role: corps.role || "parent",
      nom_display: identifiant, enfants: corps.linked_student_id != null ? [{ id: corps.linked_student_id }] : [], is_active: true, _horsLigne: true,
    };
    const cle = cacheKey(`${base}/members`);
    const entry = await cacheGet(cle).catch((): undefined => undefined);
    const membres: Json[] = Array.isArray(donneesDe(entry).members) ? donneesDe(entry).members : [];
    await cachePut(cle, { ...donneesDe(entry), success: true, members: [membre, ...membres] });
    return membre;
  }

  // Bulletins générés sans connexion : calculés sur l'appareil avec les notes
  // gardées (même calcul que le serveur, qui les recalcule à l'envoi)
  if (method === "POST" && sub === "/bulletins/generate" && corps?.periode) {
    return genererBulletinsLocaux(base, corps);
  }

  if (method === "POST" && tempId) {
    const item: Objet = { ...champsDe(body), id: tempId, _horsLigne: true, created_at: new Date().toISOString() };
    const collection = new URL(base).pathname + sub;
    await eachCachedUnder(base, (_k, data, path) => {
      if (path !== collection) return undefined;
      let done = false;
      return mapArrays(data, (arr) => {
        if (done || (arr.length && typeof arr[0] !== "object")) return arr;
        done = true;
        return [item, ...arr];
      });
    });
    return item;
  }

  if (sub === "/settings") {
    let merged: Objet | null = null;
    await eachCachedUnder(base, (_k, data) => {
      if (!estObjet(data) || !estObjet(data.tenant)) return undefined;
      merged = { ...data.tenant, ...champsDe(body) };
      return { ...data, tenant: merged };
    });
    return merged;
  }

  // PUT / DELETE sur /collection/:id[/action]
  if (segs.length < 2) return null;
  const id = segs[1];
  const collectionPath = new URL(base).pathname + "/" + segs[0];
  const isPlainUpdate = segs.length === 2;
  // Action sur un élément (encaisser, publier, inscrire…) : ce qu'elle change
  const changement = segs.length === 3 ? changementAction(segs[2], corps) : null;
  let found: Objet | null = null;

  // Seule la liste de cette collection est touchée : un élève n° 5 et un frais
  // n° 5 sont deux choses différentes
  await eachCachedUnder(base, (_k, data, path) => {
    if (path !== collectionPath) return undefined;
    const hit = findById(data, id);
    if (!hit) return undefined;
    const maj = (x: Objet): Objet => (isPlainUpdate ? { ...x, ...champsDe(body) } : changement ? { ...x, ...changement(x) } : x);
    if (!found) found = maj(hit);
    if (method === "DELETE" && isPlainUpdate) {
      return mapArrays(data, (arr) => arr.filter((x) => !(estObjet(x) && String(x.id) === id)));
    }
    if (method === "PUT" && (isPlainUpdate || changement)) {
      return mapArrays(data, (arr) => arr.map((x) => (estObjet(x) && String(x.id) === id ? maj(x) : x)));
    }
    return undefined;
  });
  return found;
}

function mentionDe(m: number | null) {
  return m == null ? "—" : m >= 18 ? "Excellent" : m >= 16 ? "Très bien" : m >= 14 ? "Bien" : m >= 12 ? "Assez bien" : m >= 10 ? "Passable" : "Insuffisant";
}

async function genererBulletinsLocaux(base: string, body: Json) {
  const lire = async (chemin: string) => donneesDe(await cacheGet(cacheKey(base + chemin)).catch((): undefined => undefined));
  const eleves: Json[] = (await lire("/students"))?.students || [];
  const notes: Json[] = (await lire("/grades"))?.grades || [];
  const bulletinsData = (await lire("/bulletins")) || { success: true, bulletins: [] };
  const anciens: Json[] = Array.isArray(bulletinsData.bulletins) ? bulletinsData.bulletins : [];
  const annee = String(body.annee || body.annee_scolaire || "");
  const publier = !!body.publish;
  const nouveaux: Json[] = eleves.filter((e) => !e.statut || e.statut === "actif").map((e) => {
    let pts = 0, coeff = 0;
    for (const g of notes) {
      if (String(g.student_id) !== String(e.id) || g.periode !== body.periode) continue;
      if (annee && g.annee_scolaire && g.annee_scolaire !== annee) continue;
      const n = Number(g.note), max = Number(g.note_max) || 20, c = Number(g.coefficient) || 1;
      if (!Number.isNaN(n)) { pts += (n / max) * 20 * c; coeff += c; }
    }
    const moy = coeff > 0 ? Math.round((pts / coeff) * 100) / 100 : null;
    const ancien = anciens.find((b) => String(b.student_id) === String(e.id) && b.periode === body.periode && (b.annee_scolaire || "") === annee);
    return {
      ...(ancien || { id: `${TEMP_PREFIX}bulletin-${e.id}-${Date.now()}` }),
      student_id: e.id, student_prenom: e.prenom, student_nom: e.nom, niveau: e.niveau, classe: e.classe,
      periode: body.periode, annee_scolaire: annee, moyenne_generale: moy, mention: mentionDe(moy),
      is_published: !!ancien?.is_published || publier, _horsLigne: true,
    };
  });
  const gardes = anciens.filter((b) => !nouveaux.some((n) => n.id === b.id));
  await cachePut(cacheKey(base + "/bulletins"), { ...bulletinsData, success: true, bulletins: [...nouveaux, ...gardes] });
  return { success: true, generated: nouveaux.length };
}

// Effet local des actions courantes, appliqué sans connexion (seulement aux
// champs que l'élément possède déjà)
function changementAction(action: string, body: Json): ((x: Json) => Record<string, unknown>) | null {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  switch (action) {
    case "pay":
      return (x) => {
        if (!("est_paye" in x)) return {};
        const du = Number(x.montant) || 0;
        const deja = Number(x.montant_paye) || 0;
        const v = body?.versement != null && body.versement !== "" ? Number(body.versement) : null;
        const paye = v != null ? Math.min(du, deja + v) : body?.montant_paye != null && body.montant_paye !== "" ? Number(body.montant_paye) : du;
        return { montant_paye: paye, est_paye: paye >= du, date_paiement: aujourdhui };
      };
    case "publish":
      return (x) => ("is_published" in x ? { is_published: true } : {});
    case "convert":
      return (x) => ("statut" in x ? { statut: "converti" } : {});
    case "reject":
      return (x) => ("statut" in x ? { statut: "rejetee" } : {});
    case "schedule":
      return () => (body && Array.isArray(body.emploi_du_temps) ? { emploi_du_temps: body.emploi_du_temps } : {});
    default:
      return null;
  }
}

// Réponse renvoyée à l'écran pour une écriture mise en attente : { success: true }
// et, pour toute autre propriété lue (d.patient, d.student, d.invoice…),
// l'élément créé / modifié localement.
function queuedResponse(item: unknown) {
  const base: Objet = {
    success: true,
    queued: true,
    offline: true,
    message: trHors("Enregistré sur l'appareil — sera envoyé dès le retour de la connexion"),
  };
  const falsy = new Set(["conflict", "error", "errors", "then", "toJSON"]);
  const proxy = new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop as string];
      // Nombre de bulletins calculés sur l'appareil
      const gen = (item as { generated?: unknown } | null | undefined)?.generated;
      if (prop === "generated") return typeof gen === "number" ? gen : undefined;
      if (typeof prop !== "string" || falsy.has(prop)) return undefined;
      return item ?? { id: undefined };
    },
  });
  const res = jsonResponse(base, 202, { "X-Moftal-Offline": "queued" });
  Object.defineProperty(res, "json", { value: async () => proxy });
  return res;
}

// ─── Lecture ─────────────────────────────────────────────────────────────────

async function handleGet(original: typeof fetch, req: Request): Promise<Response> {
  const key = cacheKey(req.url);
  const store = (res: Response) => {
    if (!res.ok) return;
    res
      .clone()
      .json()
      .then((data) => cachePut(key, data))
      .catch(() => {});
  };

  const network = original(req.clone()).then((res) => {
    store(res);
    setStatus({ online: true });
    return res;
  });

  const fromCache = async (): Promise<Response | null> => {
    const entry = await cacheGet(key).catch((): undefined => undefined);
    return entry ? jsonResponse(entry.data, 200, { "X-Moftal-Offline": "cache" }) : null;
  };

  if (!navigator.onLine) {
    network.catch(() => {});
    const cached = await fromCache();
    if (cached) return cached;
    return network.catch(() => offlineMissing());
  }

  try {
    return await Promise.race([
      network,
      new Promise<Response>((_, reject) => setTimeout(() => reject(new TypeError("timeout")), GET_TIMEOUT_MS)),
    ]);
  } catch (e) {
    if (!isNetworkError(e)) throw e;
    const cached = await fromCache();
    if (cached) {
      network.catch(() => {});
      return cached;
    }
    // Pas de copie locale : on laisse le réseau finir (connexion lente)
    return network.catch(() => offlineMissing());
  }
}

function offlineMissing() {
  setStatus({ online: false });
  return jsonResponse(
    {
      success: false,
      offline: true,
      message: trHors("Pas de connexion — ces données n'ont pas encore été ouvertes sur cet appareil."),
    },
    503
  );
}

// ─── Écriture ────────────────────────────────────────────────────────────────

async function handleWrite(original: typeof fetch, req: Request, init?: RequestInit): Promise<Response> {
  const method = req.method.toUpperCase();
  let bodyText: string | null = null;
  let formulaire: FormData | null = null;
  if (init?.body != null) {
    if (typeof init.body === "string") bodyText = init.body;
    else if (init.body instanceof FormData) formulaire = init.body; // fichiers : gardés aussi hors ligne
    else return original(req);
  }
  // Identifiant unique de l'opération, posé DÈS le premier envoi : si la réponse
  // se perd (coupure, passerelle 504) alors que le serveur a déjà enregistré,
  // le renvoi depuis la file d'attente reprend la même clé et n'enregistre rien
  // une deuxième fois.
  const cle = req.headers.get("x-idempotency-key") || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

  const enqueue = async () => {
    if (matches(req.url, ONLINE_ONLY_PATTERNS)) {
      return jsonResponse(
        { success: false, offline: true, message: trHors("Cette action a besoin d'une connexion internet.") },
        503
      );
    }
    let body: unknown = null;
    let form: ChampFormulaire[] | undefined;
    if (formulaire) {
      const champs = await lireFormulaire(formulaire);
      if (!champs) {
        return jsonResponse(
          { success: false, offline: true, message: trHors("Fichier trop lourd pour être gardé sans connexion (30 Mo max.). Réessayez avec internet.") },
          503
        );
      }
      form = champs;
      body = Object.fromEntries(champs.filter((c): c is { nom: string; texte: string } => "texte" in c).map((c) => [c.nom, c.texte]));
    } else {
      try {
        body = bodyText ? JSON.parse(bodyText) : null;
      } catch {
        /* corps non JSON */
      }
    }
    const tempId = method === "POST" ? `${TEMP_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2, 7)}` : undefined;

    // Suppression d'un élément créé hors ligne et pas encore envoyé : on annule simplement la création
    if (method === "DELETE") {
      const pendingCreate = (await queueAll()).find((q) => q.tempId && pathOf(req.url).split("/").includes(q.tempId));
      if (pendingCreate?.id != null) {
        await queueDelete(pendingCreate.id);
        await applyOptimistic(req.url, method, null);
        await refreshPending();
        return queuedResponse(null);
      }
    }

    const headers = headersToObject(init?.headers);
    // Formulaire : le navigateur remet lui-même le bon Content-Type (avec sa « boundary »)
    if (form) delete headers["content-type"];
    // Identifiant unique : le serveur n'enregistre cette opération qu'une seule fois,
    // même si elle est envoyée deux fois après une coupure
    headers["x-idempotency-key"] = cle;
    await queueAdd({
      url: absUrl(req.url),
      method,
      headers,
      body: bodyText,
      form,
      tempId,
      createdAt: Date.now(),
      proprietaire: userScope(),
    });
    const item = await applyOptimistic(req.url, method, body, tempId).catch((): null => null);
    setStatus({ online: false });
    await refreshPending();
    return queuedResponse(item ?? (tempId ? { ...champsDe(body), id: tempId, _horsLigne: true } : body));
  };

  // Des opérations attendent encore ? Avec la connexion, on les envoie d'abord.
  if (navigator.onLine && status.pending > 0) await syncNow().catch(() => {});
  // Sans connexion : sur l'appareil. Avec la connexion, une opération qui dépend
  // d'un enregistrement pas encore envoyé passe derrière lui ; toutes les autres
  // partent tout de suite au serveur. Une opération restée bloquée dans la file
  // ne retient jamais les suivantes (sinon l'écran disait « enregistré » et rien
  // n'arrivait en base).
  const dependDUneAttente = [req.url, bodyText || ""].some((t) => t.includes(TEMP_PREFIX));
  if (!navigator.onLine || (status.pending > 0 && dependDUneAttente)) {
    return enqueue();
  }
  try {
    const avecCle = new Headers(init?.headers ?? req.headers);
    avecCle.set("x-idempotency-key", cle);
    const res = init?.body != null || !req.body
      ? await original(req.url, { ...init, method, headers: avecCle })
      : await original(req.clone());
    // Serveur momentanément injoignable (redémarrage, passerelle) : rien n'est perdu
    if ([502, 503, 504].includes(res.status) && !matches(req.url, ONLINE_ONLY_PATTERNS)) return enqueue();
    return res;
  } catch (e) {
    if (isNetworkError(e)) return enqueue();
    throw e;
  }
}

// ─── Synchronisation ─────────────────────────────────────────────────────────

let originalFetch: typeof fetch | null = null;
let syncing: Promise<void> | null = null;

// Identifiants temporaires déjà remplacés par le vrai identifiant du serveur
const ID_MAP_KEY = "moftal-offline-idmap";
function loadIdMap(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(ID_MAP_KEY) || "{}");
  } catch {
    return {};
  }
}
function rememberId(tempId: string, realId: string) {
  const map = loadIdMap();
  map[tempId] = realId;
  try {
    localStorage.setItem(ID_MAP_KEY, JSON.stringify(map));
  } catch {
    /* stockage plein */
  }
}
function replaceIds(text: string, map: Record<string, string>) {
  let out = text;
  for (const [tmp, real] of Object.entries(map)) {
    if (!out.includes(tmp)) continue;
    // "hors-ligne-…" entre guillemets devient un nombre si le vrai id est numérique
    const realJson = /^\d+$/.test(real) ? real : JSON.stringify(real);
    out = out.split(JSON.stringify(tmp)).join(realJson).split(tmp).join(real);
  }
  return out;
}

function findRealId(data: unknown): string | null {
  if (!estObjet(data)) return null;
  for (const v of Object.values(data)) {
    if (estObjet(v) && v.id != null) return String(v.id);
  }
  return data.id != null ? String(data.id) : null;
}

export function syncNow(): Promise<void> {
  if (syncing) return syncing;
  if (!originalFetch) return Promise.resolve();
  const doFetch = originalFetch;

  syncing = (async () => {
    let items: QueueItem[];
    try {
      items = (await queueAll()).sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
    } catch {
      return;
    }
    const qui = userScope();
    items = items.filter((q) => !q.rejete && (!q.proprietaire || q.proprietaire === qui));
    if (!items.length) return;
    setStatus({ syncing: true, lastSyncOk: 0, lastErrors: [] });
    let sent = 0;
    const errors: string[] = [];

    for (const item of items) {
      const idMap = loadIdMap();
      const url = replaceIds(item.url, idMap);
      const body = item.body ? replaceIds(item.body, idMap) : item.body;
      // Opération liée à un enregistrement créé hors ligne qui a été refusé (son
      // identifiant n'a jamais été remplacé) : gardée et montrée, sans bloquer
      // le reste de la file
      const textes = [url, body || "", ...(item.form || []).map((c) => ("texte" in c ? replaceIds(c.texte, idMap) : ""))];
      if (textes.some((t) => t.includes(TEMP_PREFIX))) {
        const message = "Dépend d'un enregistrement refusé par le serveur : corrigez ou retirez d'abord celui-ci.";
        errors.push(message);
        await queuePut({ ...item, rejete: true, message });
        continue;
      }
      const headers = { ...item.headers };
      const token = localStorage.getItem("token");
      if (token && headers["authorization"]) headers["authorization"] = `Bearer ${token}`;
      // Envoi d'une opération faite hors connexion : si le serveur la refuse, il
      // prévient la personne, le responsable et les administrateurs
      headers["x-moftal-replay"] = "1";
      headers["x-moftal-replay-essai"] = String((item.essais || 0) + 1);

      let res: Response;
      try {
        const corps = item.form ? refaireFormulaire(item.form, idMap) : body ?? undefined;
        res = await doFetch(url, { method: item.method, headers, body: corps });
      } catch {
        setStatus({ online: false });
        break; // toujours pas de connexion : on réessaiera plus tard
      }
      setStatus({ online: true });
      if (res.status === 401 || res.status === 402) {
        // Session expirée / accès bloqué : on garde les opérations pour plus tard
        errors.push("Reconnectez-vous pour envoyer les opérations en attente.");
        break;
      }
      if (res.status >= 500) {
        // 502/503/504 : serveur indisponible (redémarrage) → on réessaiera sans compter.
        // Autre erreur serveur répétée sur CETTE opération : elle est mise de côté
        // (gardée, visible, « Réessayer » possible) pour ne pas bloquer les suivantes.
        if ([502, 503, 504].includes(res.status)) break;
        const essais = (item.essais || 0) + 1;
        if (essais < 3) { await queuePut({ ...item, essais }); break; }
        let detail = "";
        try { detail = (await res.json())?.message || ""; } catch { /* réponse vide */ }
        const message = `Le serveur n'a pas pu enregistrer cette opération${detail ? ` : ${detail}` : ""}. Réessayez plus tard ou retirez-la.`;
        errors.push(message);
        await queuePut({ ...item, essais, rejete: true, message });
        continue;
      }

      let data: { success?: boolean; message?: string; enCours?: boolean } | null = null;
      try {
        data = await res.json();
      } catch {
        /* réponse vide */
      }
      // La même opération est déjà en train d'arriver au serveur : on réessaiera
      if (res.status === 409 && data?.enCours) break;
      if (!res.ok || data?.success === false) {
        // Refusée : gardée et montrée, jamais effacée en silence
        const message = data?.message || trHors("Opération refusée par le serveur ({a})", { a: res.status });
        errors.push(message);
        await queuePut({ ...item, rejete: true, message });
        continue;
      }
      sent++;
      const cleEnvoi = item.headers["x-idempotency-key"];
      if (cleEnvoi) await noterEnvoye(cleEnvoi).catch(() => {});
      await queueDelete(item.id!);

      const realId = item.tempId ? findRealId(data) : null;
      if (item.tempId && realId) rememberId(item.tempId, realId);
    }

    await refreshPending();
    setStatus({ syncing: false, lastSyncOk: sent, lastErrors: errors });
    if (sent > 0) window.dispatchEvent(new CustomEvent("moftal-offline-synced", { detail: { sent } }));
  })().finally(() => {
    syncing = null;
    setStatus({ syncing: false });
    // Des opérations ajoutées pendant l'envoi ? On continue.
    if (status.pending > 0 && navigator.onLine && status.lastSyncOk > 0 && !status.lastErrors.length) {
      setTimeout(() => void syncNow(), 1000);
    }
  });
  return syncing;
}

// ─── Fichier de sauvegarde (voir utils/fichierSauvegarde.ts) ─────────────────

const enBase64 = (buf: ArrayBuffer) => {
  let bin = "";
  const octets = new Uint8Array(buf);
  for (let i = 0; i < octets.length; i += 0x8000) bin += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(bin);
};
const depuisBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;

export interface DonneesLocales {
  /** Dernières copies des listes de l'établissement */
  copies: { url: string; ts: number; data: unknown }[];
  /** Enregistrements pas encore reçus par le serveur, dans l'ordre */
  operations: Json[];
}

/** Tout ce que l'appareil garde pour un établissement (base = …/api/school-mgmt/CODE) */
export async function exporterDonneesLocales(base: string): Promise<DonneesLocales> {
  const racine = absUrl(base);
  const scope = userScope() + "|";
  const copies: DonneesLocales["copies"] = [];
  for (const k of (await cacheKeys()).map(String)) {
    if (!k.startsWith(scope + racine)) continue;
    const entree = await cacheGet(k);
    if (entree) copies.push({ url: k.slice(scope.length), ts: entree.ts, data: entree.data });
  }
  const qui = userScope();
  const operations = (await queueAll())
    .filter((q) => q.url.startsWith(racine) && (!q.proprietaire || q.proprietaire === qui))
    .sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
    .map((item) => {
      const { form, ...q } = item;
      delete (q as Partial<QueueItem>).id;
      // Jamais la clé de connexion dans le fichier : celui qui le reçoit entrerait
      // dans le compte. Elle est remise à l'envoi, depuis la session ouverte.
      const headers = Object.fromEntries(Object.entries(q.headers || {}).filter(([cle]) => cle.toLowerCase() !== "authorization"));
      return {
      ...q,
      headers,
      form: form?.map((c) => ("texte" in c ? c : { nom: c.nom, type: c.type, nomFichier: c.nomFichier, base64: enBase64(c.fichier) })),
      };
    });
  return { copies, operations };
}

export interface ResultatImport { copies: number; operations: number; dejaEnvoyees: number; autreCompte: number }

/**
 * Reprend une sauvegarde : les copies plus récentes que celles de l'appareil
 * remplacent les anciennes, et les enregistrements pas encore reçus par le
 * serveur rejoignent la file d'attente (jamais en double : chaque opération
 * garde sa clé unique, et le serveur ne l'exécute qu'une fois).
 */
export async function importerDonneesLocales(base: string, donnees: DonneesLocales): Promise<ResultatImport> {
  const racine = absUrl(base);
  const scope = userScope() + "|";
  const res: ResultatImport = { copies: 0, operations: 0, dejaEnvoyees: 0, autreCompte: 0 };
  for (const c of donnees.copies || []) {
    if (typeof c?.url !== "string" || !c.url.startsWith(racine)) continue;
    const cle = scope + c.url;
    const locale = await cacheGet(cle).catch((): undefined => undefined);
    if (locale && locale.ts >= (Number(c.ts) || 0)) continue;
    await cacheEcrire(cle, c.data, Number(c.ts) || Date.now());
    res.copies++;
  }
  const qui = userScope();
  const enFile = new Set((await queueAll()).map((q) => q.headers?.["x-idempotency-key"]).filter(Boolean));
  for (const op of donnees.operations || []) {
    if (typeof op?.url !== "string" || !op.url.startsWith(racine) || typeof op.method !== "string") continue;
    if (op.proprietaire && op.proprietaire !== qui) { res.autreCompte++; continue; }
    const cleOp = op.headers?.["x-idempotency-key"];
    if (!cleOp || enFile.has(cleOp)) continue;
    if (await dejaEnvoye(cleOp).catch((): undefined => undefined)) { res.dejaEnvoyees++; continue; }
    const form = Array.isArray(op.form)
      ? op.form.map((c: Json) => (c.base64 != null ? { nom: c.nom, type: c.type, nomFichier: c.nomFichier, fichier: depuisBase64(c.base64) } : c)) as ChampFormulaire[]
      : undefined;
    const token = localStorage.getItem("token");
    const sansId: Json = { ...op, headers: { ...op.headers, ...(token ? { authorization: `Bearer ${token}` } : {}) } };
    delete sansId.id;
    await queueAdd({ ...sansId, form, proprietaire: qui, rejete: false, message: undefined, essais: 0 } as QueueItem);
    enFile.add(cleOp);
    res.operations++;
  }
  await refreshPending();
  if (res.operations && navigator.onLine) void syncNow();
  return res;
}

// ─── Installation ────────────────────────────────────────────────────────────

let installed = false;

export function installOfflineSync() {
  if (installed || typeof window === "undefined" || !("indexedDB" in window)) return;
  installed = true;
  const original = window.fetch.bind(window);
  originalFetch = original;

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    let req: Request;
    try {
      req = new Request(input, init);
    } catch {
      return original(input, init);
    }
    const method = req.method.toUpperCase();
    try {
      if (method === "GET" && matches(req.url, CACHE_PATTERNS)) return await handleGet(original, req);
      if (method !== "GET" && method !== "HEAD" && matches(req.url, QUEUE_PATTERNS)) return await handleWrite(original, req, init);
    } catch (e) {
      if (!isNetworkError(e)) console.warn("[hors-ligne]", e);
      throw e;
    }
    return original(input, init);
  };

  window.addEventListener("online", () => {
    setStatus({ online: true });
    void syncNow();
  });
  window.addEventListener("offline", () => setStatus({ online: false }));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && navigator.onLine) void syncNow();
  });
  // Filet de sécurité : l'évènement « online » n'est pas toujours fiable sur mobile
  setInterval(() => {
    if (status.pending > 0 && navigator.onLine) void syncNow();
  }, 30_000);

  void refreshPending().then(() => {
    if (navigator.onLine) void syncNow();
  });
}
