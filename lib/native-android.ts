import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface NativeAudioTrackOption {
  trackId: string;
  languageCode: string;
  label: string;
  isOriginal: boolean;
  isSpanish: boolean;
}

export interface NativePlaybackSyncPayload {
  hasActiveVideo: boolean;
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  audioStreamUrl: string;
  audioTrackId?: string;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  skinId: string;
  hasNext: boolean;
  hasPrev: boolean;
  floatingOverlayEnabled?: boolean;
  backgroundAudioEnabled?: boolean;
  isMobileViewport?: boolean;
  audioOnlyMode?: boolean;
}

export interface NativePermissionStatus {
  overlayGranted: boolean;
  notificationsGranted: boolean;
  batteryUnrestricted?: boolean;
  androidSdk: number;
}

export interface NativePlaybackPosition {
  active: boolean;
  videoId: string;
  currentTime: number;
  duration?: number;
  isPlaying: boolean;
  mode: 'none' | 'overlay' | 'audio';
  audioOnly?: boolean;
  audioReady?: boolean;
  audioFallback?: boolean;
}

export interface NativeSeekSyncEvent {
  videoId: string;
  currentTime: number;
  isPlaying: boolean;
}

export interface NativeAudioFallbackEvent {
  videoId: string;
  currentTime: number;
  isPlaying: boolean;
}

export interface NativeAudioReadyEvent {
  videoId: string;
  currentTime: number;
  isPlaying: boolean;
}

export interface NativeTransportActionEvent {
  action: 'play' | 'pause' | 'next' | 'prev' | 'close' | 'maximize';
  videoId?: string;
  currentTime?: number;
}

