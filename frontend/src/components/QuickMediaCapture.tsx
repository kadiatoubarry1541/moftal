import { useTraduction } from "../i18n/traduction";
import { apercuFichier } from "../utils/apercuFichier";
import { useState, useRef, useEffect } from 'react';

interface QuickMediaCaptureProps {
  onCapture: (file: File, type: 'photo' | 'video' | 'audio') => void;
  onClose?: () => void;
  allowedTypes?: ('photo' | 'video' | 'audio')[];
  autoPublish?: boolean;
  /** Durée max pour vidéo/audio en secondes (défaut 60s, toujours ≤ 60s) */
  maxDurationSeconds?: number;
}

export function QuickMediaCapture({ 
  onCapture, 
  onClose,
  allowedTypes = ['photo', 'video', 'audio'],
  autoPublish = true,
  maxDurationSeconds = 60
}: QuickMediaCaptureProps) {
  const { tr } = useTraduction()
  const [mediaType, setMediaType] = useState<'photo' | 'video' | 'audio'>('photo');
  const [isRecording, setIsRecording] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [capturedMedia, setCapturedMedia] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [, setRecordingSeconds] = useState(0);
  const countdownRef = useRef<number | null>(null);
  
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);

  // Nettoyer les ressources
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
      }
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, [previewUrl]);

  // Démarrer la caméra/microphone
  const startCapture = async () => {
    try {
      setIsCapturing(true);
      const constraints = mediaType === 'audio' 
        ? { audio: true } 
        : { audio: true, video: true };
      
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      
      if (mediaType === 'photo' || mediaType === 'video') {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play();
        }
      }
    } catch (error) {
      console.error('Erreur accès média:', error);
      alert(tr("Impossible d'accéder à la caméra/microphone"));
      setIsCapturing(false);
    }
  };

  // Capturer une photo
  const capturePhoto = () => {
    if (videoRef.current && canvasRef.current) {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      
      if (ctx) {
        ctx.drawImage(video, 0, 0);
        canvas.toBlob((blob) => {
          if (blob) {
            const file = new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
            setCapturedMedia(file);
            const url = URL.createObjectURL(blob);
            setPreviewUrl(url);
            stopCapture();
            
            if (autoPublish) {
              onCapture(file, 'photo');
            }
          }
        }, 'image/jpeg', 0.9);
      }
    }
  };

  // Démarrer l'enregistrement vidéo/audio
  const startRecording = () => {
    if (!streamRef.current) return;

    // Sélectionner le premier codec supporté par le navigateur
    let mimeType = '';
    if (mediaType === 'audio') {
      const audioCodecs = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
      mimeType = audioCodecs.find(c => MediaRecorder.isTypeSupported(c)) || '';
    } else {
      const videoCodecs = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
      mimeType = videoCodecs.find(c => MediaRecorder.isTypeSupported(c)) || '';
    }

    let recorder: MediaRecorder;
    try {
      recorder = mimeType
        ? new MediaRecorder(streamRef.current, { mimeType })
        : new MediaRecorder(streamRef.current);
    } catch {
      recorder = new MediaRecorder(streamRef.current);
      mimeType = '';
    }

    mediaRecorderRef.current = recorder;
    chunksRef.current = [];

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        chunksRef.current.push(event.data);
      }
    };

    recorder.onstop = () => {
      const finalMime = mimeType || (mediaType === 'audio' ? 'audio/webm' : 'video/webm');
      const blob = new Blob(chunksRef.current, { type: finalMime });
      const ext = mediaType === 'audio' ? 'webm' : 'webm';
      const file = new File([blob], `${mediaType}-${Date.now()}.${ext}`, { type: finalMime });

      setCapturedMedia(file);
      const url = URL.createObjectURL(blob);
      setPreviewUrl(url);
      stopCapture();
      if (countdownRef.current) { window.clearInterval(countdownRef.current); countdownRef.current = null; }
      setRecordingSeconds(0);

      if (autoPublish) {
        onCapture(file, mediaType);
      }
    };

    recorder.start(1000);
    setIsRecording(true);
    setRecordingSeconds(0);

    // Timer visible (chaque seconde)
    countdownRef.current = window.setInterval(() => {
      setRecordingSeconds(s => s + 1);
    }, 1000);

    // Arrêt automatique à la durée max (max 60s)
    if (timerRef.current) window.clearTimeout(timerRef.current);
    const safeMaxMs = Math.min(maxDurationSeconds, 30) * 1000;
    timerRef.current = window.setTimeout(() => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        mediaRecorderRef.current.stop();
        setIsRecording(false);
      }
    }, safeMaxMs);
  };

  // Arrêter l'enregistrement
  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    }
  };

  // Arrêter la capture
  const stopCapture = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    setIsCapturing(false);
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  // Choisir depuis la galerie
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const type = file.type.startsWith('image/') ? 'photo' :
                   file.type.startsWith('video/') ? 'video' : 'audio';
      
      if (allowedTypes.includes(type)) {
        setCapturedMedia(file);
        const url = URL.createObjectURL(file);
        setPreviewUrl(url);
        
        if (autoPublish) {
          onCapture(file, type);
        }
      }
    }
  };

  // Publier manuellement
  const handlePublish = () => {
    if (capturedMedia) {
      const type = capturedMedia.type.startsWith('image/') ? 'photo' :
                   capturedMedia.type.startsWith('video/') ? 'video' : 'audio';
      onCapture(capturedMedia, type);
    }
  };

  // Réinitialiser
  const handleReset = () => {
    setCapturedMedia(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    stopCapture();
  };

  return (
    <div className="fixed inset-0 bg-black/90 z-50 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between p-4 bg-black/50">
        <button
          onClick={onClose || handleReset}
          className="text-white text-xl font-bold"
        >
          ✕
        </button>
        <div className="flex flex-wrap gap-2">
          {allowedTypes.includes('photo') && (
            <button
              onClick={() => {
                handleReset();
                setMediaType('photo');
              }}
              className={`px-4 py-2 rounded-lg ${
                mediaType === 'photo' ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-300'
              }`}
            >
              {tr("📷 Photo")}
            </button>
          )}
          {allowedTypes.includes('video') && (
            <button
              onClick={() => {
                handleReset();
                setMediaType('video');
              }}
              className={`px-4 py-2 rounded-lg ${
                mediaType === 'video' ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-300'
              }`}
            >
              {tr("🎥 Vidéo")}
            </button>
          )}
          {allowedTypes.includes('audio') && (
            <button
              onClick={() => {
                handleReset();
                setMediaType('audio');
              }}
              className={`px-4 py-2 rounded-lg ${
                mediaType === 'audio' ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-300'
              }`}
            >
              {tr("🎤 Audio")}
            </button>
          )}
        </div>
        <div className="w-10"></div>
      </div>

      {/* Zone de capture */}
      <div className="flex-1 flex items-center justify-center relative">
        {!isCapturing && !previewUrl && (
          <div className="text-center text-white">
            <p className="text-xl mb-4">{tr("Appuyez pour capturer")}</p>
            <div className="flex flex-wrap gap-4 justify-center">
              <button
                onClick={startCapture}
                className="px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
              >
                📷 {mediaType === 'photo' ? tr("Prendre une photo") : mediaType === 'video' ? tr("Filmer") : tr("Enregistrer audio")}
              </button>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="px-6 py-3 bg-green-600 text-white rounded-lg hover:bg-green-700"
              >
                {tr("🖼️ Galerie")}
              </button>
            </div>
          </div>
        )}

        {isCapturing && !isRecording && (
          <div className="relative w-full h-full">
            {mediaType !== 'audio' && (
              <video
                ref={videoRef}
                autoPlay
                muted
                className="w-full h-full object-contain"
              />
            )}
            {mediaType === 'audio' && (
              <div className="text-center text-white">
                <div className="text-6xl mb-4">🎤</div>
                <p className="text-xl">{tr("Enregistrement audio")}</p>
              </div>
            )}
            <div className="absolute bottom-8 left-0 right-0 flex justify-center gap-4">
              {mediaType === 'photo' && (
                <button
                  onClick={capturePhoto}
                  className="w-16 h-16 bg-white rounded-full border-4 border-gray-300 flex items-center justify-center text-2xl hover:scale-110 transition-transform"
                >
                  📷
                </button>
              )}
              {(mediaType === 'video' || mediaType === 'audio') && (
                <>
                  <button
                    onClick={startRecording}
                    className="w-16 h-16 bg-red-600 rounded-full border-4 border-white flex items-center justify-center text-white hover:scale-110 transition-transform"
                  >
                    🔴
                  </button>
                  <button
                    onClick={stopCapture}
                    className="px-4 py-2 bg-gray-700 text-white rounded-lg"
                  >
                    {tr("Annuler")}
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {isRecording && (
          <div className="text-center text-white">
            <div className="text-6xl mb-4 animate-pulse">🔴</div>
            <p className="text-xl mb-4">{tr("Enregistrement en cours...")}</p>
            <button
              onClick={stopRecording}
              className="px-6 py-3 bg-red-600 text-white rounded-lg hover:bg-red-700"
            >
              {tr("⏹️ Arrêter")}
            </button>
          </div>
        )}

        {previewUrl && !autoPublish && (
          <div className="text-center text-white">
            {mediaType === 'photo' && (
              <img src={apercuFichier(previewUrl)} alt={tr("Preview")} className="max-w-full max-h-96 mx-auto rounded-lg" />
            )}
            {mediaType === 'video' && (
              <video src={apercuFichier(previewUrl)} controls className="max-w-full max-h-96 mx-auto rounded-lg" />
            )}
            {mediaType === 'audio' && (
              <div>
                <div className="text-6xl mb-4">🎵</div>
                <audio src={apercuFichier(previewUrl)} controls className="w-full max-w-md mx-auto" />
              </div>
            )}
            <div className="flex flex-wrap gap-4 justify-center mt-4">
              <button
                onClick={handlePublish}
                className="px-6 py-3 bg-green-600 text-white rounded-lg hover:bg-green-700"
              >
                {tr("✅ Publier")}
              </button>
              <button
                onClick={handleReset}
                className="px-6 py-3 bg-gray-700 text-white rounded-lg hover:bg-gray-600"
              >
                {tr("🔄 Recommencer")}
              </button>
            </div>
          </div>
        )}

        <canvas ref={canvasRef} style={{ display: 'none' }} />
      </div>

      {/* Input file caché */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*,audio/*"
        capture="environment"
        onChange={handleFileSelect}
        style={{ display: 'none' }}
      />
    </div>
  );
}

