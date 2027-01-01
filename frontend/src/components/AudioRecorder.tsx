import { useTraduction, trHors } from "../i18n/traduction";
import { DUREE_MAX_AUDIO } from '../utils/dureesMedias';
import { creerEnregistreurAudio, formatFichierAudio, messageErreurMicro } from '../utils/enregistrementAudio';
import { useState, useRef, useEffect } from 'react';

/** Navigateurs intégrés des autres applications (réseaux sociaux,
 *  moteur de recherche…) qui bloquent souvent le micro/caméra au niveau du
 *  système, sans même proposer de demande d'autorisation — rien à faire
 *  côté site dans ce cas, il faut ouvrir le lien dans le vrai navigateur
 *  du téléphone (Chrome, Samsung Internet...). */
function estNavigateurIntegre(): boolean {
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|LinkedInApp|Line\/|MicroMessenger|TikTok|Snapchat|GSA\/|; wv\)/i.test(ua);
}

interface AudioRecorderProps {
  onAudioRecorded: (audioBlob: Blob) => void;
  /** Durée max en secondes (défaut 10) */
  maxDuration?: number;
  /** Mode compact pour les barres de chat (défaut false) */
  compact?: boolean;
  /** Commence à enregistrer dès l'affichage (le bouton 🎤 vient d'être touché) */
  autoStart?: boolean;
}

export function AudioRecorder({ onAudioRecorded, maxDuration: maxDemande = 10, compact = false, autoStart = false }: AudioRecorderProps) {
  const { tr } = useTraduction()
  // Un audio ne dépasse jamais 5 secondes, où qu'il soit enregistré
  const maxDuration = Math.min(maxDemande, DUREE_MAX_AUDIO);
  const [isRecording, setIsRecording] = useState(false);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const maxDurationMs = maxDuration * 1000;

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const startRecording = async () => {
    try {
      setError(null);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      // Format choisi selon le téléphone (webm sur Android, mp4 sur iPhone)
      const recorder = creerEnregistreurAudio(stream);
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: formatFichierAudio(recorder, chunksRef.current).type });
        onAudioRecorded(blob);
        setIsRecording(false);
        setDuration(0);
        stream.getTracks().forEach((t) => t.stop());
      };

      recorder.start(1000);
      setIsRecording(true);

      timerRef.current = setInterval(() => {
        setDuration((prev) => {
          const next = prev + 1000;
          if (next >= maxDurationMs) {
            stopRecording();
            return maxDurationMs;
          }
          return next;
        });
      }, 1000);
    } catch (err) {
      // Libère le micro s'il avait été ouvert
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      const name = (err as { name?: string })?.name;
      if (estNavigateurIntegre() && (name === 'NotAllowedError' || name === 'SecurityError' || !navigator.mediaDevices)) {
        setError(
          tr("Le micro ne fonctionne pas ici car ce lien s'est ouvert dans le navigateur intégré d'une autre application, pas dans Chrome directement. Ouvre le menu (⋮ ou ⋯) en haut de l'écran et choisis \"Ouvrir dans le navigateur\" ou \"Ouvrir dans Chrome\".")
        );
      } else {
        setError(messageErreurMicro(err));
      }
      console.error(err);
    }
  };

  const stopRecording = () => {
    // L'état du micro lui-même (et pas l'état React, figé au démarrage pour le minuteur)
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
      if (timerRef.current) clearInterval(timerRef.current);
    }
  };

  // Démarrage immédiat (une seule fois), sans second bouton à toucher
  const dejaDemarre = useRef(false);
  useEffect(() => {
    if (autoStart && !dejaDemarre.current) { dejaDemarre.current = true; void startRecording(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart]);

  const formatTime = (ms: number) => {
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  /* ── Mode compact (barre de chat) ── */
  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-2 flex-1">
        {!isRecording ? (
          <button
            type="button"
            onClick={startRecording}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-red-500 hover:bg-red-600 text-white rounded-full text-sm font-medium transition-colors"
          >
            <span className="w-2 h-2 bg-white rounded-full" />
            {tr("🎙️ Enregistrer")}
          </button>
        ) : (
          <>
            <span className="w-2.5 h-2.5 bg-red-500 rounded-full animate-pulse flex-shrink-0" />
            <span className="text-sm font-medium text-red-700 flex-shrink-0">{formatTime(duration)}</span>
            <div className="flex-1 h-1.5 bg-gray-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-red-500 transition-all duration-300"
                style={{ width: `${(duration / maxDurationMs) * 100}%` }}
              />
            </div>
            <button
              type="button"
              onClick={stopRecording}
              className="flex-shrink-0 px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-full text-sm font-medium transition-colors"
            >
              {tr("⏹ Stop")}
            </button>
          </>
        )}
        {error && <p className="text-xs text-red-600">{trHors(error)}</p>}
      </div>
    );
  }

  /* ── Mode normal (plein) ── */
  return (
    <div className="rounded-xl border-2 border-slate-200 bg-slate-50 p-4">
      {!isRecording ? (
        <>
          <p className="text-sm text-slate-600 mb-2">
            {tr("Cliquez pour enregistrer un message vocal (max")}{" "}{maxDuration}s).
          </p>
          <button
            type="button"
            onClick={startRecording}
            className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 text-sm font-medium flex items-center gap-2"
          >
            <span className="w-3 h-3 bg-white rounded-full" />
            {tr("Démarrer l'enregistrement")}
          </button>
        </>
      ) : (
        <>
          <div className="flex items-center gap-2 mb-2">
            <span className="w-3 h-3 bg-red-500 rounded-full animate-pulse" />
            <span className="text-sm font-medium text-slate-700">
              {formatTime(duration)} / {maxDuration}s
            </span>
          </div>
          <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden mb-2">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${(duration / maxDurationMs) * 100}%` }}
            />
          </div>
          <button
            type="button"
            onClick={stopRecording}
            className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 text-sm font-medium"
          >
            {tr("Arrêter")}
          </button>
        </>
      )}
      {error && <p className="mt-2 text-sm text-red-600">{trHors(error)}</p>}
    </div>
  );
}
