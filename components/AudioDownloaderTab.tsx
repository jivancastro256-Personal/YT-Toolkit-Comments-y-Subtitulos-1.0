'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Image from 'next/image';
import {
  Music2,
  Download,
  Play,
  Scissors,
  Check,
  Clock,
  User,
  Sliders,
  FileAudio,
  ExternalLink,
  Layers,
  Loader2,
  Share2,
  ShieldCheck,
  Copy,
  KeyRound,
  ChevronDown,
  ChevronUp,
  Terminal,
  RefreshCw,
  X,
  LogOut,
  AlertTriangle,
} from 'lucide-react';
import { YouTubeVideoMetadata } from '@/lib/types';
import { formatDuration, extractVideoId } from '@/lib/youtube';

interface AudioDownloaderTabProps {
  metadata: YouTubeVideoMetadata | null;
  onAnalyzeVideo?: (videoId: string) => Promise<void>;
  onInspectVideo?: (videoId: string) => void;
}

type AudioQuality = '320k' | '256k' | '128k' | 'm4a' | 'wav';

interface QualityOption {
  id: AudioQuality;
  label: string;
  sublabel: string;
  badge: string;
  format: 'mp3' | 'm4a' | 'wav';
  bitrateKbps: number;
  description: string;
}

interface DeviceAuthFlow {
  flowId: string;
  userCode: string;
  verificationUrl: string;
}

const QUALITY_OPTIONS: QualityOption[] = [
  {
    id: '320k',
    label: 'MP3 320 kbps',
    sublabel: 'Máxima Calidad (HQ Studio)',
    badge: 'Recomendado',
    format: 'mp3',
    bitrateKbps: 320,
    description: 'Sonido cristalino de estudio, ideal para podcasting, sampleo y escucha de alta fidelidad.',
  },
  {
    id: '256k',
    label: 'MP3 256 kbps',
    sublabel: 'Alta Fidelidad (Hi-Fi)',
    badge: 'Equilibrado',
    format: 'mp3',
    bitrateKbps: 256,
    description: 'Equilibrio perfecto entre fidelidad acústica superior y peso de archivo optimizado.',
  },
  {
    id: '128k',
    label: 'MP3 128 kbps',
    sublabel: 'Estándar Ligero',
    badge: 'Ultraligero',
    format: 'mp3',
    bitrateKbps: 128,
    description: 'Archivo ultraligero que ocupa poco espacio, perfecto para notas de voz o dictados.',
  },
  {
    id: 'm4a',
    label: 'M4A / AAC',
    sublabel: 'Audio Original de YouTube',
    badge: 'Sin Recodificar',
    format: 'm4a',
    bitrateKbps: 128,
    description: 'Flujo original directo de YouTube con compresión AAC nativa sin pérdida por recompresión.',
  },
  {
    id: 'wav',
    label: 'WAV 16-bit',
    sublabel: 'Audio PCM Sin Pérdida',
    badge: 'Lossless',
    format: 'wav',
    bitrateKbps: 1411,
    description: 'Formato sin compresión ideal para software de producción musical (DAWs como Ableton o FL Studio).',
  },
];