export interface YTNativePlayerPluginInterface {
  syncPlayerState(payload: NativePlaybackSyncPayload): Promise<void>;
  clearPlayerState(): Promise<void>;
  resolveAudioTracks(payload: { videoId: string }): Promise<{ tracks: NativeAudioTrackOption[] }>;
  startDubAudio(payload: {
    videoId: string;
    trackId: string;
    currentTime: number;
    playbackRate: number;
    isPlaying: boolean;
  }): Promise<{ started: boolean }>;
  syncDubAudio(payload: {
    currentTime?: number;
    isPlaying?: boolean;
    playbackRate?: number;
    forceSeek?: boolean;
  }): Promise<void>;
  stopDubAudio(): Promise<void>;
  setAudioOnlyMode(payload: {
    enabled: boolean;
    videoId?: string;
    title?: string;
    channelTitle?: string;
    thumbnailUrl?: string;
    audioStreamUrl?: string;
    audioTrackId?: string;
    currentTime?: number;
    duration?: number;
    isPlaying?: boolean;
    hasNext?: boolean;
    hasPrev?: boolean;
  }): Promise<{
    active: boolean;
    audioReady?: boolean;
    fallback?: boolean;
    mode?: string;
    currentTime?: number;
    isPlaying?: boolean;
    videoId?: string;
  }>;
  controlNativeAudio(payload: {
    action: 'play' | 'pause' | 'seek';
    currentTime?: number;
  }): Promise<{
    currentTime: number;
    isPlaying: boolean;
    active?: boolean;
    audioReady?: boolean;
    fallback?: boolean;
    mode?: string;
  }>;
  getPermissionStatus(): Promise<NativePermissionStatus>;
  requestOverlayPermission(): Promise<void>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  requestIgnoreBatteryOptimizations(): Promise<void>;
  openBatteryOptimizationSettings(): Promise<void>;
  openFloatingWindowNow(): Promise<{ started: boolean; reason?: string }>;
  closeFloatingWindow(): Promise<void>;
  getNativePlaybackPosition(): Promise<NativePlaybackPosition>;
  setSystemBarsTheme(payload: { isDark: boolean }): Promise<void>;
  setNativeFullscreen(payload: { fullscreen: boolean }): Promise<void>;
  addListener(
    eventName: 'nativeSeekSync',
    listenerFunc: (event: NativeSeekSyncEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'nativeTransportAction',
    listenerFunc: (event: NativeTransportActionEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'nativeAudioFallback',
    listenerFunc: (event: NativeAudioFallbackEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'nativeAudioReady',
    listenerFunc: (event: NativeAudioReadyEvent) => void
  ): Promise<PluginListenerHandle>;
}

const YTNativePlayer = registerPlugin<YTNativePlayerPluginInterface>('YTNativePlayer');

export function isCapacitorAndroid(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function buildAudioStreamUrl(videoId: string, audioTrackId?: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://yt-toolkit-gamma.vercel.app';
  const params = new URLSearchParams({ videoId });
  if (audioTrackId && audioTrackId !== 'original') {
    params.set('trackId', audioTrackId);
  }
  return `${origin}/api/youtube/audio-stream?${params.toString()}`;
}

export async function syncNativePlayerState(
  payload: NativePlaybackSyncPayload
): Promise<void> {
  if (!isCapacitorAndroid()) return;
  try {
    await YTNativePlayer.syncPlayerState(payload);
  } catch {
    // Silencioso en entornos sin el plugin nativo compilado
  }
}

export async function clearNativePlayerState(): Promise<void> {
  if (!isCapacitorAndroid()) return;
  try {
    await YTNativePlayer.clearPlayerState();
  } catch {
    // ignore
  }
}

export async function resolveNativeAudioTracks(
  videoId: string
): Promise<NativeAudioTrackOption[]> {
  if (!isCapacitorAndroid() || !videoId) return [];
  try {
    const res = await YTNativePlayer.resolveAudioTracks({ videoId });
    return Array.isArray(res?.tracks) ? res.tracks : [];
  } catch {
    return [];
  }
}

export async function startNativeDubAudio(payload: {
  videoId: string;
  trackId: string;
  currentTime: number;
  playbackRate: number;
  isPlaying: boolean;
}): Promise<boolean> {
  if (!isCapacitorAndroid()) return false;
  try {
    const res = await YTNativePlayer.startDubAudio(payload);
    return Boolean(res?.started);
  } catch {
    return false;
  }
}

export async function syncNativeDubAudio(payload: {
  currentTime?: number;
  isPlaying?: boolean;
  playbackRate?: number;
  forceSeek?: boolean;
}): Promise<void> {
  if (!isCapacitorAndroid()) return;
  try {
    await YTNativePlayer.syncDubAudio(payload);
  } catch {
    // ignore
  }
}

export async function stopNativeDubAudio(): Promise<void> {
  if (!isCapacitorAndroid()) return;
  try {
    await YTNativePlayer.stopDubAudio();
  } catch {
    // ignore
  }
}

export async function getNativePermissionStatus(): Promise<NativePermissionStatus> {
  if (!isCapacitorAndroid()) {
    return {
      overlayGranted: false,
      notificationsGranted: false,
      batteryUnrestricted: false,
      androidSdk: 0,
    };
  }
  try {
    return await YTNativePlayer.getPermissionStatus();
  } catch {
    return {
      overlayGranted: false,
      notificationsGranted: false,
      batteryUnrestricted: false,
      androidSdk: 0,
    };
  }
}

export async function requestNativeOverlayPermission(): Promise<void> {
  if (!isCapacitorAndroid()) return;
  try {
    await YTNativePlayer.requestOverlayPermission();
  } catch {
    // ignore
  }
}

export async function requestNativeNotificationPermission(): Promise<boolean> {
  if (!isCapacitorAndroid()) return false;
  try {
    const res = await YTNativePlayer.requestNotificationPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function requestNativeBatteryUnrestricted(): Promise<void> {
  if (!isCapacitorAndroid()) return;
  try {
    await YTNativePlayer.requestIgnoreBatteryOptimizations();
  } catch {
    await openNativeBatterySettings();
  }
}

export async function openNativeBatterySettings(): Promise<void> {
  if (!isCapacitorAndroid()) return;
  try {
    await YTNativePlayer.openBatteryOptimizationSettings();
  } catch {
    // ignore
  }
}

export async function openNativeFloatingWindow(): Promise<{
  started: boolean;
  reason?: string;
}> {
  if (!isCapacitorAndroid()) {
    return { started: false, reason: 'not_android_apk' };
  }
  try {
    return await YTNativePlayer.openFloatingWindowNow();
  } catch {
    return { started: false, reason: 'plugin_unavailable' };
  }
}

export async function closeNativeFloatingWindow(): Promise<void> {
  if (!isCapacitorAndroid()) return;
  try {
    await YTNativePlayer.closeFloatingWindow();
  } catch {
    // ignore
  }
}

export async function getNativePlaybackPosition(): Promise<NativePlaybackPosition | null> {
  if (!isCapacitorAndroid()) return null;
  try {
    return await YTNativePlayer.getNativePlaybackPosition();
  } catch {
    return null;
  }
}

export async function setNativeSystemBarsTheme(isDark: boolean): Promise<void> {
  if (!isCapacitorAndroid()) return;
  try {
    await YTNativePlayer.setSystemBarsTheme({ isDark });
  } catch {
    // ignore
  }
}

export async function setNativeAndroidFullscreen(fullscreen: boolean): Promise<void> {
  if (!isCapacitorAndroid()) return;
  try {
    await YTNativePlayer.setNativeFullscreen({ fullscreen });
  } catch {
    // ignore
  }
}

export async function setNativeAudioOnlyMode(payload: {
  enabled: boolean;
  videoId?: string;
  title?: string;
  channelTitle?: string;
  thumbnailUrl?: string;
  audioStreamUrl?: string;
  audioTrackId?: string;
  currentTime?: number;
  duration?: number;
  isPlaying?: boolean;
  hasNext?: boolean;
  hasPrev?: boolean;
}): Promise<{
  active: boolean;
  audioReady?: boolean;
  fallback?: boolean;
  mode?: string;
  currentTime?: number;
  isPlaying?: boolean;
  videoId?: string;
} | null> {
  if (!isCapacitorAndroid()) return null;
  try {
    return await YTNativePlayer.setAudioOnlyMode(payload);
  } catch {
    return null;
  }
}

export async function controlNativeAudio(payload: {
  action: 'play' | 'pause' | 'seek';
  currentTime?: number;
}): Promise<{
  currentTime: number;
  isPlaying: boolean;
  active?: boolean;
  audioReady?: boolean;
  fallback?: boolean;
  mode?: string;
} | null> {
  if (!isCapacitorAndroid()) return null;
  try {
    return await YTNativePlayer.controlNativeAudio(payload);
  } catch {
    return null;
  }
}

export async function subscribeNativeSeekSync(
  handler: (ev: NativeSeekSyncEvent) => void
): Promise<() => void> {
  if (!isCapacitorAndroid()) return () => {};
  try {
    const handle = await YTNativePlayer.addListener('nativeSeekSync', handler);
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

export async function subscribeNativeTransportAction(
  handler: (ev: NativeTransportActionEvent) => void
): Promise<() => void> {
  if (!isCapacitorAndroid()) return () => {};
  try {
    const handle = await YTNativePlayer.addListener('nativeTransportAction', handler);
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

export async function subscribeNativeAudioFallback(
  handler: (ev: NativeAudioFallbackEvent) => void
): Promise<() => void> {
  if (!isCapacitorAndroid()) return () => {};
  try {
    const handle = await YTNativePlayer.addListener('nativeAudioFallback', handler);
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

export async function subscribeNativeAudioReady(
  handler: (ev: NativeAudioReadyEvent) => void
): Promise<() => void> {
  if (!isCapacitorAndroid()) return () => {};
  try {
    const handle = await YTNativePlayer.addListener('nativeAudioReady', handler);
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}
