import { getSupabaseClient } from './supabase';
import { formatDuration, parseDurationTextToSeconds } from './youtube';
import {
  IContentRepository,
  YouTubeVideoMetadata,
  VideoTranscript,
  GeneratedContentItem,
  OperationLog,
  StorageEstimateInfo,
  VideoCommentsData,
  UserPlaylist,
  PlaylistItem,
  YouTubeSearchResultItem,
  PromptExecutionRecord,
  ScriptStructureRecord,
  ScriptWorkspaceDoc,
  StoredPromptRecord,
  AppErrorLogRecord,
  PauVideoStateRecord,
  PauCommentsLimit,
  PauAnalysisResult,
  MobilePlayerSkinRecord,
  HomeTopicFreshness,
  HomeTopicMenu,
  HomeTopicMenuItem,
} from './types';
import {
  DEFAULT_HOME_TOPIC_MENUS,
  emitHomeTopicMenusChanged,
} from './home-topic-menus';

function isValidDurationLabel(val?: string | null): val is string {
  if (!val || typeof val !== 'string') return false;
  const trimmed = val.trim();
  return Boolean(
    trimmed &&
      trimmed !== '0:00' &&
      trimmed !== '00:00' &&
      !/^n\/a$/i.test(trimmed)
  );
}

function normalizePlaylistColor(color?: string | null): string {
  const cleaned = typeof color === 'string' ? color.trim() : '';
  if (!cleaned || cleaned.toUpperCase() === '#2848F0') {
    return '#0F0F0F';
  }
  return cleaned;
}