function parseTimeToSecondsClient(value: string): number | null {
  if (!value.trim()) return null;
  const parts = value.trim().split(':').map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return null;
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

export function AudioDownloaderTab({
  metadata,
  onAnalyzeVideo,
  onInspectVideo,
}: AudioDownloaderTabProps) {
  const [customInputUrl, setCustomInputUrl] = useState('');
  const [isLoadingUrl, setIsLoadingUrl] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Estado de vinculación de sesión YouTube TV OAuth (persiste en servidor)
  const [ytAuthConnected, setYtAuthConnected] = useState(false);

  // Opciones opcionales de respaldo (Cookies / Cobalt)
  const [customCookies, setCustomCookies] = useState('');
  const [customCobaltUrl, setCustomCobaltUrl] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/youtube/auth')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && typeof data.authenticated === 'boolean') {
          setYtAuthConnected(data.authenticated);
        }
      })
      .catch(() => {
        // Ignorar error inicial de consulta
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleDisconnectYouTube = async () => {
    try {
      await fetch('/api/youtube/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout' }),
      });
    } catch {
      // Ignorar
    }
    setYtAuthConnected(false);
  };

  const handleAnalyzeCustomUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setUrlError(null);
    const id = extractVideoId(customInputUrl);
    if (!id) {
      setUrlError('Ingresa un enlace válido de YouTube o un ID de 11 caracteres.');
      return;
    }
    if (onAnalyzeVideo) {
      setIsLoadingUrl(true);
      try {
        await onAnalyzeVideo(id);
        setCustomInputUrl('');
      } catch (err: unknown) {
        setUrlError((err as Error)?.message || 'No se pudo cargar el video.');
      } finally {
        setIsLoadingUrl(false);
      }
    }
  };

  const handleCopyAudioLink = () => {
    if (!metadata) return;
    const directAudioLink = `https://www.youtube.com/watch?v=${metadata.videoId}`;
    navigator.clipboard.writeText(directAudioLink);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Encabezado del estudio de descarga de audio */}
      <div className="rounded-2xl border border-neutral-200/90 bg-white dark:border-slate-800 dark:bg-slate-900/60 p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400">
                <Music2 className="h-4 w-4" />
              </div>
              <h2 className="text-xl font-bold text-[#121111] dark:text-slate-100 font-heading">
                Descargador de Audio MP3 / M4A / WAV
              </h2>
              {ytAuthConnected && (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>YouTube verificado</span>
                </span>
              )}
            </div>
            <p className="text-xs text-[#5B5B66] dark:text-slate-400">
              Extrae y codifica con FFmpeg la pista de audio real en MP3 (hasta 320 kbps), M4A o WAV con metadatos ID3 y recorte de fragmentos.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ytAuthConnected && (
              <button
                type="button"
                onClick={handleDisconnectYouTube}
                className="flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs font-semibold text-[#5B5B66] hover:text-rose-600 hover:bg-neutral-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-rose-400 dark:hover:bg-slate-800 transition-colors shadow-2xs cursor-pointer"
                title="Desvincular verificación de YouTube"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Desvincular</span>
              </button>
            )}
            {metadata && (
              <>
                <button
                  type="button"
                  onClick={handleCopyAudioLink}
                  className="flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs font-semibold text-[#121111] hover:bg-neutral-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors shadow-2xs cursor-pointer"
                  title="Copiar enlace de YouTube"
                >
                  {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Share2 className="h-3.5 w-3.5" />}
                  <span>{copiedLink ? 'Enlace copiado' : 'Copiar enlace'}</span>
                </button>
                {onInspectVideo && (
                  <button
                    type="button"
                    onClick={() => onInspectVideo(metadata.videoId)}
                    className="flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs font-semibold text-[#121111] hover:bg-neutral-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors shadow-2xs cursor-pointer"
                    title="Ver en el inspector de metadatos"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>Ver Inspector</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {!metadata ? (
        <div className="rounded-2xl border border-dashed border-neutral-200 bg-[#FAFAFA] dark:border-slate-800 dark:bg-slate-900/30 p-8 sm:p-12 text-center space-y-6">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200/50 dark:border-emerald-800/40 shadow-xs">
            <Music2 className="h-7 w-7" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h3 className="text-base font-bold text-[#121111] dark:text-slate-200 font-heading">
              Ingresa un video para extraer su audio
            </h3>
            <p className="text-xs text-[#5B5B66] dark:text-slate-400 leading-relaxed">
              Pega cualquier enlace de YouTube o selecciona un video desde el buscador o biblioteca para descargarlo en formato MP3, M4A o WAV.
            </p>
          </div>

          <form onSubmit={handleAnalyzeCustomUrl} className="max-w-xl mx-auto space-y-2">
            <div className="flex flex-col sm:flex-row items-center gap-2">
              <input
                type="text"
                value={customInputUrl}
                onChange={(e) => {
                  setCustomInputUrl(e.target.value);
                  if (urlError) setUrlError(null);
                }}
                placeholder="https://www.youtube.com/watch?v=... o ID de video"
                className="w-full rounded-xl border border-neutral-200 bg-white py-3 px-4 text-xs sm:text-sm text-[#121111] placeholder-[#5B5B66]/70 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 shadow-2xs"
              />
              <button
                type="submit"
                disabled={!customInputUrl.trim() || isLoadingUrl}
                className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500 py-3 px-5 text-xs sm:text-sm font-bold text-white shadow-xs hover:shadow-md transition-all whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {isLoadingUrl ? <Loader2 className="h-4 w-4 animate-spin" /> : <Music2 className="h-4 w-4" />}
                <span>{isLoadingUrl ? 'Cargando...' : 'Cargar Audio'}</span>
              </button>
            </div>
            {urlError && (
              <p className="text-xs text-rose-600 dark:text-rose-400 text-left px-1">{urlError}</p>
            )}
          </form>
        </div>
      ) : (
        <AudioStudioWorkspace
          key={metadata.videoId}
          metadata={metadata}
          ytAuthConnected={ytAuthConnected}
          onAuthConnected={() => setYtAuthConnected(true)}
          customCookies={customCookies}
          setCustomCookies={setCustomCookies}
          customCobaltUrl={customCobaltUrl}
          setCustomCobaltUrl={setCustomCobaltUrl}
        />
      )}
    </div>
  );
}

interface AudioStudioWorkspaceProps {
  metadata: YouTubeVideoMetadata;
  ytAuthConnected: boolean;
  onAuthConnected: () => void;
  customCookies: string;
  setCustomCookies: (val: string) => void;
  customCobaltUrl: string;
  setCustomCobaltUrl: (val: string) => void;
}

function AudioStudioWorkspace({
  metadata,
  ytAuthConnected,
  onAuthConnected,
  customCookies,
  setCustomCookies,
  customCobaltUrl,
  setCustomCobaltUrl,
}: AudioStudioWorkspaceProps) {
  const durationSec = metadata.durationSeconds || 180;
  const fullDurationLabel = metadata.duration || formatDuration(durationSec);

  const [selectedQuality, setSelectedQuality] = useState<AudioQuality>('320k');
  const [showEmbedPreview, setShowEmbedPreview] = useState(false);

  // Recorte de fragmento opcional
  const [isTrimActive, setIsTrimActive] = useState(false);
  const [trimStart, setTrimStart] = useState('00:00');
  const [trimEnd, setTrimEnd] = useState(fullDurationLabel);

  // Estado real de descarga
  const [isProcessing, setIsProcessing] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadStep, setDownloadStep] = useState<string>('');
  const [downloadSuccess, setDownloadSuccess] = useState(false);
  const [lastSourceLabel, setLastSourceLabel] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [isBotBlocked, setIsBotBlocked] = useState(false);

  // Estado de verificación rápida en 1 clic (YouTube Device Code)
  const [deviceFlow, setDeviceFlow] = useState<DeviceAuthFlow | null>(null);
  const [isStartingAuth, setIsStartingAuth] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [copiedDeviceCode, setCopiedDeviceCode] = useState(false);

  // Paneles secundarios
  const [showBrowserAlternatives, setShowBrowserAlternatives] = useState(false);
  const [showAdvancedConfig, setShowAdvancedConfig] = useState(false);
  const [copiedYtUrl, setCopiedYtUrl] = useState(false);
  const [copiedYtdlpCmd, setCopiedYtdlpCmd] = useState(false);

  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopPolling();
    };
  }, [stopPolling]);

  const currentOption = QUALITY_OPTIONS.find((q) => q.id === selectedQuality) || QUALITY_OPTIONS[0];

  const effectiveDurationSec = (() => {
    if (!isTrimActive) return durationSec;
    const s = parseTimeToSecondsClient(trimStart) ?? 0;
    const e = parseTimeToSecondsClient(trimEnd) ?? durationSec;
    return Math.max(1, e - s);
  })();

  const estimatedSizeBytes = (effectiveDurationSec * currentOption.bitrateKbps * 1000) / 8;
  const estimatedSizeMB = Math.max(0.1, estimatedSizeBytes / (1024 * 1024)).toFixed(1);

  const youtubeUrl = `https://www.youtube.com/watch?v=${metadata.videoId}`;
  const ytdlpCommand = `yt-dlp -x --audio-format ${currentOption.format} "${youtubeUrl}"`;

  const startDeviceVerification = useCallback(async () => {
    stopPolling();
    setIsStartingAuth(true);
    setAuthError(null);

    try {
      const res = await fetch('/api/youtube/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start' }),
      });
      const data = await res.json();
      if (!res.ok || !data?.flowId || !data?.user_code) {
        throw new Error(data?.error || 'No se pudo iniciar la verificación con YouTube.');
      }

      setDeviceFlow({
        flowId: data.flowId,
        userCode: data.user_code,
        verificationUrl: data.verification_url || 'https://www.google.com/device',
      });
    } catch (err: unknown) {
      setAuthError((err as Error)?.message || 'Error generando el código de verificación.');
    } finally {
      setIsStartingAuth(false);
    }
  }, [stopPolling]);

  const handleDownloadAudio = useCallback(async () => {
    setIsProcessing(true);
    setDownloadProgress(15);
    setDownloadStep('Resolviendo flujo de audio desde YouTube...');
    setDownloadSuccess(false);
    setAudioError(null);
    setIsBotBlocked(false);
    setLastSourceLabel(null);

    let progressTimer: ReturnType<typeof setInterval> | null = null;

    try {
      progressTimer = setInterval(() => {
        setDownloadProgress((prev) => (prev < 82 ? prev + 6 : prev));
      }, 900);

      setDownloadStep(`Extrayendo y codificando ${currentOption.label} con FFmpeg...`);

      const response = await fetch('/api/youtube/audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoId: metadata.videoId,
          format: currentOption.format,
          bitrate: selectedQuality,
          title: metadata.title,
          artist: metadata.channelTitle,
          start: isTrimActive ? trimStart : undefined,
          end: isTrimActive ? trimEnd : undefined,
          cookies: customCookies.trim() || undefined,
          cobaltUrl: customCobaltUrl.trim() || undefined,
        }),
      });

      if (progressTimer) clearInterval(progressTimer);

      const contentType = (response.headers.get('content-type') || '').toLowerCase();

      if (response.ok && (contentType.includes('audio') || contentType.includes('octet-stream'))) {
        setDownloadProgress(92);
        setDownloadStep('Transfiriendo archivo de audio a tu dispositivo...');

        const blob = await response.blob();
        if (blob.size <= 0) {
          throw new Error('El archivo de audio recibido está vacío.');
        }

        const sourceHeader = response.headers.get('x-audio-source');
        if (sourceHeader) setLastSourceLabel(sourceHeader);

        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const ext = currentOption.format;
        const cleanTitle = metadata.title.replace(/[\\/:*?"<>|]/g, '').trim() || `audio-${metadata.videoId}`;
        a.download = `${cleanTitle} [${currentOption.label}].${ext}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);

        setDownloadProgress(100);
        setDownloadStep('¡Audio real descargado con éxito!');
        setDownloadSuccess(true);
        setTimeout(() => {
          setDownloadSuccess(false);
        }, 5000);
        return;
      }

      let errMsg = `No se pudo descargar el audio (HTTP ${response.status}).`;
      let botFlag = response.status === 422;

      try {
        const errData = await response.json();
        if (errData?.error) errMsg = errData.error;
        if (typeof errData?.botBlocked === 'boolean') botFlag = errData.botBlocked;
      } catch {
        // Ignorar fallo de parseo
      }

      setAudioError(errMsg);
      setIsBotBlocked(botFlag);
      setDownloadProgress(0);
      setDownloadStep('');

      // Si YouTube solicitó verificación anti-bot y no hay flujo activo, iniciar generación de código de 1 paso
      if (botFlag && !ytAuthConnected) {
        void startDeviceVerification();
      }
    } catch (err: unknown) {
      if (progressTimer) clearInterval(progressTimer);
      setAudioError((err as Error)?.message || 'Error de red al intentar descargar el audio.');
      setDownloadProgress(0);
      setDownloadStep('');
    } finally {
      if (progressTimer) clearInterval(progressTimer);
      setIsProcessing(false);
    }
  }, [
    metadata.videoId,
    metadata.title,
    metadata.channelTitle,
    currentOption.format,
    currentOption.label,
    selectedQuality,
    isTrimActive,
    trimStart,
    trimEnd,
    customCookies,
    customCobaltUrl,
    ytAuthConnected,
    startDeviceVerification,
  ]);

  // Polling automático mientras exista un deviceFlow activo
  useEffect(() => {
    if (!deviceFlow) {
      stopPolling();
      return;
    }

    const activeFlowId = deviceFlow.flowId;

    pollTimerRef.current = setInterval(async () => {
      try {
        const res = await fetch('/api/youtube/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'poll', flowId: activeFlowId }),
        });
        const data = await res.json();

        if (data?.status === 'authenticated') {
          stopPolling();
          setDeviceFlow(null);
          setIsBotBlocked(false);
          setAudioError(null);
          setAuthError(null);
          onAuthConnected();
          void handleDownloadAudio();
        } else if (data?.status === 'error') {
          stopPolling();
          setDeviceFlow(null);
          setAuthError(data.error || 'El código de verificación expiró. Genera uno nuevo.');
        }
      } catch {
        // Reintentar en el siguiente ciclo
      }
    }, 4000);

    return () => {
      stopPolling();
    };
  }, [deviceFlow, stopPolling, onAuthConnected, handleDownloadAudio]);

  const handleCopyDeviceCode = () => {
    if (!deviceFlow) return;
    navigator.clipboard.writeText(deviceFlow.userCode);
    setCopiedDeviceCode(true);
    setTimeout(() => setCopiedDeviceCode(false), 2000);
  };

  const handleCopyYtUrl = () => {
    navigator.clipboard.writeText(youtubeUrl);
    setCopiedYtUrl(true);
    setTimeout(() => setCopiedYtUrl(false), 2000);
  };

  const handleCopyYtdlp = () => {
    navigator.clipboard.writeText(ytdlpCommand);
    setCopiedYtdlpCmd(true);
    setTimeout(() => setCopiedYtdlpCmd(false), 2000);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Columna Izquierda: Tarjeta del video y Vista Previa Real de YouTube */}
      <div className="lg:col-span-5 space-y-4">
        <div className="rounded-2xl border border-neutral-200/90 bg-white dark:border-slate-800 dark:bg-slate-900/60 p-5 shadow-xs space-y-4">
          <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-neutral-900 border border-neutral-200 dark:border-slate-800 shadow-xs">
            {showEmbedPreview ? (
              <>
                <iframe
                  src={`https://www.youtube-nocookie.com/embed/${metadata.videoId}?autoplay=1&rel=0`}
                  title={metadata.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="h-full w-full border-0"
                />
                <button
                  type="button"
                  onClick={() => setShowEmbedPreview(false)}
                  className="absolute top-2 right-2 flex items-center gap-1 rounded-lg bg-black/75 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-black transition-colors cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Cerrar</span>
                </button>
              </>
            ) : (
              <>
                <Image
                  src={metadata.thumbnails.hq.url}
                  alt={metadata.title}
                  fill
                  sizes="(max-width: 1024px) 100vw, 40vw"
                  referrerPolicy="no-referrer"
                  className="object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent flex flex-col justify-between p-3">
                  <span className="self-start rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white tracking-wide">
                    PISTA LISTA PARA EXTRAER
                  </span>

                  <button
                    type="button"
                    onClick={() => setShowEmbedPreview(true)}
                    className="self-center flex items-center gap-2 rounded-xl bg-black/70 hover:bg-emerald-600 text-white px-4 py-2 text-xs font-bold backdrop-blur-xs border border-white/20 transition-all cursor-pointer shadow-md"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>Escuchar audio original</span>
                  </button>

                  <div className="flex items-center justify-between text-white text-[11px] font-mono">
                    <span className="flex items-center gap-1 bg-black/60 px-2 py-0.5 rounded backdrop-blur-xs">
                      <Clock className="h-3 w-3" />
                      {isTrimActive ? `${trimStart} → ${trimEnd}` : fullDurationLabel}
                    </span>
                    <span className="bg-black/60 px-2 py-0.5 rounded backdrop-blur-xs">
                      ~{estimatedSizeMB} MB
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[#121111] dark:text-slate-100 font-heading line-clamp-2 leading-snug">
              {metadata.title}
            </h3>
            <div className="flex items-center gap-2 text-xs text-[#5B5B66] dark:text-slate-400">
              <User className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span className="font-medium truncate">{metadata.channelTitle}</span>
            </div>
          </div>

          <div className="text-[11px] text-[#5B5B66] dark:text-slate-400 space-y-1.5 pt-2 border-t border-neutral-100 dark:border-slate-800/80">
            <span className="font-semibold text-[#121111] dark:text-slate-300 block">
              Metadatos ID3 aplicados por FFmpeg:
            </span>
            <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono">
              <div className="truncate">
                · Pista: <span className="text-[#121111] dark:text-slate-300">{metadata.title}</span>
              </div>
              <div className="truncate">
                · Artista: <span className="text-[#121111] dark:text-slate-300">{metadata.channelTitle}</span>
              </div>
              <div>
                · Álbum: <span className="text-[#121111] dark:text-slate-300">YouTube Content Toolkit</span>
              </div>
              <div>
                · Códec: <span className="text-[#121111] dark:text-slate-300">{currentOption.format.toUpperCase()} ({currentOption.bitrateKbps} kbps)</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Columna Derecha: Configuración de Formato, Recorte y Descarga Real */}
      <div className="lg:col-span-7 space-y-4">
        <div className="rounded-2xl border border-neutral-200/90 bg-white dark:border-slate-800 dark:bg-slate-900/60 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-sm font-bold text-[#121111] dark:text-slate-100 font-heading">
                Selecciona Calidad y Formato de Audio
              </h3>
            </div>
            <span className="text-[11px] font-mono text-[#5B5B66] dark:text-slate-400">
              Estimado: ~{estimatedSizeMB} MB
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {QUALITY_OPTIONS.map((opt) => {
              const isSelected = selectedQuality === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedQuality(opt.id)}
                  className={`relative flex flex-col p-3.5 rounded-xl text-left border transition-all cursor-pointer ${
                    isSelected
                      ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20 dark:border-emerald-500/80 shadow-xs ring-1 ring-emerald-500/40'
                      : 'border-neutral-200 bg-white hover:border-neutral-300 dark:border-slate-800 dark:bg-slate-900/40 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between w-full mb-1">
                    <span className="text-xs font-bold text-[#121111] dark:text-slate-100">
                      {opt.label}
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                        isSelected
                          ? 'bg-emerald-600 text-white'
                          : 'bg-neutral-100 text-[#5B5B66] dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {opt.badge}
                    </span>
                  </div>
                  <span className="text-[11px] text-[#5B5B66] dark:text-slate-400 font-medium">
                    {opt.sublabel}
                  </span>
                  <p className="text-[10px] text-[#5B5B66]/80 dark:text-slate-500 mt-2 leading-relaxed">
                    {opt.description}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Opción de Recorte / Descargar fragmento real vía FFmpeg */}
          <div className="pt-2 border-t border-neutral-100 dark:border-slate-800">
            <div className="flex items-center justify-between mb-2">
              <button
                type="button"
                onClick={() => setIsTrimActive(!isTrimActive)}
                className="flex items-center gap-2 text-xs font-semibold text-[#121111] dark:text-slate-300 hover:text-emerald-600 transition-colors cursor-pointer"
              >
                <Scissors className="h-3.5 w-3.5 text-emerald-600" />
                <span>¿Descargar solo un fragmento o clip?</span>
              </button>
              <span className="text-[10px] text-[#5B5B66] dark:text-slate-400">
                {isTrimActive ? 'Recorte activo' : 'Audio completo'}
              </span>
            </div>

            {isTrimActive && (
              <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-[#FAFAFA] dark:bg-slate-950 border border-neutral-200 dark:border-slate-800 mt-2">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-[#5B5B66] dark:text-slate-400">Inicio:</span>
                  <input
                    type="text"
                    value={trimStart}
                    onChange={(e) => setTrimStart(e.target.value)}
                    placeholder="00:00"
                    className="w-20 rounded-lg border border-neutral-200 bg-white dark:border-slate-700 dark:bg-slate-900 px-2 py-1 text-xs font-mono text-center text-[#121111] dark:text-slate-200"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-[#5B5B66] dark:text-slate-400">Fin:</span>
                  <input
                    type="text"
                    value={trimEnd}
                    onChange={(e) => setTrimEnd(e.target.value)}
                    placeholder={fullDurationLabel}
                    className="w-20 rounded-lg border border-neutral-200 bg-white dark:border-slate-700 dark:bg-slate-900 px-2 py-1 text-xs font-mono text-center text-[#121111] dark:text-slate-200"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTrimStart('00:00');
                    setTrimEnd(fullDurationLabel);
                  }}
                  className="text-[11px] text-emerald-600 hover:underline ml-auto cursor-pointer"
                >
                  Restablecer al video completo
                </button>
              </div>
            )}
          </div>

          {/* Botón principal de Descarga */}
          <div className="pt-2 space-y-3">
            <button
              type="button"
              onClick={handleDownloadAudio}
              disabled={isProcessing}
              className="w-full flex items-center justify-center gap-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500 py-3.5 px-4 text-sm font-bold text-white shadow-sm hover:shadow-md transition-all cursor-pointer disabled:opacity-50"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{downloadStep || 'Extrayendo y codificando audio...'}</span>
                </>
              ) : downloadSuccess ? (
                <>
                  <Check className="h-4 w-4 text-white" />
                  <span>
                    ¡Descargado ({currentOption.label}){lastSourceLabel ? ` · ${lastSourceLabel}` : ''}!
                  </span>
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  <span>
                    Descargar Audio {currentOption.label} (~{estimatedSizeMB} MB)
                  </span>
                </>
              )}
            </button>

            {isProcessing && (
              <div className="space-y-1.5">
                <div className="h-1.5 w-full bg-neutral-200 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${downloadProgress}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#5B5B66] dark:text-slate-400 font-mono">
                  <span>{downloadStep}</span>
                  <span>{downloadProgress}%</span>
                </div>
              </div>
            )}

            {/* Flujo integrado de verificación en 1 paso para desbloquear descargas directas */}
            {(isBotBlocked || deviceFlow || isStartingAuth || authError) && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 dark:border-emerald-800/70 dark:bg-emerald-950/25 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <h4 className="text-xs font-bold text-emerald-950 dark:text-emerald-200">
                        Verificación rápida de YouTube (1 sola vez · 10 segundos)
                      </h4>
                      <p className="text-[11px] text-emerald-900/85 dark:text-emerald-300/90 leading-relaxed">
                        YouTube pidió confirmar que no eres un bot para descargar este video desde el servidor. Confirma este código en tu cuenta y la descarga arrancará automáticamente aquí mismo.
                      </p>
                    </div>
                  </div>
                  {deviceFlow && (
                    <button
                      type="button"
                      onClick={() => {
                        stopPolling();
                        setDeviceFlow(null);
                      }}
                      className="text-emerald-800/70 hover:text-emerald-950 dark:text-emerald-300 dark:hover:text-white cursor-pointer"
                      title="Cancelar verificación"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {isStartingAuth && (
                  <div className="flex items-center gap-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Generando código de verificación de YouTube...</span>
                  </div>
                )}

                {deviceFlow && (
                  <div className="rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/60 p-3.5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <span className="text-[10px] uppercase tracking-wider font-semibold text-[#5B5B66] dark:text-slate-400 block">
                          1. Tu código de activación
                        </span>
                        <div className="flex items-center gap-2 mt-1">
                          <code className="text-lg font-extrabold tracking-widest font-mono text-[#121111] dark:text-white bg-neutral-100 dark:bg-slate-800 px-3 py-1 rounded-lg select-all">
                            {deviceFlow.userCode}
                          </code>
                          <button
                            type="button"
                            onClick={handleCopyDeviceCode}
                            className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-[#121111] dark:text-slate-200 hover:bg-neutral-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          >
                            {copiedDeviceCode ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>{copiedDeviceCode ? 'Copiado' : 'Copiar'}</span>
                          </button>
                        </div>
                      </div>

                      <a
                        href={deviceFlow.verificationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition-colors whitespace-nowrap"
                      >
                        <span>2. Abrir google.com/device</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-emerald-700 dark:text-emerald-300 pt-1 border-t border-neutral-100 dark:border-slate-800">
                      <span className="flex items-center gap-1.5">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Esperando confirmación... la descarga iniciará automáticamente al aprobar.</span>
                      </span>
                      <button
                        type="button"
                        onClick={startDeviceVerification}
                        className="text-[11px] font-semibold underline hover:text-emerald-900 dark:hover:text-emerald-100 cursor-pointer"
                      >
                        Nuevo código
                      </button>
                    </div>
                  </div>
                )}

                {!deviceFlow && !isStartingAuth && (
                  <button
                    type="button"
                    onClick={startDeviceVerification}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>Generar código de verificación</span>
                  </button>
                )}

                {authError && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">{authError}</p>
                )}

                {/* Acordeón secundario con enlaces directos desde navegador y yt-dlp */}
                <div className="pt-1 border-t border-emerald-200/70 dark:border-emerald-800/50">
                  <button
                    type="button"
                    onClick={() => setShowBrowserAlternatives(!showBrowserAlternatives)}
                    className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-900 dark:text-emerald-300 hover:underline cursor-pointer"
                  >
                    {showBrowserAlternatives ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    <span>¿Prefieres descargar sin iniciar sesión? Ver enlaces directos o comando yt-dlp</span>
                  </button>

                  {showBrowserAlternatives && (
                    <div className="mt-2.5 space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleCopyYtUrl}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-white dark:bg-slate-900 border border-neutral-300 dark:border-slate-700 px-3 py-1.5 text-[11px] font-semibold text-[#121111] dark:text-slate-200 hover:bg-neutral-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          {copiedYtUrl ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>{copiedYtUrl ? 'URL copiada' : 'Copiar URL'}</span>
                        </button>
                        <a
                          href="https://cobalt.tools/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-white dark:bg-slate-900 border border-neutral-300 dark:border-slate-700 px-3 py-1.5 text-[11px] font-semibold text-[#121111] dark:text-slate-200 hover:bg-neutral-50 dark:hover:bg-slate-800 transition-colors"
                        >
                          <span>Cobalt.tools</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <a
                          href="https://cnvmp3.com/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-white dark:bg-slate-900 border border-neutral-300 dark:border-slate-700 px-3 py-1.5 text-[11px] font-semibold text-[#121111] dark:text-slate-200 hover:bg-neutral-50 dark:hover:bg-slate-800 transition-colors"
                        >
                          <span>CnvMP3 (320k)</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <a
                          href="https://ezmp3.cc/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-white dark:bg-slate-900 border border-neutral-300 dark:border-slate-700 px-3 py-1.5 text-[11px] font-semibold text-[#121111] dark:text-slate-200 hover:bg-neutral-50 dark:hover:bg-slate-800 transition-colors"
                        >
                          <span>EzMP3</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>

                      <div className="rounded-lg bg-white/90 dark:bg-slate-900/90 border border-neutral-200 dark:border-slate-800 p-2.5 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-[10px] font-semibold text-[#5B5B66] dark:text-slate-400">
                            <Terminal className="h-3 w-3" />
                            <span>Comando directo en terminal (yt-dlp):</span>
                          </span>
                          <button
                            type="button"
                            onClick={handleCopyYtdlp}
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                          >
                            {copiedYtdlpCmd ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                            <span>{copiedYtdlpCmd ? 'Copiado' : 'Copiar'}</span>
                          </button>
                        </div>
                        <code className="block text-[10px] font-mono text-[#121111] dark:text-slate-200 break-all select-all">
                          {ytdlpCommand}
                        </code>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Errores genéricos no relacionados a bot-check */}
            {audioError && !isBotBlocked && (
              <div className="rounded-xl border border-rose-300 bg-rose-50/90 dark:border-rose-800/70 dark:bg-rose-950/30 p-3.5 flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <p className="text-xs text-rose-900 dark:text-rose-200">{audioError}</p>
              </div>
            )}

            {/* Panel desplegable opcional de Cookies / Cobalt API */}
            <div className="rounded-xl border border-neutral-200 dark:border-slate-800 bg-[#FAFAFA] dark:bg-slate-950/60 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowAdvancedConfig(!showAdvancedConfig)}
                className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold text-[#121111] dark:text-slate-300 hover:bg-neutral-100/70 dark:hover:bg-slate-900/60 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <KeyRound className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Opciones avanzadas (Cookies de YouTube o Servidor Cobalt)</span>
                  {(customCookies.trim() || customCobaltUrl.trim()) && (
                    <span className="rounded bg-emerald-600/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                      Configurado
                    </span>
                  )}
                </span>
                {showAdvancedConfig ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>

              {showAdvancedConfig && (
                <div className="p-4 pt-2 border-t border-neutral-200/80 dark:border-slate-800 space-y-3">
                  <p className="text-[11px] text-[#5B5B66] dark:text-slate-400 leading-relaxed">
                    Alternativa manual: pega tus cookies de sesión de YouTube (formato <code className="font-mono">cookies.txt</code> o cabecera <code className="font-mono">Cookie</code>) o la URL de una instancia propia de Cobalt para descargar con FFmpeg directamente.
                  </p>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-[#121111] dark:text-slate-300">
                      Cookies de YouTube (opcional)
                    </label>
                    <textarea
                      rows={3}
                      value={customCookies}
                      onChange={(e) => setCustomCookies(e.target.value)}
                      placeholder="# Netscape HTTP Cookie File... o VISITOR_INFO1_LIVE=...; SID=...;"
                      className="w-full rounded-lg border border-neutral-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 text-[11px] font-mono text-[#121111] dark:text-slate-200 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-[#121111] dark:text-slate-300">
                      URL de servidor Cobalt (opcional)
                    </label>
                    <input
                      type="text"
                      value={customCobaltUrl}
                      onChange={(e) => setCustomCobaltUrl(e.target.value)}
                      placeholder="https://tu-instancia-cobalt.ejemplo"
                      className="w-full rounded-lg border border-neutral-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-[11px] font-mono text-[#121111] dark:text-slate-200 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setCustomCookies('');
                        setCustomCobaltUrl('');
                      }}
                      className="text-[11px] text-[#5B5B66] hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 cursor-pointer"
                    >
                      Limpiar campos
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadAudio}
                      disabled={isProcessing}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3.5 py-1.5 text-xs font-bold text-white transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isProcessing ? 'animate-spin' : ''}`} />
                      <span>Reintentar descarga ahora</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Ficha explicativa de compatibilidad */}
        <div className="rounded-2xl border border-neutral-200/80 bg-[#FAFAFA] dark:border-slate-800/80 dark:bg-slate-900/30 p-4 text-xs text-[#5B5B66] dark:text-slate-400 space-y-1.5">
          <span className="font-semibold text-[#121111] dark:text-slate-300 flex items-center gap-1.5">
            <FileAudio className="h-3.5 w-3.5 text-emerald-600" />
            Compatibilidad y conversión real con FFmpeg
          </span>
          <p className="text-[11px] leading-relaxed">
            Los archivos MP3 (320/256/128 kbps), M4A (AAC) y WAV (PCM 16-bit 44.1 kHz) son generados en el servidor mediante FFmpeg con etiquetas ID3 incluidas, listos para reproducir en iPhone, Android, Windows, Mac o editar en Premiere, DaVinci Resolve y Audacity.
          </p>
        </div>
      </div>
    </div>
  );
}
