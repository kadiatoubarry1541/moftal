/**
 * AddPersonModal — Modal universel pour trouver une personne
 * 6 méthodes : NumeroH | Téléphone | Email | QR Code | Écrit | Vidéo
 */
import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useState, useRef, useCallback, useEffect } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import jsQR from 'jsqr';
import QrScanner from 'qr-scanner';
import { isContactPickerSupported, pickContactPhones } from '../utils/contactPicker';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5002';

type Mode = 'numeroh' | 'phone' | 'email' | 'qr';
type QrSub = 'show' | 'scan';
type PermState = 'unknown' | 'checking' | 'granted' | 'denied' | 'prompt';

interface FoundUser {
  numeroH: string;
  prenom?: string;
  nomFamille?: string;
}

interface Props {
  title: string;
  onSelect: (numeroH: string) => void;
  onClose: () => void;
  myNumeroH?: string;
  myPrenom?: string;
  myNom?: string;
}

export function AddPersonModal({ title, onSelect, onClose, myNumeroH, myPrenom, myNom }: Props) {
  const { tr } = useTraduction()
  const [mode, setMode] = useState<Mode>('numeroh');

  const [inputNumeroH, setInputNumeroH] = useState('');

  const [phoneLoading, setPhoneLoading] = useState(false);
  const [phoneError, setPhoneError] = useState('');
  const [phoneResult, setPhoneResult] = useState<FoundUser | null>(null);

  const [contactMatches, setContactMatches] = useState<FoundUser[] | null>(null);
  const [contactMatchesLoading, setContactMatchesLoading] = useState(false);
  // Contacts cochés dans la liste du téléphone, et échec éventuel de la recherche
  const [contactsChoisis, setContactsChoisis] = useState(0);
  const [contactsErreur, setContactsErreur] = useState(false);

  const [emailLoading, setEmailLoading] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [emailResult, setEmailResult] = useState<FoundUser | null>(null);

  const [qrSub, setQrSub] = useState<QrSub>('show');
  const [qrActive, setQrActive] = useState(false);
  const [qrError, setQrError] = useState('');
  const [qrFound, setQrFound] = useState<FoundUser | null>(null);
  const [qrScanning, setQrScanning] = useState(false);
  const [permState, setPermState] = useState<PermState>('unknown');

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scanIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const qrScannerRef = useRef<QrScanner | null>(null);
  const permWatcherRef = useRef<PermissionStatus | null>(null);
  const qrCameraRef = useRef<HTMLInputElement>(null);
  const qrGalleryRef = useRef<HTMLInputElement>(null);

  // ── Stop scanner ──
  const stopLiveScanner = useCallback(() => {
    if (qrScannerRef.current) { qrScannerRef.current.stop(); qrScannerRef.current.destroy(); qrScannerRef.current = null; }
    if (scanIntervalRef.current) { clearInterval(scanIntervalRef.current); scanIntervalRef.current = null; }
    if (videoRef.current?.srcObject) {
      (videoRef.current.srcObject as MediaStream).getTracks().forEach(t => t.stop());
      videoRef.current.srcObject = null;
    }
    setQrActive(false);
  }, []);

  // Nettoyage à la fermeture
  useEffect(() => {
    return () => {
      stopLiveScanner();
      if (permWatcherRef.current) { permWatcherRef.current.onchange = null; }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, []);

  // ── Vérification permission caméra ──
  const checkPermission = useCallback(async (autoStart = false) => {
    if (!navigator.permissions) { setPermState('unknown'); return; }
    try {
      setPermState('checking');
      const status = await navigator.permissions.query({ name: 'camera' as PermissionName });
      setPermState(status.state as PermState);

      // Surveiller les changements (utilisateur active dans les paramètres)
      permWatcherRef.current = status;
      status.onchange = () => {
        setPermState(status.state as PermState);
        if (status.state === 'granted') {
          setQrError('');
          // Démarrer automatiquement quand l'utilisateur vient d'activer
          startScanner();
        }
      };

      if (autoStart && status.state === 'granted') {
        startScanner();
      }
    } catch {
      setPermState('unknown');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, []);

  // Vérifier la permission dès qu'on ouvre l'onglet scanner
  useEffect(() => {
    if (mode === 'qr' && qrSub === 'scan') {
      checkPermission(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [mode, qrSub]);

  // ── Démarrer le scanner en direct (qr-scanner WebAssembly — pro) ──
  const startScanner = useCallback(async () => {
    setQrError('');
    setQrFound(null);
    stopLiveScanner();

    // Afficher l'élément vidéo dans le DOM
    setQrActive(true);

    // Attendre que React monte <video> dans le DOM
    let video: HTMLVideoElement | null = null;
    for (let i = 0; i < 30; i++) {
      video = videoRef.current;
      if (video) break;
      await new Promise(r => requestAnimationFrame(r));
    }
    if (!video) { setQrActive(false); setQrError('unknown'); return; }

    try {
      const scanner = new QrScanner(
        video,
        (result) => {
          const data = typeof result === 'string' ? result : result.data;
          if (data.startsWith('ADAM://friend/')) {
            stopLiveScanner();
            setQrFound({ numeroH: data.replace('ADAM://friend/', '').trim() });
          }
        },
        {
          preferredCamera: 'environment',
          highlightScanRegion: true,
          highlightCodeOutline: true,
          returnDetailedScanResult: true,
          maxScansPerSecond: 10,
        }
      );
      qrScannerRef.current = scanner;
      await scanner.start();
      setPermState('granted');
    } catch (err) {
      setQrActive(false);
      const name = (err as Error)?.name || String(err) || '';
      if (name.includes('NotAllowed') || name.includes('Permission')) { setPermState('denied'); setQrError('denied'); }
      else if (name.includes('NotFound') || name.includes('Devices')) setQrError('not_found');
      else if (name.includes('NotReadable') || name.includes('TrackStart')) setQrError('busy');
      else setQrError('unknown');
    }
  }, [stopLiveScanner]);

  // ── Analyser une image fixe ──
  const processImageFile = useCallback((file: File) => {
    setQrError('');
    setQrScanning(true);
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) { setQrScanning(false); return; }
        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imgData.data, imgData.width, imgData.height);
        if (code?.data.startsWith('ADAM://friend/')) {
          setQrFound({ numeroH: code.data.replace('ADAM://friend/', '').trim() });
        } else {
          setQrError('no_qr');
        }
      } finally {
        URL.revokeObjectURL(url);
        setQrScanning(false);
      }
    };
    img.onerror = () => { URL.revokeObjectURL(url); setQrScanning(false); setQrError('bad_image'); };
    img.src = url;
  }, []);

  const importContactMatches = async () => {
    const phones = await pickContactPhones();
    if (phones.length === 0) return;
    setContactMatchesLoading(true);
    setContactMatches(null);
    setContactsErreur(false);
    setContactsChoisis(phones.length ? new Set(phones.map((t) => t.replace(/[^0-9]/g, '').slice(-9))).size : 0);
    try {
      const res = await fetch(`${API_BASE}/api/friends/match-phones`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ phones, includeConnections: true }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) { setContactsErreur(true); setContactMatches([]); return; }
      setContactMatches(data.matches || []);
    } catch {
      setContactsErreur(true);
      setContactMatches([]);
    } finally {
      setContactMatchesLoading(false);
    }
  };

  const searchByPhone = async (valeur: string) => {
    if (!valeur.trim()) return;
    setPhoneLoading(true); setPhoneError(''); setPhoneResult(null);
    try {
      const res = await fetch(`${API_BASE}/api/friends/search-by-phone?tel=${encodeURIComponent(valeur.trim())}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });
      const data = await res.json();
      if (data.success && data.user) setPhoneResult({ numeroH: data.user.numeroH, prenom: data.user.prenom, nomFamille: data.user.nomFamille });
      else setPhoneError(trHors(data.message || 'Aucun compte trouvé avec ce numéro.'));
    } catch { setPhoneError(trHors('Erreur réseau. Vérifiez votre connexion.')); }
    finally { setPhoneLoading(false); }
  };

  const searchByEmail = async (valeur: string) => {
    if (!valeur.trim()) return;
    setEmailLoading(true); setEmailError(''); setEmailResult(null);
    try {
      const res = await fetch(`${API_BASE}/api/friends/search-by-email?email=${encodeURIComponent(valeur.trim())}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });
      const data = await res.json();
      if (data.success && data.user) setEmailResult({ numeroH: data.user.numeroH, prenom: data.user.prenom, nomFamille: data.user.nomFamille });
      else setEmailError(trHors(data.message || 'Aucun compte trouvé avec cet email.'));
    } catch { setEmailError(trHors('Erreur réseau. Vérifiez votre connexion.')); }
    finally { setEmailLoading(false); }
  };

  // Une seule case : on reconnaît tout seul un e-mail, un téléphone ou un NuméroH
  const chercherPersonne = () => {
    const v = inputNumeroH.trim();
    if (!v) return;
    setPhoneResult(null); setPhoneError(''); setEmailResult(null); setEmailError('');
    if (v.includes('@')) { void searchByEmail(v); return; }
    if (/^[+\d\s().-]+$/.test(v) && v.replace(/\D/g, '').length >= 6) { void searchByPhone(v); return; }
    handleSelect(v);
  };

  const switchMode = (m: Mode) => {
    stopLiveScanner();
    setMode(m);
    setPhoneResult(null); setPhoneError('');
    setEmailResult(null); setEmailError('');
    setQrFound(null); setQrError(''); setQrScanning(false);
    setContactMatches(null);
  };

  const handleClose = () => { stopLiveScanner(); onClose(); };
  const handleSelect = (n: string) => { stopLiveScanner(); onSelect(n); };

  // ── Rendu message d'erreur QR ──
  const renderQrError = () => {
    if (!qrError) return null;

    if (qrError === 'denied' || permState === 'denied') {
      return (
        <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 space-y-4">
          <div className="flex items-start gap-3">
            <span className="text-3xl">🔒</span>
            <div>
              <p className="font-bold text-amber-800 text-sm">{tr("La caméra est bloquée dans Chrome")}</p>
              <p className="text-xs text-amber-700 mt-0.5">{tr("Suivez ces 3 étapes pour l'activer :")}</p>
            </div>
          </div>
          <div className="space-y-2.5">
            {[
              { n: '1', icon: '🔒', text: 'Appuyez sur le cadenas 🔒 dans la barre d\'adresse du navigateur' },
              { n: '2', icon: '📋', text: 'Tapez sur "Autorisations du site"' },
              { n: '3', icon: '📷', text: 'Tapez "Caméra" puis sélectionnez "Autoriser"' },
            ].map(step => (
              <div key={step.n} className="flex items-start gap-2.5">
                <div className="w-6 h-6 rounded-full bg-amber-500 text-white text-xs font-bold flex items-center justify-center flex-shrink-0 mt-0.5">{step.n}</div>
                <p className="text-xs text-amber-800">{trHors(step.text)}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-amber-600 text-center">{tr("Après avoir activé, revenez ici et appuyez sur \"Réessayer\"")}</p>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => { setQrError(''); setPermState('unknown'); startScanner(); }}
              className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold"
            >
              {tr("🔄 Réessayer")}
            </button>
            <button
              onClick={() => { setQrError(''); qrCameraRef.current?.click(); }}
              className="flex-1 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-semibold"
            >
              {tr("📸 Photo")}
            </button>
          </div>
        </div>
      );
    }

    const messages: Record<string, string> = {
      not_supported: "Scan en direct non disponible sur ce navigateur.",
      not_found: "Aucune caméra détectée sur cet appareil.",
      busy: "La caméra est utilisée par une autre application. Fermez-la et réessayez.",
      no_qr: "Aucun QR Code Moftal trouvé dans cette image. Assurez-vous que le QR Code est net et bien cadré.",
      bad_image: "Impossible de lire cette image. Essayez une autre photo.",
      unknown: "Impossible d'accéder à la caméra.",
    };

    return (
      <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 space-y-2">
        <p className="text-sm text-red-700">{trHors(messages[qrError] || qrError)}</p>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => { setQrError(''); startScanner(); }}
            className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold">
            {tr("🔄 Réessayer")}
          </button>
          <button onClick={() => { setQrError(''); qrCameraRef.current?.click(); }}
            className="flex-1 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-semibold">
            {tr("📸 Photo")}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={e => { if (e.target === e.currentTarget) handleClose(); }}>
      <div className="bg-white rounded-2xl w-full shadow-2xl overflow-x-hidden overflow-y-auto" style={{ maxWidth: 460, maxHeight: '92vh' }}>

        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <h3 className="text-lg font-bold text-gray-900">➕ {title}</h3>
          <button onClick={handleClose} className="w-8 h-8 flex items-center justify-center rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100 text-xl">×</button>
        </div>

        <div className="mb-1" />

        {mode !== 'qr' && (
          <div className="px-5 pb-3">
            {/* Une seule case pour tout ; à côté : les contacts du téléphone et le QR code */}
            <div className="flex flex-wrap gap-2">
              {isContactPickerSupported() && (
                <button onClick={importContactMatches} disabled={contactMatchesLoading}
                  className="flex-1 py-2.5 border-2 border-dashed border-emerald-300 rounded-xl text-emerald-600 text-sm font-semibold hover:bg-emerald-50 flex items-center justify-center gap-2 disabled:opacity-50">
                  📱 {contactMatchesLoading ? '...' : tr("Voir mes contacts")}
                </button>
              )}
              <button onClick={() => switchMode('qr')}
                className="flex-1 py-2.5 border-2 border-dashed border-gray-300 rounded-xl text-gray-600 text-sm font-semibold hover:bg-gray-50 flex items-center justify-center gap-2">
                {tr("📷 QR code")}
              </button>
            </div>
            {contactMatches && (
              contactMatches.length === 0 ? (
                <p className="text-sm text-gray-500 text-center mt-2">{contactsErreur ? tr("Connexion impossible : la recherche n'a pas pu se faire. Réessayez.") : tr("Parmi les {n} numéro(s) choisi(s), aucun n'a encore de compte Moftal. Pour en vérifier d'autres, rouvrez la liste et cochez-les tous.", { n: contactsChoisis })}</p>
              ) : (
                <div className="mt-2 space-y-2 max-h-48 overflow-y-auto">
                  {contactMatches.map(c => (
                    <div key={c.numeroH} className="flex items-center gap-2 border border-gray-200 rounded-lg p-2">
                      <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-700 font-bold text-sm shrink-0">{c.prenom?.[0] || '?'}</div>
                      <p className="flex-1 min-w-0 text-sm font-medium text-gray-900 truncate">{c.prenom} {c.nomFamille}</p>
                      <button onClick={() => handleSelect(c.numeroH)}
                        className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold shrink-0">
                        {tr("Choisir")}
                      </button>
                    </div>
                  ))}
                </div>
              )
            )}
          </div>
        )}

        <div className="px-5 pb-4 space-y-4 overflow-y-auto" style={{ maxHeight: 'calc(92vh - 145px)' }}>

          {/* ── Une seule case : téléphone, e-mail ou NuméroH ── */}
          {mode !== 'qr' && (
            <>
              <div className="flex gap-2">
                <input type="text" value={inputNumeroH}
                  onChange={e => { setInputNumeroH(e.target.value); setPhoneResult(null); setPhoneError(''); setEmailResult(null); setEmailError(''); }}
                  onKeyDown={e => { if (e.key === 'Enter') chercherPersonne(); }}
                  className="flex-1 min-w-0 border border-gray-300 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm"
                  placeholder={tr("Téléphone, e-mail ou NuméroH")} autoFocus />
                <button onClick={chercherPersonne} disabled={phoneLoading || emailLoading || !inputNumeroH.trim()}
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-xl font-semibold text-sm">
                  {phoneLoading || emailLoading ? '...' : tr("Valider")}
                </button>
              </div>
              {(phoneError || emailError) && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{phoneError || emailError}</p>}
              {(phoneResult || emailResult) && (() => {
                const trouve = (phoneResult || emailResult)!;
                return (
                  <div className="border border-emerald-200 bg-emerald-50 rounded-xl p-4 space-y-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-emerald-200 flex items-center justify-center text-emerald-700 font-bold text-lg">{trouve.prenom?.[0] || '?'}</div>
                      <div>
                        <p className="font-semibold text-gray-900">{trouve.prenom} {trouve.nomFamille}</p>
                        <p className="text-xs text-gray-500">{trouve.numeroH}</p>
                      </div>
                    </div>
                    <button onClick={() => handleSelect(trouve.numeroH)}
                      className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-semibold text-sm">
                      {tr("Sélectionner cette personne →")}
                    </button>
                  </div>
                );
              })()}
              <button onClick={handleClose} className="w-full py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold text-sm">{tr("Annuler")}</button>
            </>
          )}

          {/* ── QR Code ── */}
          {mode === 'qr' && (
            <>
              <button onClick={() => switchMode('numeroh')} className="text-sm font-semibold text-emerald-700 hover:underline whitespace-nowrap shrink-0">{tr("← Retour")}</button>
              <div className="flex rounded-xl overflow-hidden border border-gray-200">
                <button onClick={() => { stopLiveScanner(); setQrSub('show'); setQrFound(null); setQrError(''); }}
                  className={`flex-1 py-2 text-sm font-semibold transition-colors ${qrSub === 'show' ? 'bg-emerald-600 text-white' : 'bg-gray-50 text-gray-600 hover:bg-gray-100'}`}>
                  {tr("📱 Mon QR Code")}
                </button>
                <button onClick={() => setQrSub('scan')}
                  className={`flex-1 py-2 text-sm font-semibold transition-colors ${qrSub === 'scan' ? 'bg-emerald-600 text-white' : 'bg-gray-50 text-gray-600 hover:bg-gray-100'}`}>
                  {tr("📷 Scanner")}
                </button>
              </div>

              {qrSub === 'show' && myNumeroH && (
                <div className="flex flex-col items-center gap-3 py-2">
                  <div className="bg-white border-4 border-emerald-500 rounded-2xl p-3 shadow-md">
                    <QRCodeSVG value={`ADAM://friend/${myNumeroH}`} size={180} level="M" marginSize={0} />
                  </div>
                  <p className="font-semibold text-gray-800">{myPrenom} {myNom}</p>
                  <p className="text-xs text-gray-400 text-center">{tr("Faites scanner ce QR Code pour être trouvé")}</p>
                </div>
              )}

              {qrSub === 'scan' && (
                <div className="flex flex-col gap-3">
                  {/* Inputs cachés */}
                  <input ref={qrCameraRef} type="file" accept="image/*" capture="environment" className="hidden"
                    onChange={e => { const f = e.target.files?.[0]; if (f) processImageFile(f); e.target.value = ''; }} />
                  <input ref={qrGalleryRef} type="file" accept="image/*" className="hidden"
                    onChange={e => { const f = e.target.files?.[0]; if (f) processImageFile(f); e.target.value = ''; }} />

                  {/* ── QR Code trouvé ── */}
                  {qrFound ? (
                    <div className="border-2 border-emerald-400 bg-emerald-50 rounded-2xl p-5 space-y-3 text-center">
                      <div className="text-5xl">✅</div>
                      <p className="font-bold text-gray-800 text-base">{tr("QR Code détecté !")}</p>
                      <p className="text-sm text-gray-600 font-mono bg-white rounded-lg px-3 py-2 border border-gray-200">{qrFound.numeroH}</p>
                      <button onClick={() => handleSelect(qrFound.numeroH)}
                        className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-base">
                        {tr("✅ Sélectionner cette personne")}
                      </button>
                      <button onClick={() => { setQrFound(null); setQrError(''); stopLiveScanner(); }}
                        className="w-full py-2 bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-xl text-xs font-semibold">
                        {tr("Scanner un autre")}
                      </button>
                    </div>

                  ) : qrScanning ? (
                    /* Analyse en cours */
                    <div className="flex flex-col items-center gap-3 py-8">
                      <div className="w-12 h-12 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
                      <p className="text-sm text-gray-600 font-medium">{tr("Analyse du QR Code...")}</p>
                    </div>

                  ) : qrActive ? (
                    /* ── Scanner vidéo en direct actif (qr-scanner WebAssembly) ── */
                    <div className="space-y-2">
                      <div className="relative rounded-xl overflow-hidden bg-black" style={{ minHeight: 260 }}>
                        <video ref={videoRef} className="w-full" playsInline muted style={{ display: 'block' }} />
                        <canvas ref={canvasRef} className="hidden" />
                      </div>
                      <p className="text-center text-xs text-emerald-600 font-medium">
                        {tr("🎯 Pointez vers le QR Code Moftal — détection automatique")}
                      </p>
                      <button onClick={stopLiveScanner}
                        className="w-full py-2.5 bg-gray-200 hover:bg-gray-300 text-gray-700 rounded-xl text-sm font-semibold">
                        {tr("⏹ Arrêter le scan")}
                      </button>
                    </div>

                  ) : (
                    /* ── État initial / après erreur ── */
                    <div className="space-y-3">
                      {/* Erreur / guide permission */}
                      {qrError && renderQrError()}

                      {!qrError && (
                        <>
                          {/* Vérification permission en cours */}
                          {permState === 'checking' && (
                            <div className="flex items-center gap-2 text-sm text-gray-500 py-2">
                              <div className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
                              {tr("Vérification de la caméra...")}
                            </div>
                          )}

                          {/* Bouton scan principal */}
                          <button
                            onClick={startScanner}
                            className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white rounded-2xl font-bold text-base transition-all flex items-center justify-center gap-3 shadow-lg"
                          >
                            <span className="text-2xl">📷</span>
                            <div className="text-left">
                              <div>{tr("Scanner en direct")}</div>
                              <div className="text-xs font-normal opacity-80">{tr("Ouverture de la caméra")}</div>
                            </div>
                          </button>

                          <div className="flex items-center gap-2">
                            <hr className="flex-1 border-gray-200" />
                            <span className="text-xs text-gray-400">ou</span>
                            <hr className="flex-1 border-gray-200" />
                          </div>

                          {/* Appareil photo natif */}
                          <button onClick={() => qrCameraRef.current?.click()}
                            className="w-full py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-semibold text-sm flex items-center justify-center gap-2">
                            {tr("📸 Prendre une photo du QR Code")}
                          </button>

                          {/* Galerie */}
                          <button onClick={() => qrGalleryRef.current?.click()}
                            className="w-full py-2.5 border border-gray-200 hover:bg-gray-50 text-gray-500 rounded-xl text-xs font-medium flex items-center justify-center gap-2">
                            {tr("🖼️ Choisir depuis la galerie")}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-5 pb-4 pt-2 border-t border-gray-100">
          <button onClick={handleClose}
            className="w-full py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-xl text-sm font-semibold">
            {tr("Fermer")}
          </button>
        </div>
      </div>

      {/* Animation ligne de scan */}
      <style>{`
        @keyframes scanLine {
          0%, 100% { transform: translateY(-40px); opacity: 0.3; }
          50% { transform: translateY(40px); opacity: 1; }
        }
      `}</style>
    </div>
  );
}