function toIso(ts?: number | string | null): string {
  if (typeof ts === 'string' && ts.trim()) {
    const parsed = Date.parse(ts);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  const num = typeof ts === 'number' && Number.isFinite(ts) && ts > 0 ? ts : Date.now();
  return new Date(num).toISOString();
}

function toMs(iso?: string | number | null): number {
  if (typeof iso === 'number' && Number.isFinite(iso)) return iso;
  if (typeof iso === 'string' && iso.trim()) {
    const parsed = Date.parse(iso);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return Date.now();
}

export function formatBytes(bytes: number, decimals = 2): string {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

function parseCommentsLimit(raw: unknown): PauCommentsLimit {
  if (raw === 'all') return 'all';
  const num = Number(raw);
  if (num === 200 || num === 500 || num === 1000 || num === 3000 || num === 5000) {
    return num;
  }
  return 200;
}

// =====================================================================
// Mappers DB (snake_case) <-> App (camelCase)
// =====================================================================

function mapVideoFromRow(row: Record<string, any>): YouTubeVideoMetadata {
  return {
    videoId: row.video_id ?? row.videoId,
    url: row.url ?? `https://www.youtube.com/watch?v=${row.video_id ?? row.videoId}`,
    title: row.title ?? '',
    description: row.description ?? '',
    channelTitle: row.channel_title ?? row.channelTitle ?? '',
    channelId: row.channel_id ?? row.channelId ?? undefined,
    channelUrl: row.channel_url ?? row.channelUrl ?? undefined,
    publishedAt: row.published_at ?? row.publishedAt ?? undefined,
    duration: row.duration ?? undefined,
    durationSeconds: row.duration_seconds ?? row.durationSeconds ?? undefined,
    viewCount: row.view_count ?? row.viewCount ?? undefined,
    likeCount: row.like_count ?? row.likeCount ?? undefined,
    commentCount: row.comment_count ?? row.commentCount ?? undefined,
    tags: Array.isArray(row.tags) ? row.tags : [],
    thumbnails: row.thumbnails ?? {
      hq: { quality: 'hq', label: 'Alta calidad', url: '', width: 480, height: 360 },
      mq: { quality: 'mq', label: 'Media', url: '', width: 320, height: 180 },
      default: { quality: 'default', label: 'Estándar', url: '', width: 120, height: 90 },
    },
    isLive: Boolean(row.is_live ?? row.isLive),
    isShort: Boolean(row.is_short ?? row.isShort),
    isFavorite: Boolean(row.is_favorite ?? row.isFavorite),
    createdAt: toMs(row.created_at ?? row.createdAt),
  };
}

function mapVideoToRow(video: YouTubeVideoMetadata): Record<string, any> {
  return {
    video_id: video.videoId,
    url: video.url,
    title: video.title,
    description: video.description || '',
    channel_title: video.channelTitle || '',
    channel_id: video.channelId || null,
    channel_url: video.channelUrl || null,
    published_at: video.publishedAt || null,
    duration: video.duration || null,
    duration_seconds: video.durationSeconds ?? 0,
    view_count: video.viewCount || null,
    like_count: video.likeCount || null,
    comment_count: video.commentCount || null,
    tags: Array.isArray(video.tags) ? video.tags : [],
    thumbnails: video.thumbnails || {},
    is_live: Boolean(video.isLive),
    is_short: Boolean(video.isShort),
    is_favorite: Boolean(video.isFavorite),
    created_at: toIso(video.createdAt),
  };
}

function mapTranscriptFromRow(row: Record<string, any>): VideoTranscript {
  return {
    id: row.id !== undefined ? Number(row.id) : undefined,
    videoId: row.video_id ?? row.videoId,
    language: row.language ?? 'es',
    languageName: row.language_name ?? row.languageName ?? undefined,
    isAutoGenerated: Boolean(row.is_auto_generated ?? row.isAutoGenerated),
    segments: Array.isArray(row.segments) ? row.segments : [],
    fullText: row.full_text ?? row.fullText ?? '',
    createdAt: toMs(row.created_at ?? row.createdAt),
  };
}

function mapCommentsFromRow(row: Record<string, any>): VideoCommentsData {
  return {
    videoId: row.video_id ?? row.videoId,
    totalResults: Number(row.total_results ?? row.totalResults ?? 0),
    comments: Array.isArray(row.comments) ? row.comments : [],
    commentsDisabled: Boolean(row.comments_disabled ?? row.commentsDisabled),
    fetchedAt: toMs(row.fetched_at ?? row.fetchedAt),
  };
}

function mapGeneratedContentFromRow(row: Record<string, any>): GeneratedContentItem {
  return {
    id: row.id !== undefined ? Number(row.id) : undefined,
    videoId: row.video_id ?? row.videoId,
    videoTitle: row.video_title ?? row.videoTitle ?? '',
    type: row.type,
    title: row.title ?? '',
    content: row.content ?? '',
    modelUsed: row.model_used ?? row.modelUsed ?? 'gemini-4-hydrogen',
    isSaved: row.is_saved ?? row.isSaved ?? true,
    createdAt: toMs(row.created_at ?? row.createdAt),
  };
}

function mapOperationFromRow(row: Record<string, any>): OperationLog {
  return {
    id: row.id !== undefined ? Number(row.id) : undefined,
    videoId: row.video_id ?? row.videoId ?? undefined,
    operationType: row.operation_type ?? row.operationType,
    status: row.status,
    message: row.message ?? '',
    details: row.details ?? undefined,
    timestamp: toMs(row.timestamp),
  };
}

function mapFavoriteChannelFromRow(row: Record<string, any>): import('./types').FavoriteChannel {
  return {
    channelId: row.channel_id ?? row.channelId,
    title: row.title ?? '',
    handle: row.handle ?? undefined,
    customUrl: row.custom_url ?? row.customUrl ?? undefined,
    avatarUrl: row.avatar_url ?? row.avatarUrl ?? '',
    bannerUrl: row.banner_url ?? row.bannerUrl ?? undefined,
    subscriberCount: row.subscriber_count ?? row.subscriberCount ?? undefined,
    videoCount: row.video_count ?? row.videoCount ?? undefined,
    description: row.description ?? undefined,
    addedAt: toMs(row.added_at ?? row.addedAt),
  };
}

function mapPlaylistFromRow(row: Record<string, any>): UserPlaylist {
  return {
    id: row.id,
    name: row.name ?? 'Lista',
    description: row.description ?? '',
    color: normalizePlaylistColor(row.color),
    items: Array.isArray(row.items) ? row.items : [],
    createdAt: toMs(row.created_at ?? row.createdAt),
    updatedAt: toMs(row.updated_at ?? row.updatedAt),
  };
}

function mapPromptFromRow(row: Record<string, any>): StoredPromptRecord {
  return {
    id: row.id,
    title: row.title ?? '',
    group: row.prompt_group ?? row.group ?? 'Guiones de YouTube',
    description: row.description ?? '',
    promptText: row.prompt_text ?? row.promptText ?? '',
    version: row.version ?? undefined,
    isDefaultExecution: Boolean(row.is_default_execution ?? row.isDefaultExecution),
    isBuiltIn: Boolean(row.is_built_in ?? row.isBuiltIn),
    scriptPromptId: row.script_prompt_id ?? row.scriptPromptId ?? undefined,
    scriptCode: row.script_code ?? row.scriptCode ?? undefined,
    scriptFileName: row.script_file_name ?? row.scriptFileName ?? undefined,
    defaultText: row.default_text ?? row.defaultText ?? undefined,
    isCustomized: Boolean(row.is_customized ?? row.isCustomized),
    supportedVariables: Array.isArray(row.supported_variables ?? row.supportedVariables)
      ? (row.supported_variables ?? row.supportedVariables)
      : [],
    createdAt: toMs(row.created_at ?? row.createdAt),
    updatedAt: toMs(row.updated_at ?? row.updatedAt),
  };
}

function mapPromptToRow(prompt: StoredPromptRecord): Record<string, any> {
  return {
    id: prompt.id,
    title: prompt.title,
    prompt_group: prompt.group,
    description: prompt.description || '',
    prompt_text: prompt.promptText || '',
    version: prompt.version || null,
    is_default_execution: Boolean(prompt.isDefaultExecution),
    is_built_in: Boolean(prompt.isBuiltIn),
    script_prompt_id: prompt.scriptPromptId || null,
    script_code: prompt.scriptCode || null,
    script_file_name: prompt.scriptFileName || null,
    default_text: prompt.defaultText || null,
    is_customized: Boolean(prompt.isCustomized),
    supported_variables: Array.isArray(prompt.supportedVariables) ? prompt.supportedVariables : [],
    created_at: toIso(prompt.createdAt),
    updated_at: toIso(prompt.updatedAt),
  };
}

function mapPromptOutputFromRow(row: Record<string, any>): PromptExecutionRecord {
  return {
    id: row.id,
    promptId: row.prompt_id ?? row.promptId ?? 'prompt-pau-v2',
    promptName: row.prompt_name ?? row.promptName ?? '',
    promptVersion: row.prompt_version ?? row.promptVersion ?? undefined,
    videoId: row.video_id ?? row.videoId ?? '',
    videoTitle: row.video_title ?? row.videoTitle ?? '',
    channelTitle: row.channel_title ?? row.channelTitle ?? undefined,
    thumbnailUrl: row.thumbnail_url ?? row.thumbnailUrl ?? undefined,
    modelUsed: row.model_used ?? row.modelUsed ?? '',
    commentsCount: Number(row.comments_count ?? row.commentsCount ?? 0),
    commentsSelectedQty: parseCommentsLimit(row.comments_selected_qty ?? row.commentsSelectedQty),
    result: row.result as PauAnalysisResult,
    createdAt: toMs(row.created_at ?? row.createdAt),
  };
}

function mapScriptStructureFromRow(row: Record<string, any>): ScriptStructureRecord {
  return {
    id: row.id,
    name: row.name ?? '',
    sourceTitleOrUrl: row.source_title_or_url ?? row.sourceTitleOrUrl ?? '',
    status: row.status ?? 'draft',
    versionNumber: Number(row.version_number ?? row.versionNumber ?? 1),
    versionLabel: row.version_label ?? row.versionLabel ?? 'v1.0',
    tags: Array.isArray(row.tags) ? row.tags : [],
    structureSheetMarkdown: row.structure_sheet_markdown ?? row.structureSheetMarkdown ?? '',
    analysisTabs: row.analysis_tabs ?? row.analysisTabs ?? {
      summaryLine: '',
      scriptCard: '',
      blockMap: '',
      hooksLoops: '',
      techniques: '',
      offerCtaClosing: '',
      limitations: '',
      userDecision: '',
    },
    rawMarkdownResponse: row.raw_markdown_response ?? row.rawMarkdownResponse ?? '',
    optionalContext: row.optional_context ?? row.optionalContext ?? undefined,
    providerUsed: row.provider_used ?? row.providerUsed ?? 'gemini',
    modelUsed: row.model_used ?? row.modelUsed ?? '',
    revisionHistory: Array.isArray(row.revision_history ?? row.revisionHistory)
      ? (row.revision_history ?? row.revisionHistory)
      : [],
    createdAt: toMs(row.created_at ?? row.createdAt),
    updatedAt: toMs(row.updated_at ?? row.updatedAt),
  };
}

function mapWorkspaceDocFromRow(row: Record<string, any>): ScriptWorkspaceDoc {
  return {
    id: row.id,
    phase: row.phase,
    title: row.title ?? '',
    sourceText: row.source_text ?? row.sourceText ?? '',
    primaryOutput: row.primary_output ?? row.primaryOutput ?? '',
    secondaryOutput: row.secondary_output ?? row.secondaryOutput ?? undefined,
    controlNotes: row.control_notes ?? row.controlNotes ?? undefined,
    structureId: row.structure_id ?? row.structureId ?? undefined,
    metadata: row.metadata ?? undefined,
    createdAt: toMs(row.created_at ?? row.createdAt),
    updatedAt: toMs(row.updated_at ?? row.updatedAt),
  };
}

function mapErrorLogFromRow(row: Record<string, any>): AppErrorLogRecord {
  return {
    id: row.id !== undefined ? Number(row.id) : undefined,
    errorNumber: Number(row.error_number ?? row.errorNumber ?? 0),
    errorCode: row.error_code ?? row.errorCode ?? 'ERR-APP',
    source: row.source ?? 'Aplicación',
    message: row.message ?? '',
    details: row.details ?? undefined,
    timestamp: toMs(row.timestamp),
  };
}

function mapPauStateFromRow(row: Record<string, any>): PauVideoStateRecord {
  return {
    videoId: row.video_id ?? row.videoId,
    latestAnalysis: row.latest_analysis ?? row.latestAnalysis ?? null,
    selectedIdeas: Array.isArray(row.selected_ideas ?? row.selectedIdeas)
      ? (row.selected_ideas ?? row.selectedIdeas)
      : [],
    developedIdea: row.developed_idea ?? row.developedIdea ?? null,
    updatedAt: toMs(row.updated_at ?? row.updatedAt),
  };
}

function mapMobileSkinFromRow(row: Record<string, any>): MobilePlayerSkinRecord {
  return {
    id: String(row.id ?? 'default'),
    name: String(row.name ?? 'Vista Original del Software'),
    description: String(row.description ?? ''),
    badgeLabel: String(row.badge_label ?? row.badgeLabel ?? 'Skin'),
    isActive: Boolean(row.is_active ?? row.isActive),
    isEnabled: row.is_enabled === undefined && row.isEnabled === undefined ? true : Boolean(row.is_enabled ?? row.isEnabled),
    sortOrder: Number(row.sort_order ?? row.sortOrder ?? 1),
    config:
      row.config && typeof row.config === 'object'
        ? row.config
        : {},
    createdAt: toMs(row.created_at ?? row.createdAt),
    updatedAt: toMs(row.updated_at ?? row.updatedAt),
  };
}

function normalizeFreshnessValue(raw: unknown): HomeTopicFreshness {
  if (
    raw === 'recent_relevant' ||
    raw === 'week_popular' ||
    raw === 'month_views' ||
    raw === 'newest' ||
    raw === 'relevance'
  ) {
    return raw;
  }
  return 'recent_relevant';
}

function mapHomeTopicMenuItem(raw: any, index: number): HomeTopicMenuItem {
  const label = String(raw?.label ?? '').trim();
  const query = String(raw?.query ?? label).trim() || label;
  return {
    id: String(raw?.id || `topic-${index}-${Date.now()}`),
    label,
    query,
    freshness: raw?.freshness ? normalizeFreshnessValue(raw.freshness) : undefined,
  };
}

function mapHomeTopicMenuFromRow(row: Record<string, any>): HomeTopicMenu {
  const rawItems = Array.isArray(row.items) ? row.items : [];
  return {
    id: String(row.id ?? `menu-${Date.now()}`),
    name: String(row.name ?? 'Menú de Temas'),
    isActive: Boolean(row.is_active ?? row.isActive),
    autoFillToMin:
      row.auto_fill_to_min === undefined && row.autoFillToMin === undefined
        ? true
        : Boolean(row.auto_fill_to_min ?? row.autoFillToMin),
    minItems: Math.max(1, Number(row.min_items ?? row.minItems ?? 8) || 8),
    defaultFreshness: normalizeFreshnessValue(row.default_freshness ?? row.defaultFreshness),
    items: rawItems
      .map((it: any, idx: number) => mapHomeTopicMenuItem(it, idx))
      .filter((it) => Boolean(it.label)),
    createdAt: toMs(row.created_at ?? row.createdAt),
    updatedAt: toMs(row.updated_at ?? row.updatedAt),
  };
}

function mapHomeTopicMenuToRow(menu: HomeTopicMenu): Record<string, any> {
  return {
    id: menu.id,
    name: menu.name,
    is_active: Boolean(menu.isActive),
    auto_fill_to_min: Boolean(menu.autoFillToMin),
    min_items: Math.max(1, Number(menu.minItems) || 8),
    default_freshness: normalizeFreshnessValue(menu.defaultFreshness),
    items: (menu.items || []).map((it, idx) => ({
      id: it.id || `topic-${idx}`,
      label: it.label.trim(),
      query: (it.query || it.label).trim(),
      ...(it.freshness ? { freshness: it.freshness } : {}),
    })),
    created_at: toIso(menu.createdAt),
    updated_at: toIso(menu.updatedAt),
  };
}

function isMissingRelationError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('relation')
  );
}

const DEFAULT_FALLBACK_MOBILE_SKINS: MobilePlayerSkinRecord[] = [
  {
    id: 'default',
    name: 'Vista Original del Software',
    description: 'Mantiene la ficha estándar actual del reproductor también en teléfonos móviles.',
    badgeLabel: 'Clásica',
    isActive: true,
    isEnabled: true,
    sortOrder: 1,
    config: {
      edgeToEdge: false,
      hideMobileNavbar: false,
      showAiTools: true,
      collapsedComments: false,
      showRelatedVideos: false,
      autoplayDefault: false,
      landscapeFullscreen: false,
    },
    createdAt: 0,
    updatedAt: 0,
  },
  {
    id: 'youtube_mobile',
    name: 'Vista YouTube Móvil',
    description:
      'Skin #1: reproductor 16:9 a pantalla completa sin márgenes, comentarios minimizados desplegables, relacionados compactos con autoplay, menú flotante y fullscreen horizontal.',
    badgeLabel: 'Skin #1',
    isActive: false,
    isEnabled: true,
    sortOrder: 2,
    config: {
      edgeToEdge: true,
      hideMobileNavbar: true,
      showAiTools: false,
      collapsedComments: true,
      showRelatedVideos: true,
      autoplayDefault: false,
      landscapeFullscreen: true,
    },
    createdAt: 0,
    updatedAt: 0,
  },
  {
    id: 'skin_reproductor',
    name: 'Skin Reproductor',
    description:
      'Skin #2: barra superior completa con reproductor estático arriba, saltos acumulables de ±5s, cola de 25 videos relacionados con modo Al azar, mini reproductor continuo en toda la app y fullscreen horizontal.',
    badgeLabel: 'Skin #2',
    isActive: false,
    isEnabled: true,
    sortOrder: 3,
    config: {
      edgeToEdge: true,
      hideMobileNavbar: false,
      showAiTools: false,
      collapsedComments: false,
      showRelatedVideos: true,
      autoplayDefault: true,
      landscapeFullscreen: true,
    },
    createdAt: 0,
    updatedAt: 0,
  },
  {
    id: 'skin_spotify',
    name: 'Skin Spotify',
    description:
      'Skin #3: reproductor tipo Spotify debajo de la barra superior con video en vivo en cuadro central, letra sincronizada interactiva, 6 paletas de colores, mini barra continua y ventana flotante al salir.',
    badgeLabel: 'Skin #3',
    isActive: false,
    isEnabled: true,
    sortOrder: 4,
    config: {
      edgeToEdge: true,
      hideMobileNavbar: false,
      showAiTools: false,
      collapsedComments: false,
      showRelatedVideos: true,
      autoplayDefault: true,
      landscapeFullscreen: true,
    },
    createdAt: 0,
    updatedAt: 0,
  },
];

// =====================================================================
// Implementación SupabaseContentRepository
// =====================================================================

export class SupabaseContentRepository implements IContentRepository {
  private playlistInitPromise: Promise<UserPlaylist[]> | null = null;

  private get supabase() {
    return getSupabaseClient();
  }

  private async ensureVideoExists(videoId: string, fallbackTitle?: string): Promise<void> {
    if (!videoId) return;
    const { data } = await this.supabase
      .from('videos')
      .select('video_id')
      .eq('video_id', videoId)
      .maybeSingle();

    if (!data) {
      await this.supabase.from('videos').upsert(
        {
          video_id: videoId,
          url: `https://www.youtube.com/watch?v=${videoId}`,
          title: fallbackTitle || `Video (${videoId})`,
          description: '',
          channel_title: 'Canal',
          thumbnails: {
            hq: {
              quality: 'hq',
              label: 'Alta calidad',
              url: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
              width: 480,
              height: 360,
            },
            mq: {
              quality: 'mq',
              label: 'Media',
              url: `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
              width: 320,
              height: 180,
            },
            default: {
              quality: 'default',
              label: 'Estándar',
              url: `https://img.youtube.com/vi/${videoId}/default.jpg`,
              width: 120,
              height: 90,
            },
          },
          is_favorite: false,
          created_at: new Date().toISOString(),
        },
        { onConflict: 'video_id' }
      );
    }
  }

  // ------------------------- Videos -------------------------
  async saveVideo(video: YouTubeVideoMetadata): Promise<string> {
    const existing = await this.getVideo(video.videoId);
    const resolvedDurationSeconds =
      (video.durationSeconds && video.durationSeconds > 0 ? video.durationSeconds : 0) ||
      parseDurationTextToSeconds(video.duration) ||
      (existing?.durationSeconds && existing.durationSeconds > 0 ? existing.durationSeconds : 0) ||
      parseDurationTextToSeconds(existing?.duration);

    const resolvedDuration =
      (isValidDurationLabel(video.duration) ? video.duration : undefined) ||
      (isValidDurationLabel(existing?.duration) ? existing?.duration : undefined) ||
      (resolvedDurationSeconds > 0 ? formatDuration(resolvedDurationSeconds) : undefined);

    const toSave: YouTubeVideoMetadata = {
      ...video,
      duration: resolvedDuration,
      durationSeconds: resolvedDurationSeconds,
      isFavorite:
        video.isFavorite !== undefined ? video.isFavorite : Boolean(existing?.isFavorite),
      createdAt: video.createdAt || existing?.createdAt || Date.now(),
    };

    const { error } = await this.supabase
      .from('videos')
      .upsert(mapVideoToRow(toSave), { onConflict: 'video_id' });

    if (error) {
      throw new Error(`Error al guardar video en Supabase: ${error.message}`);
    }

    await this.logOperation({
      videoId: video.videoId,
      operationType: 'metadata_fetch',
      status: 'success',
      message: `Video guardado en Supabase: ${video.title}`,
      timestamp: Date.now(),
    });

    return video.videoId;
  }

  async recordWatchHistory(video: YouTubeVideoMetadata): Promise<void> {
    // 1. Asegurar metadatos deduplicados en public.videos (preservando isFavorite)
    await this.saveVideo(video);

    const nowIso = new Date().toISOString();

    // 2. Consultar el último registro del historial para evitar duplicados consecutivos (A -> A)
    const { data: latest, error: latestError } = await this.supabase
      .from('watch_history')
      .select('id, video_id')
      .order('watched_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestError) {
      throw new Error(`Error al consultar historial de reproducción: ${latestError.message}`);
    }

    if (latest && latest.video_id === video.videoId) {
      // Mismo video visto de forma consecutiva: solo actualizar la hora de reproducción
      const { error: updateError } = await this.supabase
        .from('watch_history')
        .update({ watched_at: nowIso })
        .eq('id', latest.id);

      if (updateError) {
        throw new Error(`Error al actualizar historial de reproducción: ${updateError.message}`);
      }
      return;
    }

    // Video distinto al último visto (ej. A -> B -> C -> A): insertar nuevo registro cronológico
    const { error: insertError } = await this.supabase
      .from('watch_history')
      .insert({
        video_id: video.videoId,
        watched_at: nowIso,
      });

    if (insertError) {
      throw new Error(`Error al registrar video en watch_history: ${insertError.message}`);
    }
  }

  async getVideo(videoId: string): Promise<YouTubeVideoMetadata | undefined> {
    const { data, error } = await this.supabase
      .from('videos')
      .select('*')
      .eq('video_id', videoId)
      .maybeSingle();

    if (error || !data) return undefined;
    return mapVideoFromRow(data);
  }

  async getAllVideos(): Promise<YouTubeVideoMetadata[]> {
    const { data, error } = await this.supabase
      .from('videos')
      .select('*')
      .order('created_at', { ascending: false });

    if (error || !data) return [];
    return data.map(mapVideoFromRow);
  }

  async getHistoryVideos(): Promise<YouTubeVideoMetadata[]> {
    const { data: historyRows, error: historyError } = await this.supabase
      .from('watch_history')
      .select('id, video_id, watched_at')
      .order('watched_at', { ascending: false })
      .order('id', { ascending: false });

    if (historyError || !historyRows || historyRows.length === 0) {
      return [];
    }

    const uniqueIds = Array.from(
      new Set(
        historyRows
          .map((row: { video_id?: string }) => row.video_id)
          .filter((id): id is string => Boolean(id))
      )
    );

    if (uniqueIds.length === 0) return [];

    const { data: videoRows, error: videoError } = await this.supabase
      .from('videos')
      .select('*')
      .in('video_id', uniqueIds);

    if (videoError || !videoRows) return [];

    const videoMap = new Map<string, YouTubeVideoMetadata>();
    for (const row of videoRows) {
      const mapped = mapVideoFromRow(row);
      videoMap.set(mapped.videoId, mapped);
    }

    const result: YouTubeVideoMetadata[] = [];
    for (const entry of historyRows as Array<{ id: number; video_id: string; watched_at: string }>) {
      const meta = videoMap.get(entry.video_id);
      if (!meta) continue;
      const watchedAtMs = toMs(entry.watched_at);
      result.push({
        ...meta,
        historyEntryId: Number(entry.id),
        watchedAt: watchedAtMs,
        createdAt: watchedAtMs,
      });
    }

    return result;
  }

  async getFavoriteVideos(): Promise<YouTubeVideoMetadata[]> {
    const { data, error } = await this.supabase
      .from('videos')
      .select('*')
      .eq('is_favorite', true)
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(`Error al cargar videos favoritos desde Supabase: ${error.message}`);
    }
    return (data || []).map(mapVideoFromRow);
  }

  async clearVideoHistory(): Promise<void> {
    // Eliminar ÚNICAMENTE las filas de watch_history; nunca tocar public.videos (Favoritos), playlists ni borradores IA
    const { error } = await this.supabase
      .from('watch_history')
      .delete()
      .gte('id', 0);

    if (error) {
      throw new Error(`Error al eliminar historial de videos en Supabase: ${error.message}`);
    }

    await this.logOperation({
      operationType: 'storage_clear',
      status: 'success',
      message: 'Historial de reproducción eliminado (favoritos y listas conservados intactos)',
      timestamp: Date.now(),
    });
  }

  async deleteHistoryEntry(historyEntryId: number): Promise<void> {
    const { error } = await this.supabase
      .from('watch_history')
      .delete()
      .eq('id', historyEntryId);

    if (error) {
      throw new Error(`Error al eliminar registro del historial: ${error.message}`);
    }
  }

  async toggleFavorite(videoId: string): Promise<boolean> {
    const video = await this.getVideo(videoId);
    if (!video) return false;
    const newStatus = !video.isFavorite;
    const { error } = await this.supabase
      .from('videos')
      .update({ is_favorite: newStatus })
      .eq('video_id', videoId);
    if (error) throw new Error(error.message);
    return newStatus;
  }

  async isFavoriteVideo(videoId: string): Promise<boolean> {
    const video = await this.getVideo(videoId);
    return Boolean(video?.isFavorite);
  }

  async saveFavoriteVideo(v: YouTubeSearchResultItem | YouTubeVideoMetadata): Promise<boolean> {
    const videoId =
      'videoId' in v && typeof v.videoId === 'string' && v.videoId
        ? v.videoId
        : (v as YouTubeSearchResultItem).id;
    const existing = await this.getVideo(videoId);

    const rawIncomingDuration =
      'duration' in v ? v.duration : 'durationText' in v ? v.durationText : undefined;
    const rawIncomingSeconds =
      'durationSeconds' in v && typeof (v as any).durationSeconds === 'number'
        ? (v as any).durationSeconds
        : 0;
    const resolvedDurationSeconds =
      (rawIncomingSeconds > 0 ? rawIncomingSeconds : 0) ||
      parseDurationTextToSeconds(rawIncomingDuration) ||
      (existing?.durationSeconds && existing.durationSeconds > 0 ? existing.durationSeconds : 0) ||
      parseDurationTextToSeconds(existing?.duration);
    const resolvedDuration =
      (isValidDurationLabel(rawIncomingDuration) ? rawIncomingDuration : undefined) ||
      (isValidDurationLabel(existing?.duration) ? existing?.duration : undefined) ||
      (resolvedDurationSeconds > 0 ? formatDuration(resolvedDurationSeconds) : undefined);

    if (!existing) {
      const newVideo: YouTubeVideoMetadata = {
        videoId,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        title: v.title,
        description: v.description || '',
        channelTitle: v.channelTitle || 'Canal',
        publishedAt: v.publishedAt || 'Reciente',
        duration: resolvedDuration,
        durationSeconds: resolvedDurationSeconds,
        viewCount:
          'viewCount' in v ? v.viewCount : 'viewCountText' in v ? v.viewCountText : undefined,
        thumbnails: {
          hq: {
            quality: 'hq',
            label: 'Alta calidad',
            url:
              'thumbnailUrl' in v && v.thumbnailUrl
                ? v.thumbnailUrl
                : 'thumbnails' in v && v.thumbnails?.hq?.url
                  ? v.thumbnails.hq.url
                  : `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
            width: 480,
            height: 360,
          },
          mq: {
            quality: 'mq',
            label: 'Media',
            url:
              'thumbnailUrl' in v && v.thumbnailUrl
                ? v.thumbnailUrl
                : 'thumbnails' in v && v.thumbnails?.mq?.url
                  ? v.thumbnails.mq.url
                  : `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
            width: 320,
            height: 180,
          },
          default: {
            quality: 'default',
            label: 'Estándar',
            url:
              'thumbnailUrl' in v && v.thumbnailUrl
                ? v.thumbnailUrl
                : 'thumbnails' in v && v.thumbnails?.default?.url
                  ? v.thumbnails.default.url
                  : `https://img.youtube.com/vi/${videoId}/default.jpg`,
            width: 120,
            height: 90,
          },
        },
        createdAt: Date.now(),
        isFavorite: true,
      };
      await this.saveVideo(newVideo);
      return true;
    } else {
      const newStatus = !existing.isFavorite;
      const updatePayload: Record<string, any> = { is_favorite: newStatus };
      if (!isValidDurationLabel(existing.duration) && resolvedDuration) {
        updatePayload.duration = resolvedDuration;
      }
      if ((!existing.durationSeconds || existing.durationSeconds <= 0) && resolvedDurationSeconds > 0) {
        updatePayload.duration_seconds = resolvedDurationSeconds;
      }
      const { error } = await this.supabase
        .from('videos')
        .update(updatePayload)
        .eq('video_id', videoId);
      if (error) throw new Error(error.message);
      return newStatus;
    }
  }

  async updateVideoDuration(
    videoId: string,
    duration: string,
    durationSeconds: number
  ): Promise<void> {
    if (!videoId || (!isValidDurationLabel(duration) && durationSeconds <= 0)) return;
    const normalizedDuration =
      isValidDurationLabel(duration) ? duration : formatDuration(durationSeconds);
    const normalizedSeconds =
      durationSeconds > 0 ? durationSeconds : parseDurationTextToSeconds(normalizedDuration);
    await this.supabase
      .from('videos')
      .update({
        duration: normalizedDuration,
        duration_seconds: normalizedSeconds,
      })
      .eq('video_id', videoId);
  }

  async deleteVideo(videoId: string): Promise<void> {
    const [existing, draftsRes] = await Promise.all([
      this.getVideo(videoId),
      this.supabase.from('generated_content').select('id').eq('video_id', videoId).limit(1),
    ]);

    const hasDrafts = Boolean(draftsRes.data && draftsRes.data.length > 0);
    if (existing?.isFavorite || hasDrafts) {
      // Conservar el video en Favoritos / Borradores IA y solo ocultarlo del historial
      const { error } = await this.supabase
        .from('videos')
        .update({ created_at: new Date(0).toISOString() })
        .eq('video_id', videoId);
      if (error) throw new Error(error.message);
      return;
    }

    const { error } = await this.supabase.from('videos').delete().eq('video_id', videoId);
    if (error) throw new Error(error.message);
  }

  // ------------------------- Transcripts -------------------------
  async saveTranscript(transcript: VideoTranscript): Promise<number> {
    await this.ensureVideoExists(transcript.videoId);

    const payload = {
      video_id: transcript.videoId,
      language: transcript.language || 'es',
      language_name: transcript.languageName || null,
      is_auto_generated: Boolean(transcript.isAutoGenerated),
      segments: transcript.segments || [],
      full_text: transcript.fullText || '',
      created_at: toIso(transcript.createdAt),
    };

    const { data, error } = await this.supabase
      .from('transcripts')
      .upsert(payload, { onConflict: 'video_id' })
      .select('id')
      .single();

    if (error) {
      throw new Error(`Error al guardar transcripción en Supabase: ${error.message}`);
    }

    await this.logOperation({
      videoId: transcript.videoId,
      operationType: 'transcript_fetch',
      status: 'success',
      message: `Transcripción guardada (${transcript.segments.length} fragmentos)`,
      timestamp: Date.now(),
    });

    return Number(data?.id ?? 0);
  }

  async getTranscript(videoId: string): Promise<VideoTranscript | undefined> {
    const { data, error } = await this.supabase
      .from('transcripts')
      .select('*')
      .eq('video_id', videoId)
      .maybeSingle();

    if (error || !data) return undefined;
    return mapTranscriptFromRow(data);
  }

  async deleteTranscript(videoId: string): Promise<void> {
    await this.supabase.from('transcripts').delete().eq('video_id', videoId);
  }

  // ------------------------- Comments -------------------------
  async saveComments(comments: VideoCommentsData): Promise<void> {
    await this.ensureVideoExists(comments.videoId);

    const payload = {
      video_id: comments.videoId,
      total_results: comments.totalResults ?? comments.comments.length,
      comments: comments.comments || [],
      comments_disabled: Boolean(comments.commentsDisabled),
      fetched_at: toIso(comments.fetchedAt),
    };

    const { error } = await this.supabase
      .from('comments')
      .upsert(payload, { onConflict: 'video_id' });

    if (error) {
      throw new Error(`Error al guardar comentarios en Supabase: ${error.message}`);
    }

    await this.logOperation({
      videoId: comments.videoId,
      operationType: 'metadata_fetch',
      status: 'success',
      message: `Comentarios guardados (${comments.comments.length} comentarios)`,
      timestamp: Date.now(),
    });
  }

  async getComments(videoId: string): Promise<VideoCommentsData | undefined> {
    const { data, error } = await this.supabase
      .from('comments')
      .select('*')
      .eq('video_id', videoId)
      .maybeSingle();

    if (error || !data) return undefined;
    return mapCommentsFromRow(data);
  }

  async deleteComments(videoId: string): Promise<void> {
    await this.supabase.from('comments').delete().eq('video_id', videoId);
  }

  // ------------------------- AI Generated Content -------------------------
  async saveGeneratedContent(item: Omit<GeneratedContentItem, 'id'>): Promise<number> {
    await this.ensureVideoExists(item.videoId, item.videoTitle);

    const payload = {
      video_id: item.videoId,
      video_title: item.videoTitle,
      type: item.type,
      title: item.title,
      content: item.content,
      model_used: item.modelUsed || 'gemini-4-hydrogen',
      is_saved: item.isSaved ?? true,
      created_at: toIso(item.createdAt),
    };

    const { data, error } = await this.supabase
      .from('generated_content')
      .insert(payload)
      .select('id')
      .single();

    if (error) {
      throw new Error(`Error al guardar contenido generado en Supabase: ${error.message}`);
    }

    await this.logOperation({
      videoId: item.videoId,
      operationType: 'ai_repurpose',
      status: 'success',
      message: `Contenido generado con IA (${item.type})`,
      timestamp: Date.now(),
    });

    return Number(data?.id ?? 0);
  }

  async getGeneratedContentForVideo(videoId: string): Promise<GeneratedContentItem[]> {
    const { data, error } = await this.supabase
      .from('generated_content')
      .select('*')
      .eq('video_id', videoId)
      .order('created_at', { ascending: false });

    if (error || !data) return [];
    return data.map(mapGeneratedContentFromRow);
  }

  async getAllGeneratedContent(): Promise<GeneratedContentItem[]> {
    const { data, error } = await this.supabase
      .from('generated_content')
      .select('*')
      .order('created_at', { ascending: false });

    if (error || !data) return [];
    return data.map(mapGeneratedContentFromRow);
  }

  async deleteGeneratedContent(id: number): Promise<void> {
    await this.supabase.from('generated_content').delete().eq('id', id);
  }

  // ------------------------- Operations Log -------------------------
  async logOperation(op: Omit<OperationLog, 'id'>): Promise<number> {
    try {
      const { data, error } = await this.supabase
        .from('operations')
        .insert({
          video_id: op.videoId || null,
          operation_type: op.operationType,
          status: op.status,
          message: op.message,
          details: op.details || null,
          timestamp: toIso(op.timestamp),
        })
        .select('id')
        .single();

      if (error) return 0;

      // Mantener máximo ~100 operaciones recientes
      const { data: extra } = await this.supabase
        .from('operations')
        .select('id')
        .order('timestamp', { ascending: false })
        .range(100, 150);

      if (extra && extra.length > 0) {
        const idsToDelete = extra.map((r) => r.id);
        await this.supabase.from('operations').delete().in('id', idsToDelete);
      }

      return Number(data?.id ?? 0);
    } catch {
      return 0;
    }
  }

  async getOperations(limit = 20): Promise<OperationLog[]> {
    const { data, error } = await this.supabase
      .from('operations')
      .select('*')
      .order('timestamp', { ascending: false })
      .limit(limit);

    if (error || !data) return [];
    return data.map(mapOperationFromRow);
  }

  // ------------------------- Favorite Channels -------------------------
  async saveFavoriteChannel(channel: import('./types').FavoriteChannel): Promise<string> {
    const payload = {
      channel_id: channel.channelId,
      title: channel.title,
      handle: channel.handle || null,
      custom_url: channel.customUrl || null,
      avatar_url: channel.avatarUrl || '',
      banner_url: channel.bannerUrl || null,
      subscriber_count: channel.subscriberCount || null,
      video_count: channel.videoCount || null,
      description: channel.description || null,
      added_at: toIso(channel.addedAt),
    };

    const { error } = await this.supabase
      .from('favorite_channels')
      .upsert(payload, { onConflict: 'channel_id' });

    if (error) {
      throw new Error(`Error al guardar canal favorito en Supabase: ${error.message}`);
    }

    await this.logOperation({
      operationType: 'metadata_fetch',
      status: 'success',
      message: `Canal añadido a favoritos: ${channel.title}`,
      timestamp: Date.now(),
    });

    return channel.channelId;
  }

  async removeFavoriteChannel(channelId: string): Promise<void> {
    await this.supabase.from('favorite_channels').delete().eq('channel_id', channelId);
  }

  async getFavoriteChannels(): Promise<import('./types').FavoriteChannel[]> {
    const { data, error } = await this.supabase
      .from('favorite_channels')
      .select('*')
      .order('added_at', { ascending: false });

    if (error || !data) return [];
    return data.map(mapFavoriteChannelFromRow);
  }

  async isFavoriteChannel(channelId: string): Promise<boolean> {
    const { data, error } = await this.supabase
      .from('favorite_channels')
      .select('channel_id')
      .eq('channel_id', channelId)
      .maybeSingle();

    return !error && Boolean(data);
  }

  // ------------------------- Playlists -------------------------
  async createPlaylist(
    name: string,
    description = '',
    color = '#0F0F0F'
  ): Promise<UserPlaylist> {
    const now = Date.now();
    const id = `pl_${now}_${Math.random().toString(36).substring(2, 7)}`;
    const normalizedColor = normalizePlaylistColor(color);
    const playlist: UserPlaylist = {
      id,
      name: name.trim() || 'Nueva Lista',
      description: description.trim(),
      color: normalizedColor,
      createdAt: now,
      updatedAt: now,
      items: [],
    };

    const { error } = await this.supabase.from('playlists').upsert(
      {
        id: playlist.id,
        name: playlist.name,
        description: playlist.description || '',
        color: normalizedColor,
        items: playlist.items,
        created_at: toIso(playlist.createdAt),
        updated_at: toIso(playlist.updatedAt),
      },
      { onConflict: 'id' }
    );

    if (error) throw new Error(`Error al crear lista en Supabase: ${error.message}`);
    return playlist;
  }

  async getAllPlaylists(): Promise<UserPlaylist[]> {
    if (this.playlistInitPromise) {
      return this.playlistInitPromise;
    }

    const runner = (async (): Promise<UserPlaylist[]> => {
      const { data, error } = await this.supabase
        .from('playlists')
        .select('*')
        .order('updated_at', { ascending: false });

      if (error) {
        throw new Error(`Error al cargar listas desde Supabase: ${error.message}`);
      }
      const list = (data || []).map(mapPlaylistFromRow);

      if (list.length === 0) {
        const hasInit = await this.getSetting<boolean>('has_init_default_playlist');
        if (!hasInit) {
          await this.setSetting('has_init_default_playlist', true);
          const defaultPl = await this.createPlaylist(
            'Mi Mix Favorito',
            'Lista de reproducción predeterminada para reproducir canciones y videos seguidos'
          );
          return [defaultPl];
        }
        return [];
      }

      const hasInit = await this.getSetting<boolean>('has_init_default_playlist');
      if (!hasInit) {
        await this.setSetting('has_init_default_playlist', true);
      }

      return list;
    })();

    this.playlistInitPromise = runner;
    try {
      return await runner;
    } finally {
      this.playlistInitPromise = null;
    }
  }

  async getPlaylist(id: string): Promise<UserPlaylist | undefined> {
    const { data, error } = await this.supabase
      .from('playlists')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error || !data) return undefined;
    return mapPlaylistFromRow(data);
  }

  async addVideoToPlaylist(playlistId: string, item: PlaylistItem): Promise<void> {
    const pl = await this.getPlaylist(playlistId);
    if (!pl) return;
    const exists = pl.items.some((i) => i.id === item.id);
    if (!exists) {
      pl.items.push({ ...item, addedAt: item.addedAt || Date.now() });
    }
    const updatedAt = Date.now();
    const { error } = await this.supabase
      .from('playlists')
      .update({
        items: pl.items,
        updated_at: toIso(updatedAt),
      })
      .eq('id', playlistId);

    if (error) throw new Error(error.message);
  }

  async removeVideoFromPlaylist(playlistId: string, videoId: string): Promise<void> {
    const pl = await this.getPlaylist(playlistId);
    if (!pl) return;
    const filtered = pl.items.filter((i) => i.id !== videoId);
    const { error } = await this.supabase
      .from('playlists')
      .update({
        items: filtered,
        updated_at: toIso(Date.now()),
      })
      .eq('id', playlistId);

    if (error) throw new Error(error.message);
  }

  async reorderPlaylistItems(playlistId: string, items: PlaylistItem[]): Promise<void> {
    const { error } = await this.supabase
      .from('playlists')
      .update({
        items,
        updated_at: toIso(Date.now()),
      })
      .eq('id', playlistId);

    if (error) throw new Error(`Error al reordenar la lista: ${error.message}`);
  }

  async deletePlaylist(playlistId: string): Promise<void> {
    await this.supabase.from('playlists').delete().eq('id', playlistId);
  }

  // ------------------------- Prompt Outputs -------------------------
  async savePromptOutput(record: PromptExecutionRecord): Promise<void> {
    const basePayload = {
      id: record.id,
      prompt_id: record.promptId || null,
      prompt_name: record.promptName,
      prompt_version: record.promptVersion || null,
      video_id: record.videoId,
      video_title: record.videoTitle,
      channel_title: record.channelTitle || null,
      thumbnail_url: record.thumbnailUrl || null,
      model_used: record.modelUsed,
      comments_count: record.commentsCount ?? 0,
      comments_selected_qty: String(record.commentsSelectedQty ?? 200),
      result: record.result || {},
      created_at: toIso(record.createdAt),
    };

    const { error } = await this.supabase
      .from('prompt_outputs')
      .upsert(basePayload, { onConflict: 'id' });

    if (error) {
      // Si el prompt aún no existe en prompt_library (FK 23503), guardamos sin FK obligatoria
      if (error.code === '23503') {
        const { error: retryErr } = await this.supabase
          .from('prompt_outputs')
          .upsert({ ...basePayload, prompt_id: null }, { onConflict: 'id' });
        if (retryErr) throw new Error(retryErr.message);
      } else {
        throw new Error(`Error al guardar salida de prompt en Supabase: ${error.message}`);
      }
    }

    await this.logOperation({
      videoId: record.videoId,
      operationType: 'ai_repurpose',
      status: 'success',
      message: `Salida de prompt guardada: ${record.promptName} (${record.commentsCount} comentarios)`,
      timestamp: Date.now(),
    });
  }

  async getAllPromptOutputs(): Promise<PromptExecutionRecord[]> {
    const { data, error } = await this.supabase
      .from('prompt_outputs')
      .select('*')
      .order('created_at', { ascending: false });

    if (error || !data) return [];
    return data.map(mapPromptOutputFromRow);
  }

  async getPromptOutputsByVideo(videoId: string): Promise<PromptExecutionRecord[]> {
    const { data, error } = await this.supabase
      .from('prompt_outputs')
      .select('*')
      .eq('video_id', videoId)
      .order('created_at', { ascending: false });

    if (error || !data) return [];
    return data.map(mapPromptOutputFromRow);
  }

  async deletePromptOutput(id: string): Promise<void> {
    await this.supabase.from('prompt_outputs').delete().eq('id', id);
  }

  async clearAllPromptOutputs(): Promise<void> {
    await this.supabase.from('prompt_outputs').delete().neq('id', '');
  }

  // ------------------------- Script Intelligence -------------------------
  async saveScriptStructure(record: ScriptStructureRecord): Promise<string> {
    const payload = {
      id: record.id,
      name: record.name,
      source_title_or_url: record.sourceTitleOrUrl || '',
      status: record.status || 'draft',
      version_number: record.versionNumber ?? 1,
      version_label: record.versionLabel || 'v1.0',
      tags: Array.isArray(record.tags) ? record.tags : [],
      structure_sheet_markdown: record.structureSheetMarkdown || '',
      analysis_tabs: record.analysisTabs || {},
      raw_markdown_response: record.rawMarkdownResponse || '',
      optional_context: record.optionalContext || null,
      provider_used: record.providerUsed || 'gemini',
      model_used: record.modelUsed || '',
      revision_history: Array.isArray(record.revisionHistory) ? record.revisionHistory : [],
      created_at: toIso(record.createdAt),
      updated_at: toIso(record.updatedAt),
    };

    const { error } = await this.supabase
      .from('script_structures')
      .upsert(payload, { onConflict: 'id' });

    if (error) throw new Error(`Error al guardar estructura en Supabase: ${error.message}`);
    return record.id;
  }

  async getAllScriptStructures(): Promise<ScriptStructureRecord[]> {
    const { data, error } = await this.supabase
      .from('script_structures')
      .select('*')
      .order('updated_at', { ascending: false });

    if (error || !data) return [];
    return data.map(mapScriptStructureFromRow);
  }

  async getScriptStructure(id: string): Promise<ScriptStructureRecord | undefined> {
    const { data, error } = await this.supabase
      .from('script_structures')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error || !data) return undefined;
    return mapScriptStructureFromRow(data);
  }

  async deleteScriptStructure(id: string): Promise<void> {
    await this.supabase.from('script_structures').delete().eq('id', id);
  }

  async saveScriptWorkspaceDoc(doc: ScriptWorkspaceDoc): Promise<string> {
    const basePayload = {
      id: doc.id,
      phase: doc.phase,
      title: doc.title,
      source_text: doc.sourceText || '',
      primary_output: doc.primaryOutput || '',
      secondary_output: doc.secondaryOutput || null,
      control_notes: doc.controlNotes || null,
      structure_id: doc.structureId && doc.structureId.trim() ? doc.structureId : null,
      metadata: doc.metadata || {},
      created_at: toIso(doc.createdAt),
      updated_at: toIso(doc.updatedAt),
    };

    const { error } = await this.supabase
      .from('script_workspace_docs')
      .upsert(basePayload, { onConflict: 'id' });

    if (error) {
      if (error.code === '23503') {
        const { error: retryErr } = await this.supabase
          .from('script_workspace_docs')
          .upsert({ ...basePayload, structure_id: null }, { onConflict: 'id' });
        if (retryErr) throw new Error(retryErr.message);
      } else {
        throw new Error(`Error al guardar documento de trabajo en Supabase: ${error.message}`);
      }
    }

    return doc.id;
  }

  async getAllScriptWorkspaceDocs(phase?: 'phase2' | 'phase3'): Promise<ScriptWorkspaceDoc[]> {
    let query = this.supabase
      .from('script_workspace_docs')
      .select('*')
      .order('updated_at', { ascending: false });

    if (phase) {
      query = query.eq('phase', phase);
    }

    const { data, error } = await query;
    if (error || !data) return [];
    return data.map(mapWorkspaceDocFromRow);
  }

  async deleteScriptWorkspaceDoc(id: string): Promise<void> {
    await this.supabase.from('script_workspace_docs').delete().eq('id', id);
  }

  // ------------------------- Biblioteca de Prompts -------------------------
  async getAllPrompts(): Promise<StoredPromptRecord[]> {
    const { data, error } = await this.supabase
      .from('prompt_library')
      .select('*')
      .order('updated_at', { ascending: false });

    if (error || !data) return [];
    return data.map(mapPromptFromRow);
  }

  async savePrompt(prompt: StoredPromptRecord): Promise<string> {
    const { error } = await this.supabase
      .from('prompt_library')
      .upsert(mapPromptToRow(prompt), { onConflict: 'id' });

    if (error) throw new Error(`Error al guardar prompt en Supabase: ${error.message}`);
    return prompt.id;
  }

  async saveAllPrompts(prompts: StoredPromptRecord[]): Promise<void> {
    if (prompts.length === 0) return;
    const rows = prompts.map(mapPromptToRow);
    const { error } = await this.supabase
      .from('prompt_library')
      .upsert(rows, { onConflict: 'id' });

    if (error) throw new Error(`Error al sincronizar prompts en Supabase: ${error.message}`);
  }

  async deletePrompt(id: string): Promise<void> {
    await this.supabase.from('prompt_library').delete().eq('id', id);
  }

  // ------------------------- Registro de Errores -------------------------
  async logAppError(
    errorInput: Omit<AppErrorLogRecord, 'id' | 'errorNumber'>
  ): Promise<AppErrorLogRecord> {
    const { data: lastRow } = await this.supabase
      .from('error_logs')
      .select('error_number')
      .order('error_number', { ascending: false })
      .limit(1)
      .maybeSingle();

    const nextNumber = (Number(lastRow?.error_number) || 0) + 1;

    // Mantener máximo 250 registros recientes
    const { data: extra } = await this.supabase
      .from('error_logs')
      .select('id')
      .order('timestamp', { ascending: false })
      .range(249, 300);

    if (extra && extra.length > 0) {
      await this.supabase
        .from('error_logs')
        .delete()
        .in(
          'id',
          extra.map((r) => r.id)
        );
    }

    const { data, error } = await this.supabase
      .from('error_logs')
      .insert({
        error_number: nextNumber,
        error_code: errorInput.errorCode,
        source: errorInput.source,
        message: errorInput.message,
        details: errorInput.details || null,
        timestamp: toIso(errorInput.timestamp),
      })
      .select('*')
      .single();

    if (error || !data) {
      return {
        ...errorInput,
        errorNumber: nextNumber,
      };
    }

    return mapErrorLogFromRow(data);
  }

  async getAllAppErrors(): Promise<AppErrorLogRecord[]> {
    const { data, error } = await this.supabase
      .from('error_logs')
      .select('*')
      .order('timestamp', { ascending: false });

    if (error || !data) return [];
    return data.map(mapErrorLogFromRow);
  }

  async clearAllAppErrors(): Promise<void> {
    await this.supabase.from('error_logs').delete().gte('id', 0);
  }

  // ------------------------- App Settings (ex localStorage) -------------------------
  async getSetting<T = unknown>(key: string): Promise<T | null> {
    const { data, error } = await this.supabase
      .from('app_settings')
      .select('value')
      .eq('key', key)
      .maybeSingle();

    if (error || !data) return null;
    return data.value as T;
  }

  async getAllSettings(): Promise<Record<string, unknown>> {
    const { data, error } = await this.supabase.from('app_settings').select('key, value');
    if (error || !data) return {};
    const result: Record<string, unknown> = {};
    for (const row of data) {
      result[row.key] = row.value;
    }
    return result;
  }

  async setSetting(key: string, value: unknown): Promise<void> {
    const { error } = await this.supabase.from('app_settings').upsert(
      {
        key,
        value: value === undefined ? null : value,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );
    if (error) {
      console.warn(`Error guardando ajuste "${key}" en Supabase:`, error.message);
    }
  }

  async setSettingsBulk(entries: Record<string, unknown>): Promise<void> {
    const rows = Object.entries(entries)
      .filter(([, v]) => v !== undefined)
      .map(([key, value]) => ({
        key,
        value,
        updated_at: new Date().toISOString(),
      }));

    if (rows.length === 0) return;
    const { error } = await this.supabase
      .from('app_settings')
      .upsert(rows, { onConflict: 'key' });

    if (error) {
      console.warn('Error guardando ajustes masivos en Supabase:', error.message);
    }
  }

  async deleteSetting(key: string): Promise<void> {
    await this.supabase.from('app_settings').delete().eq('key', key);
  }

  // ------------------------- PAU Video States (ex localStorage por video) -------------------------
  async getPauVideoState(videoId: string): Promise<PauVideoStateRecord | null> {
    const { data, error } = await this.supabase
      .from('pau_video_states')
      .select('*')
      .eq('video_id', videoId)
      .maybeSingle();

    if (error || !data) return null;
    return mapPauStateFromRow(data);
  }

  async savePauVideoState(
    videoId: string,
    patch: Partial<Omit<PauVideoStateRecord, 'videoId' | 'updatedAt'>>
  ): Promise<PauVideoStateRecord> {
    const existing = await this.getPauVideoState(videoId);
    const next: PauVideoStateRecord = {
      videoId,
      latestAnalysis:
        patch.latestAnalysis !== undefined
          ? patch.latestAnalysis
          : existing?.latestAnalysis ?? null,
      selectedIdeas:
        patch.selectedIdeas !== undefined
          ? patch.selectedIdeas
          : existing?.selectedIdeas ?? [],
      developedIdea:
        patch.developedIdea !== undefined
          ? patch.developedIdea
          : existing?.developedIdea ?? null,
      updatedAt: Date.now(),
    };

    const { error } = await this.supabase.from('pau_video_states').upsert(
      {
        video_id: next.videoId,
        latest_analysis: next.latestAnalysis ?? null,
        selected_ideas: next.selectedIdeas ?? [],
        developed_idea: next.developedIdea ?? null,
        updated_at: toIso(next.updatedAt),
      },
      { onConflict: 'video_id' }
    );

    if (error) {
      console.warn(`Error guardando estado PAU de "${videoId}" en Supabase:`, error.message);
    }

    return next;
  }

  // ------------------------- Skins Reproductor Móvil -------------------------
  async getMobilePlayerSkins(): Promise<MobilePlayerSkinRecord[]> {
    const { data, error } = await this.supabase
      .from('mobile_player_skins')
      .select('*')
      .eq('is_enabled', true)
      .order('sort_order', { ascending: true });

    if (error || !data || data.length === 0) {
      return DEFAULT_FALLBACK_MOBILE_SKINS;
    }

    const mapped = data.map(mapMobileSkinFromRow);
    const existingIds = new Set(mapped.map((s) => s.id));
    const missingBuiltIns = DEFAULT_FALLBACK_MOBILE_SKINS.filter((s) => !existingIds.has(s.id));

    if (missingBuiltIns.length > 0) {
      const nowIso = new Date().toISOString();
      const { error: upsertErr } = await this.supabase
        .from('mobile_player_skins')
        .upsert(
          missingBuiltIns.map((skin) => ({
            id: skin.id,
            name: skin.name,
            description: skin.description,
            badge_label: skin.badgeLabel,
            is_active: false,
            is_enabled: true,
            sort_order: skin.sortOrder,
            config: skin.config,
            updated_at: nowIso,
          })),
          { onConflict: 'id' }
        );

      if (upsertErr) {
        console.warn('No se pudieron sincronizar nuevas skins móviles en Supabase:', upsertErr.message);
      }

      return [...mapped, ...missingBuiltIns].sort((a, b) => a.sortOrder - b.sortOrder);
    }

    return mapped;
  }

  async getActiveMobilePlayerSkin(): Promise<MobilePlayerSkinRecord | null> {
    const { data, error } = await this.supabase
      .from('mobile_player_skins')
      .select('*')
      .eq('is_enabled', true)
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (!error && data) {
      return mapMobileSkinFromRow(data);
    }

    const list = await this.getMobilePlayerSkins();
    return list.find((s) => s.isActive) || list[0] || DEFAULT_FALLBACK_MOBILE_SKINS[0];
  }

  async setActiveMobilePlayerSkin(skinId: string): Promise<MobilePlayerSkinRecord[]> {
    const nowIso = new Date().toISOString();

    await this.supabase
      .from('mobile_player_skins')
      .update({ is_active: false, updated_at: nowIso })
      .neq('id', '');

    const { data: updatedRows, error } = await this.supabase
      .from('mobile_player_skins')
      .update({ is_active: true, updated_at: nowIso })
      .eq('id', skinId)
      .select('id');

    if (error || !updatedRows || updatedRows.length === 0) {
      const fallbackSkin = DEFAULT_FALLBACK_MOBILE_SKINS.find((s) => s.id === skinId);
      if (fallbackSkin) {
        await this.supabase.from('mobile_player_skins').upsert(
          {
            id: fallbackSkin.id,
            name: fallbackSkin.name,
            description: fallbackSkin.description,
            badge_label: fallbackSkin.badgeLabel,
            is_active: true,
            is_enabled: true,
            sort_order: fallbackSkin.sortOrder,
            config: fallbackSkin.config,
            updated_at: nowIso,
          },
          { onConflict: 'id' }
        );
      } else if (error) {
        console.warn(`Error activando skin móvil "${skinId}" en Supabase:`, error.message);
      }
    }

    await this.setSetting('mobile_player_skin', skinId);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('yt_mobile_skin_changed', { detail: { skinId } }));
    }

    return this.getMobilePlayerSkins();
  }

  // ------------------------- Menús de Temas (Inicio) -------------------------
  private async readFallbackHomeTopicMenus(): Promise<HomeTopicMenu[]> {
    const stored = await this.getSetting<unknown>('home_topic_menus_fallback');
    if (Array.isArray(stored) && stored.length > 0) {
      return stored.map((item: any) => mapHomeTopicMenuFromRow(item));
    }
    return DEFAULT_HOME_TOPIC_MENUS.map((m) => ({
      ...m,
      items: m.items.map((it) => ({ ...it })),
    }));
  }

  private async writeFallbackHomeTopicMenus(menus: HomeTopicMenu[]): Promise<void> {
    await this.setSetting('home_topic_menus_fallback', menus);
  }

  async getHomeTopicMenus(): Promise<HomeTopicMenu[]> {
    const { data, error } = await this.supabase
      .from('home_topic_menus')
      .select('*')
      .order('is_active', { ascending: false })
      .order('updated_at', { ascending: false });

    if (error) {
      if (isMissingRelationError(error)) {
        return this.readFallbackHomeTopicMenus();
      }
      console.warn('Error leyendo home_topic_menus en Supabase:', error.message);
      return this.readFallbackHomeTopicMenus();
    }

    if (!data || data.length === 0) {
      const fallbackMenus = await this.readFallbackHomeTopicMenus();
      const seedRows = fallbackMenus.map((m) =>
        mapHomeTopicMenuToRow({
          ...m,
          createdAt: m.createdAt || Date.now(),
          updatedAt: m.updatedAt || Date.now(),
        })
      );
      if (seedRows.length > 0) {
        const { error: seedErr } = await this.supabase
          .from('home_topic_menus')
          .upsert(seedRows, { onConflict: 'id' });
        if (seedErr) {
          console.warn('No se pudo sembrar home_topic_menus:', seedErr.message);
        }
      }
      return fallbackMenus;
    }

    const mapped = data.map(mapHomeTopicMenuFromRow);
    // Garantizar que al menos un menú figure activo
    if (!mapped.some((m) => m.isActive) && mapped.length > 0) {
      mapped[0] = { ...mapped[0], isActive: true };
    }
    return mapped;
  }

  async getActiveHomeTopicMenu(): Promise<HomeTopicMenu> {
    const menus = await this.getHomeTopicMenus();
    return menus.find((m) => m.isActive) || menus[0] || DEFAULT_HOME_TOPIC_MENUS[0];
  }

  async saveHomeTopicMenu(menu: HomeTopicMenu): Promise<HomeTopicMenu[]> {
    const now = Date.now();
    const normalized: HomeTopicMenu = {
      ...menu,
      name: menu.name.trim() || 'Menú sin título',
      minItems: Math.max(1, Math.min(20, Number(menu.minItems) || 8)),
      defaultFreshness: normalizeFreshnessValue(menu.defaultFreshness),
      items: (menu.items || [])
        .map((it, idx) => mapHomeTopicMenuItem(it, idx))
        .filter((it) => Boolean(it.label)),
      createdAt: menu.createdAt || now,
      updatedAt: now,
    };

    const currentMenus = await this.getHomeTopicMenus();
    const exists = currentMenus.some((m) => m.id === normalized.id);
    const updatedList = exists
      ? currentMenus.map((m) =>
          m.id === normalized.id
            ? normalized
            : normalized.isActive
              ? { ...m, isActive: false }
              : m
        )
      : [
          ...currentMenus.map((m) => (normalized.isActive ? { ...m, isActive: false } : m)),
          normalized,
        ];

    if (!updatedList.some((m) => m.isActive) && updatedList.length > 0) {
      updatedList[0] = { ...updatedList[0], isActive: true };
    }

    await this.writeFallbackHomeTopicMenus(updatedList);

    if (normalized.isActive) {
      await this.supabase
        .from('home_topic_menus')
        .update({ is_active: false, updated_at: toIso(now) })
        .neq('id', normalized.id);
    }

    const { error } = await this.supabase
      .from('home_topic_menus')
      .upsert(mapHomeTopicMenuToRow(normalized), { onConflict: 'id' });

    if (error && !isMissingRelationError(error)) {
      console.warn(`Error guardando menú de temas "${normalized.id}":`, error.message);
    }

    emitHomeTopicMenusChanged(updatedList.find((m) => m.isActive)?.id);
    return this.getHomeTopicMenus();
  }

  async setActiveHomeTopicMenu(menuId: string): Promise<HomeTopicMenu[]> {
    const now = Date.now();
    const menus = await this.getHomeTopicMenus();
    const updatedList = menus.map((m) => ({
      ...m,
      isActive: m.id === menuId,
      updatedAt: m.id === menuId ? now : m.updatedAt,
    }));

    await this.writeFallbackHomeTopicMenus(updatedList);

    const { error: resetErr } = await this.supabase
      .from('home_topic_menus')
      .update({ is_active: false })
      .neq('id', menuId);

    if (!resetErr) {
      const { error: actErr } = await this.supabase
        .from('home_topic_menus')
        .update({ is_active: true, updated_at: toIso(now) })
        .eq('id', menuId);

      if (actErr && !isMissingRelationError(actErr)) {
        console.warn(`Error activando menú "${menuId}":`, actErr.message);
      }
    } else if (!isMissingRelationError(resetErr)) {
      console.warn(`Error desactivando otros menús de temas:`, resetErr.message);
    }

    emitHomeTopicMenusChanged(menuId);
    return this.getHomeTopicMenus();
  }

  async deleteHomeTopicMenu(menuId: string): Promise<HomeTopicMenu[]> {
    const menus = await this.getHomeTopicMenus();
    const remaining = menus.filter((m) => m.id !== menuId);
    const nextList =
      remaining.length > 0
        ? remaining
        : DEFAULT_HOME_TOPIC_MENUS.map((m) => ({
            ...m,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          }));

    if (!nextList.some((m) => m.isActive) && nextList.length > 0) {
      nextList[0] = { ...nextList[0], isActive: true, updatedAt: Date.now() };
    }

    await this.writeFallbackHomeTopicMenus(nextList);

    const { error } = await this.supabase
      .from('home_topic_menus')
      .delete()
      .eq('id', menuId);

    if (!error) {
      const activeMenu = nextList.find((m) => m.isActive);
      if (activeMenu) {
        await this.supabase
          .from('home_topic_menus')
          .upsert(mapHomeTopicMenuToRow(activeMenu), { onConflict: 'id' });
      }
    } else if (!isMissingRelationError(error)) {
      console.warn(`Error eliminando menú de temas "${menuId}":`, error.message);
    }

    emitHomeTopicMenusChanged(nextList.find((m) => m.isActive)?.id);
    return this.getHomeTopicMenus();
  }

  // ------------------------- Respaldo Completo JSON -------------------------
  async exportFullBackupData(): Promise<Record<string, unknown[]>> {
    const [
      videos,
      watch_history_res,
      transcripts,
      generated_content,
      operations,
      comments,
      favorite_channels,
      playlists,
      prompt_outputs,
      script_structures,
      script_workspace_docs,
      prompt_library,
      error_logs,
      app_settings_res,
      pau_video_states_res,
      mobile_player_skins_res,
      home_topic_menus,
    ] = await Promise.all([
      this.getAllVideos(),
      this.supabase
        .from('watch_history')
        .select('*')
        .order('watched_at', { ascending: false })
        .order('id', { ascending: false }),
      this.supabase.from('transcripts').select('*'),
      this.getAllGeneratedContent(),
      this.getOperations(100),
      this.supabase.from('comments').select('*'),
      this.getFavoriteChannels(),
      this.supabase.from('playlists').select('*').order('updated_at', { ascending: false }),
      this.getAllPromptOutputs(),
      this.getAllScriptStructures(),
      this.getAllScriptWorkspaceDocs(),
      this.getAllPrompts(),
      this.getAllAppErrors(),
      this.supabase.from('app_settings').select('*'),
      this.supabase.from('pau_video_states').select('*'),
      this.supabase.from('mobile_player_skins').select('*').order('sort_order', { ascending: true }),
      this.getHomeTopicMenus(),
    ]);

    return {
      videos,
      watch_history: watch_history_res.data || [],
      transcripts: (transcripts.data || []).map(mapTranscriptFromRow),
      generated_content,
      operations,
      comments: (comments.data || []).map(mapCommentsFromRow),
      favorite_channels,
      playlists: (playlists.data || []).map(mapPlaylistFromRow),
      prompt_outputs,
      script_structures,
      script_workspace_docs,
      prompt_library,
      error_logs,
      app_settings: app_settings_res.data || [],
      pau_video_states: (pau_video_states_res.data || []).map(mapPauStateFromRow),
      mobile_player_skins: (mobile_player_skins_res.data || []).map(mapMobileSkinFromRow),
      home_topic_menus,
    };
  }

  async importFullBackupData(
    tables: Record<string, unknown[]>
  ): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};

    // 1. Tablas padre primero para respetar Foreign Keys
    if (Array.isArray(tables.videos) && tables.videos.length > 0) {
      const rows = (tables.videos as any[]).map((r) => mapVideoToRow(mapVideoFromRow(r)));
      await this.supabase.from('videos').upsert(rows, { onConflict: 'video_id' });
      counts.videos = rows.length;
    }

    if (Array.isArray(tables.script_structures) && tables.script_structures.length > 0) {
      for (const raw of tables.script_structures as any[]) {
        await this.saveScriptStructure(mapScriptStructureFromRow(raw));
      }
      counts.script_structures = tables.script_structures.length;
    }

    if (Array.isArray(tables.prompt_library) && tables.prompt_library.length > 0) {
      const prompts = (tables.prompt_library as any[]).map(mapPromptFromRow);
      await this.saveAllPrompts(prompts);
      counts.prompt_library = prompts.length;
    }

    if (Array.isArray(tables.favorite_channels) && tables.favorite_channels.length > 0) {
      const rows = (tables.favorite_channels as any[]).map((r) => {
        const c = mapFavoriteChannelFromRow(r);
        return {
          channel_id: c.channelId,
          title: c.title,
          handle: c.handle || null,
          custom_url: c.customUrl || null,
          avatar_url: c.avatarUrl || '',
          banner_url: c.bannerUrl || null,
          subscriber_count: c.subscriberCount || null,
          video_count: c.videoCount || null,
          description: c.description || null,
          added_at: toIso(c.addedAt),
        };
      });
      await this.supabase
        .from('favorite_channels')
        .upsert(rows, { onConflict: 'channel_id' });
      counts.favorite_channels = rows.length;
    }

    if (Array.isArray(tables.playlists) && tables.playlists.length > 0) {
      const rows = (tables.playlists as any[]).map((r) => {
        const p = mapPlaylistFromRow(r);
        return {
          id: p.id,
          name: p.name,
          description: p.description || '',
          color: normalizePlaylistColor(p.color),
          items: p.items || [],
          created_at: toIso(p.createdAt),
          updated_at: toIso(p.updatedAt),
        };
      });
      await this.supabase.from('playlists').upsert(rows, { onConflict: 'id' });
      counts.playlists = rows.length;
    }

    if (Array.isArray(tables.app_settings) && tables.app_settings.length > 0) {
      const rows = (tables.app_settings as any[]).map((r) => ({
        key: r.key,
        value: r.value ?? null,
        updated_at: toIso(r.updated_at ?? r.updatedAt),
      }));
      await this.supabase.from('app_settings').upsert(rows, { onConflict: 'key' });
      counts.app_settings = rows.length;
    }

    if (Array.isArray(tables.pau_video_states) && tables.pau_video_states.length > 0) {
      const rows = (tables.pau_video_states as any[]).map((r) => {
        const s = mapPauStateFromRow(r);
        return {
          video_id: s.videoId,
          latest_analysis: s.latestAnalysis ?? null,
          selected_ideas: s.selectedIdeas ?? [],
          developed_idea: s.developedIdea ?? null,
          updated_at: toIso(s.updatedAt),
        };
      });
      await this.supabase
        .from('pau_video_states')
        .upsert(rows, { onConflict: 'video_id' });
      counts.pau_video_states = rows.length;
    }

    if (Array.isArray(tables.mobile_player_skins) && tables.mobile_player_skins.length > 0) {
      const rows = (tables.mobile_player_skins as any[]).map((r) => {
        const skin = mapMobileSkinFromRow(r);
        return {
          id: skin.id,
          name: skin.name,
          description: skin.description || '',
          badge_label: skin.badgeLabel || 'Skin',
          is_active: Boolean(skin.isActive),
          is_enabled: Boolean(skin.isEnabled),
          sort_order: skin.sortOrder,
          config: skin.config || {},
          created_at: toIso(skin.createdAt),
          updated_at: toIso(skin.updatedAt),
        };
      });
      await this.supabase
        .from('mobile_player_skins')
        .upsert(rows, { onConflict: 'id' });
      counts.mobile_player_skins = rows.length;
    }

    if (Array.isArray(tables.home_topic_menus) && tables.home_topic_menus.length > 0) {
      const menus = (tables.home_topic_menus as any[]).map(mapHomeTopicMenuFromRow);
      await this.writeFallbackHomeTopicMenus(menus);
      const rows = menus.map(mapHomeTopicMenuToRow);
      const { error } = await this.supabase
        .from('home_topic_menus')
        .upsert(rows, { onConflict: 'id' });
      if (error && !isMissingRelationError(error)) {
        console.warn('Error restaurando home_topic_menus:', error.message);
      }
      counts.home_topic_menus = rows.length;
    }

    // 2. Tablas dependientes (con Foreign Keys)
    if (Array.isArray(tables.watch_history) && tables.watch_history.length > 0) {
      const rows = (tables.watch_history as any[])
        .filter((r) => Boolean(r.video_id ?? r.videoId))
        .map((r) => ({
          video_id: r.video_id ?? r.videoId,
          watched_at: toIso(r.watched_at ?? r.watchedAt),
        }));
      if (rows.length > 0) {
        await this.supabase.from('watch_history').insert(rows);
      }
      counts.watch_history = rows.length;
    }

    if (Array.isArray(tables.transcripts) && tables.transcripts.length > 0) {
      for (const raw of tables.transcripts as any[]) {
        await this.saveTranscript(mapTranscriptFromRow(raw));
      }
      counts.transcripts = tables.transcripts.length;
    }

    if (Array.isArray(tables.comments) && tables.comments.length > 0) {
      for (const raw of tables.comments as any[]) {
        await this.saveComments(mapCommentsFromRow(raw));
      }
      counts.comments = tables.comments.length;
    }

    if (Array.isArray(tables.generated_content) && tables.generated_content.length > 0) {
      for (const raw of tables.generated_content as any[]) {
        const item = mapGeneratedContentFromRow(raw);
        await this.saveGeneratedContent({
          videoId: item.videoId,
          videoTitle: item.videoTitle,
          type: item.type,
          title: item.title,
          content: item.content,
          modelUsed: item.modelUsed,
          createdAt: item.createdAt,
          isSaved: item.isSaved,
        });
      }
      counts.generated_content = tables.generated_content.length;
    }

    if (Array.isArray(tables.prompt_outputs) && tables.prompt_outputs.length > 0) {
      for (const raw of tables.prompt_outputs as any[]) {
        await this.savePromptOutput(mapPromptOutputFromRow(raw));
      }
      counts.prompt_outputs = tables.prompt_outputs.length;
    }

    if (
      Array.isArray(tables.script_workspace_docs) &&
      tables.script_workspace_docs.length > 0
    ) {
      for (const raw of tables.script_workspace_docs as any[]) {
        await this.saveScriptWorkspaceDoc(mapWorkspaceDocFromRow(raw));
      }
      counts.script_workspace_docs = tables.script_workspace_docs.length;
    }

    if (Array.isArray(tables.operations) && tables.operations.length > 0) {
      const rows = (tables.operations as any[]).map((r) => {
        const op = mapOperationFromRow(r);
        return {
          video_id: op.videoId || null,
          operation_type: op.operationType,
          status: op.status,
          message: op.message,
          details: op.details || null,
          timestamp: toIso(op.timestamp),
        };
      });
      await this.supabase.from('operations').insert(rows);
      counts.operations = rows.length;
    }

    if (Array.isArray(tables.error_logs) && tables.error_logs.length > 0) {
      const rows = (tables.error_logs as any[]).map((r) => {
        const e = mapErrorLogFromRow(r);
        return {
          error_number: e.errorNumber,
          error_code: e.errorCode,
          source: e.source,
          message: e.message,
          details: e.details || null,
          timestamp: toIso(e.timestamp),
        };
      });
      await this.supabase.from('error_logs').insert(rows);
      counts.error_logs = rows.length;
    }

    return counts;
  }

  // ------------------------- Mantenimiento -------------------------
  async clearAllData(): Promise<void> {
    await Promise.all([
      this.supabase.from('watch_history').delete().gte('id', 0),
      this.supabase.from('transcripts').delete().gte('id', 0),
      this.supabase.from('comments').delete().neq('video_id', ''),
      this.supabase.from('generated_content').delete().gte('id', 0),
      this.supabase.from('prompt_outputs').delete().neq('id', ''),
      this.supabase.from('script_workspace_docs').delete().neq('id', ''),
      this.supabase.from('operations').delete().gte('id', 0),
      this.supabase.from('error_logs').delete().gte('id', 0),
      this.supabase.from('pau_video_states').delete().neq('video_id', ''),
    ]);

    await Promise.all([
      this.supabase.from('videos').delete().neq('video_id', ''),
      this.supabase.from('favorite_channels').delete().neq('channel_id', ''),
      this.supabase.from('playlists').delete().neq('id', ''),
      this.supabase.from('script_structures').delete().neq('id', ''),
      this.supabase.from('prompt_library').delete().neq('id', ''),
    ]);

    await this.logOperation({
      operationType: 'storage_clear',
      status: 'warning',
      message: 'Todos los registros de las tablas en Supabase fueron eliminados',
      timestamp: Date.now(),
    });
  }

  private storageEstimateCache: { value: StorageEstimateInfo; fetchedAt: number } | null = null;

  async getStorageEstimate(): Promise<StorageEstimateInfo> {
    const now = Date.now();
    if (this.storageEstimateCache && now - this.storageEstimateCache.fetchedAt < 60_000) {
      return this.storageEstimateCache.value;
    }

    try {
      const tableWeights: Array<{ table: string; avgBytes: number }> = [
        { table: 'videos', avgBytes: 1800 },
        { table: 'transcripts', avgBytes: 14000 },
        { table: 'comments', avgBytes: 24000 },
        { table: 'generated_content', avgBytes: 4500 },
        { table: 'prompt_outputs', avgBytes: 16000 },
        { table: 'script_structures', avgBytes: 9000 },
        { table: 'script_workspace_docs', avgBytes: 12000 },
        { table: 'playlists', avgBytes: 2200 },
      ];

      const counts = await Promise.all(
        tableWeights.map(({ table }) =>
          this.supabase
            .from(table)
            .select('*', { count: 'exact', head: true })
            .then((res) => (res.error ? 0 : res.count || 0))
        )
      );

      const usageBytes = tableWeights.reduce(
        (sum, item, idx) => sum + item.avgBytes * (counts[idx] || 0),
        0
      );
      const quotaBytes = 500 * 1024 * 1024; // 500 MB (plan estándar inicial de Supabase)
      const percentageUsed = Number(((usageBytes / quotaBytes) * 100).toFixed(4));

      const result: StorageEstimateInfo = {
        quotaBytes,
        usageBytes,
        percentageUsed,
        quotaFormatted: '500 MB (Supabase)',
        usageFormatted: formatBytes(usageBytes),
      };
      this.storageEstimateCache = { value: result, fetchedAt: now };
      return result;
    } catch {
      return {
        quotaBytes: 0,
        usageBytes: 0,
        percentageUsed: 0,
        quotaFormatted: 'Supabase Cloud',
        usageFormatted: '0 B',
      };
    }
  }
}

let repositoryInstance: IContentRepository | null = null;

export function getContentRepository(): IContentRepository {
  if (!repositoryInstance) {
    repositoryInstance = new SupabaseContentRepository();
  }
  return repositoryInstance;
}
