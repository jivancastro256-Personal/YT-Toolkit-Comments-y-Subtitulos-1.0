import {
  HomeTopicFreshness,
  HomeTopicMenu,
  HomeTopicMenuItem,
  UserPlaylist,
  YouTubeVideoMetadata,
} from './types';

export const HOME_TOPIC_MENUS_CHANGED_EVENT = 'yt_home_topic_menus_changed';

export function emitHomeTopicMenusChanged(activeMenuId?: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(HOME_TOPIC_MENUS_CHANGED_EVENT, {
        detail: { activeMenuId },
      })
    );
  }
}

export interface FreshnessPresetOption {
  id: HomeTopicFreshness;
  label: string;
  shortLabel: string;
  description: string;
  uploadDate: 'all' | 'today' | 'week' | 'month' | '3months' | '6months' | 'year';
  sortBy: 'relevance' | 'date' | 'viewCount';
  fallbackUploadDate?: '3months' | '6months' | 'all';
}

export const HOME_TOPIC_FRESHNESS_OPTIONS: FreshnessPresetOption[] = [
  {
    id: 'recent_relevant',
    label: 'Lo más relevante y actual (último mes)',
    shortLabel: 'Actual y relevante',
    description: 'Prioriza videos relevantes publicados en los últimos 30 días (amplía a 3 meses si hay pocos).',
    uploadDate: 'month',
    sortBy: 'relevance',
    fallbackUploadDate: '3months',
  },
  {
    id: 'week_popular',
    label: 'Tendencias de la semana (más vistos esta semana)',
    shortLabel: 'Tendencias semana',
    description: 'Videos con más reproducciones publicados en los últimos 7 días.',
    uploadDate: 'week',
    sortBy: 'viewCount',
    fallbackUploadDate: '3months',
  },
  {
    id: 'month_views',
    label: 'Más vistos del mes',
    shortLabel: 'Más vistos (mes)',
    description: 'Ordena por mayor número de visitas dentro del último mes.',
    uploadDate: 'month',
    sortBy: 'viewCount',
    fallbackUploadDate: '3months',
  },
  {
    id: 'newest',
    label: 'Más recientes primero (última semana)',
    shortLabel: 'Más recientes',
    description: 'Últimos videos publicados ordenados del más nuevo al más antiguo.',
    uploadDate: 'week',
    sortBy: 'date',
    fallbackUploadDate: '3months',
  },
  {
    id: 'relevance',
    label: 'Relevancia histórica general (sin límite de fecha)',
    shortLabel: 'Relevancia general',
    description: 'Búsqueda clásica por relevancia sin restricción temporal.',
    uploadDate: 'all',
    sortBy: 'relevance',
  },
];

export function resolveSearchParamsForFreshness(
  freshness?: HomeTopicFreshness
): FreshnessPresetOption {
  return (
    HOME_TOPIC_FRESHNESS_OPTIONS.find((opt) => opt.id === freshness) ||
    HOME_TOPIC_FRESHNESS_OPTIONS[0]
  );
}

export const DEFAULT_HOME_TOPIC_MENUS: HomeTopicMenu[] = [
  {
    id: 'menu-principal',
    name: 'Menú Principal',
    isActive: true,
    autoFillToMin: true,
    minItems: 8,
    defaultFreshness: 'recent_relevant',
    items: [
      {
        id: 'topic-ia',
        label: 'Inteligencia Artificial',
        query: 'inteligencia artificial herramientas agentes novedades',
      },
      {
        id: 'topic-marketing',
        label: 'Marketing Digital',
        query: 'marketing digital estrategias crecimiento negocios',
      },
      {
        id: 'topic-musica',
        label: 'Música',
        query: 'musica instrumental concentracion lofi',
      },
      {
        id: 'topic-programacion',
        label: 'Programación',
        query: 'programacion desarrollo web software moderno',
      },
      {
        id: 'topic-productividad',
        label: 'Productividad',
        query: 'productividad sistemas enfoque habitos',
      },
    ],
    createdAt: 0,
    updatedAt: 0,
  },
];

export function normalizeTopicText(value: string): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s+#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SYNONYM_CLUSTER_LIST: Array<{ key: string; variants: string[] }> = [
  {
    key: 'cluster_marketing',
    variants: [
      'marketing',
      'mercadeo',
      'marketing digital',
      'mercadeo digital',
      'digital marketing',
      'mercadotecnia',
      'growth marketing',
    ],
  },
  {
    key: 'cluster_ia',
    variants: [
      'ia',
      'ai',
      'inteligencia artificial',
      'artificial intelligence',
      'herramientas ia',
      'ai tools',
      'agentes ia',
      'llm',
      'chatgpt',
    ],
  },
  {
    key: 'cluster_musica',
    variants: ['musica', 'music', 'musica instrumental', 'canciones'],
  },
  {
    key: 'cluster_programacion',
    variants: [
      'programacion',
      'programar',
      'desarrollo web',
      'desarrollo software',
      'software',
      'coding',
      'programming',
      'web development',
    ],
  },
  {
    key: 'cluster_productividad',
    variants: ['productividad', 'productivity', 'gestion del tiempo', 'habitos y productividad'],
  },
  {
    key: 'cluster_negocios',
    variants: ['negocios', 'negocio', 'emprendimiento', 'emprender', 'business', 'startups'],
  },
  {
    key: 'cluster_podcast',
    variants: ['podcast', 'podcasts', 'videopodcast', 'video podcast'],
  },
  {
    key: 'cluster_finanzas',
    variants: ['finanzas', 'finanzas personales', 'inversion', 'inversiones', 'educacion financiera'],
  },
  {
    key: 'cluster_diseno',
    variants: ['diseno', 'diseno grafico', 'ux ui', 'ui ux', 'diseno web'],
  },
  {
    key: 'cluster_youtube',
    variants: ['youtube', 'creacion de contenido', 'creadores de contenido', 'video marketing'],
  },
];

const VARIANT_TO_CLUSTER = new Map<string, string>();
for (const cluster of SYNONYM_CLUSTER_LIST) {
  for (const variant of cluster.variants) {
    VARIANT_TO_CLUSTER.set(normalizeTopicText(variant), cluster.key);
  }
}

export function canonicalTopicKey(rawLabel: string): string {
  const norm = normalizeTopicText(rawLabel);
  if (!norm) return '';

  const exactCluster = VARIANT_TO_CLUSTER.get(norm);
  if (exactCluster) return exactCluster;

  // Check singular/plural naive strip (e.g., podcasts -> podcast, negocios -> negocio)
  const singular = norm.endsWith('s') && norm.length > 4 ? norm.slice(0, -1) : norm;
  const singularCluster = VARIANT_TO_CLUSTER.get(singular);
  if (singularCluster) return singularCluster;

  // Check if any synonym phrase appears cleanly inside a composite label (like "Tendencias Marketing Digital")
  for (const [variant, clusterKey] of VARIANT_TO_CLUSTER.entries()) {
    if (variant.length >= 6 && (norm === variant || norm.includes(variant))) {
      return clusterKey;
    }
  }

  return singular;
}

export function areTopicsEquivalent(a: string, b: string): boolean {
  const keyA = canonicalTopicKey(a);
  const keyB = canonicalTopicKey(b);
  if (!keyA || !keyB) return false;
  if (keyA === keyB) return true;

  const normA = normalizeTopicText(a);
  const normB = normalizeTopicText(b);
  if (normA === normB) return true;

  // Evitar repetir variantes obvias (ej. "Marketing" vs "Marketing Digital" o "IA" vs "Inteligencia Artificial")
  if (normA.length >= 5 && normB.length >= 5) {
    const wordsA = new Set(normA.split(' '));
    const wordsB = new Set(normB.split(' '));
    if (wordsA.size === 1 && wordsB.has(normA)) return true;
    if (wordsB.size === 1 && wordsA.has(normB)) return true;
  }

  return false;
}

interface CuratedRecommendationSignal {
  label: string;
  query: string;
  keywords: string[];
}

const RECOMMENDATION_SIGNALS: CuratedRecommendationSignal[] = [
  {
    label: 'Inteligencia Artificial',
    query: 'inteligencia artificial novedades herramientas',
    keywords: ['inteligencia artificial', 'chatgpt', 'gemini', 'claude', 'llm', 'agentes ia', 'openai'],
  },
  {
    label: 'Marketing Digital',
    query: 'marketing digital estrategias embudos crecimiento',
    keywords: ['marketing', 'mercadeo', 'embudo', 'funnel', 'meta ads', 'google ads', 'copywriting', 'seo'],
  },
  {
    label: 'Música',
    query: 'musica instrumental lofi concentracion',
    keywords: ['musica', 'lofi', 'lo-fi', 'beats', 'instrumental', 'concierto', 'playlist musical', 'jazz'],
  },
  {
    label: 'Programación',
    query: 'programacion desarrollo web software moderno',
    keywords: ['programacion', 'javascript', 'typescript', 'python', 'react', 'nextjs', 'codigo', 'software', 'api'],
  },
  {
    label: 'Productividad',
    query: 'productividad sistemas gestion tiempo enfoque',
    keywords: ['productividad', 'habitos', 'notion', 'enfoque', 'gestion del tiempo', 'segundo cerebro'],
  },
  {
    label: 'Emprendimiento',
    query: 'emprendimiento negocios digitales rentabilidad',
    keywords: ['emprendimiento', 'negocios', 'monetizacion', 'modelo de negocio', 'ventas', 'startup'],
  },
  {
    label: 'Creadores de YouTube',
    query: 'crecer en youtube guiones retencion miniaturas',
    keywords: ['miniatura', 'retencion', 'guion', 'crecer en youtube', 'algoritmo youtube', 'edicion de video'],
  },
  {
    label: 'Finanzas Personales',
    query: 'finanzas personales inversion ahorro inteligente',
    keywords: ['finanzas', 'inversiones', 'bolsa', 'ingresos pasivos', 'presupuesto', 'ahorro'],
  },
  {
    label: 'Diseño UX/UI',
    query: 'diseno ui ux figma interfaces modernas',
    keywords: ['figma', 'ux', 'ui', 'diseno grafico', 'branding', 'tipografia'],
  },
  {
    label: 'Podcasts',
    query: 'podcast tecnologia negocios entrevistas destacadas',
    keywords: ['podcast', 'podcasts', 'videopodcast'],
  },
  {
    label: 'Automatización',
    query: 'automatizacion flujos n8n make productividad',
    keywords: ['automatizacion', 'n8n', 'make', 'zapier', 'workflows', 'no-code'],
  },
  {
    label: 'Ciencia y Tecnología',
    query: 'avances ciencia tecnologia actualidad',
    keywords: ['ciencia', 'tecnologia', 'innovacion', 'hardware', 'robotica', 'espacio'],
  },
];

const FALLBACK_STARTER_TOPICS: Array<{ label: string; query: string }> = [
  { label: 'Inteligencia Artificial', query: 'inteligencia artificial herramientas novedades' },
  { label: 'Marketing Digital', query: 'marketing digital estrategias actuales' },
  { label: 'Música', query: 'musica instrumental concentracion lofi' },
  { label: 'Programación', query: 'programacion desarrollo web moderno' },
  { label: 'Productividad', query: 'productividad habitos sistemas' },
  { label: 'Emprendimiento', query: 'negocios digitales emprendimiento estrategias' },
  { label: 'Creadores de YouTube', query: 'youtube guiones retencion estrategia' },
  { label: 'Automatización', query: 'automatizacion flujos herramientas actuales' },
  { label: 'Finanzas Personales', query: 'finanzas personales educacion financiera' },
  { label: 'Ciencia y Tecnología', query: 'tecnologia innovacion actualidad' },
];

const GENERIC_IGNORED_TAGS = new Set([
  'youtube',
  'video',
  'videos',
  'short',
  'shorts',
  'tutorial',
  'tutoriales',
  'espanol',
  'español',
  'gratis',
  '2023',
  '2024',
  '2025',
  '2026',
  'oficial',
  'official',
  'hd',
  '4k',
  'live',
  'en vivo',
  'nuevo',
  'new',
  'favoritos',
  'lista',
  'lista de reproduccion',
  'mis videos',
  'general',
]);

export interface TopicRecommendationCandidate {
  label: string;
  query: string;
  score: number;
  reason: string;
}

export function getRecommendedTopicSuggestions({
  savedVideos,
  playlists,
  existingItems = [],
  limit = 12,
}: {
  savedVideos: YouTubeVideoMetadata[];
  playlists: UserPlaylist[];
  existingItems?: HomeTopicMenuItem[];
  limit?: number;
}): TopicRecommendationCandidate[] {
  const candidates = new Map<string, TopicRecommendationCandidate>();

  const addCandidate = (label: string, query: string, weight: number, reason: string) => {
    const cleanLabel = label.trim().replace(/\s+/g, ' ');
    if (cleanLabel.length < 2 || cleanLabel.length > 32) return;
    const norm = normalizeTopicText(cleanLabel);
    if (!norm || GENERIC_IGNORED_TAGS.has(norm) || /^\d+$/.test(norm)) return;

    // Verificar que no choque/duplique con los temas fijos ya configurados en el menú
    if (existingItems.some((item) => areTopicsEquivalent(item.label, cleanLabel))) {
      return;
    }

    const clusterKey = canonicalTopicKey(cleanLabel);
    const existing = candidates.get(clusterKey);
    if (existing) {
      existing.score += weight;
      return;
    }

    // Buscar si ya existe algún candidato equivalente con otra etiqueta
    for (const [, prev] of candidates.entries()) {
      if (areTopicsEquivalent(prev.label, cleanLabel)) {
        prev.score += weight;
        return;
      }
    }

    candidates.set(clusterKey, {
      label: cleanLabel,
      query: query.trim() || cleanLabel,
      score: weight,
      reason,
    });
  };

  // 1. Señales de listas de reproducción del usuario (títulos de playlists + items)
  for (const pl of playlists) {
    const plName = (pl.name || '').trim();
    const plNorm = normalizeTopicText(plName);
    if (
      plName.length >= 3 &&
      plName.length <= 28 &&
      !GENERIC_IGNORED_TAGS.has(plNorm) &&
      !plNorm.includes('reproduccion')
    ) {
      const formattedName = plName.charAt(0).toUpperCase() + plName.slice(1);
      addCandidate(formattedName, formattedName, 14, `De tu lista "${pl.name}"`);
    }

    const plText = normalizeTopicText(
      [pl.name, pl.description, ...(pl.items || []).map((it) => it.title)].join(' ')
    );
    for (const sig of RECOMMENDATION_SIGNALS) {
      if (sig.keywords.some((kw) => plText.includes(normalizeTopicText(kw)))) {
        addCandidate(sig.label, sig.query, 8, `Relacionado con tu lista "${pl.name}"`);
      }
    }
  }

  // 2. Señales de videos guardados, favoritos e historial reciente
  const recentVideos = [...savedVideos]
    .sort((a, b) => {
      const favDiff = Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite));
      if (favDiff !== 0) return favDiff;
      return (b.createdAt || 0) - (a.createdAt || 0);
    })
    .slice(0, 60);

  for (let i = 0; i < recentVideos.length; i++) {
    const video = recentVideos[i];
    const recencyBoost = i < 12 ? 1.5 : 1;
    const favBoost = video.isFavorite ? 2.2 : 1;
    const weightBase = 5 * recencyBoost * favBoost;
    const reasonLabel = video.isFavorite
      ? 'Basado en tus videos favoritos'
      : 'Basado en tu historial reciente';

    const haystack = normalizeTopicText(
      [video.title, (video.tags || []).join(' '), video.description?.slice(0, 240) || ''].join(' ')
    );

    for (const sig of RECOMMENDATION_SIGNALS) {
      if (sig.keywords.some((kw) => haystack.includes(normalizeTopicText(kw)))) {
        addCandidate(sig.label, sig.query, weightBase, reasonLabel);
      }
    }

    if (Array.isArray(video.tags)) {
      for (const rawTag of video.tags.slice(0, 4)) {
        const cleanTag = rawTag.trim();
        if (
          cleanTag.length >= 3 &&
          cleanTag.length <= 24 &&
          !cleanTag.includes('#') &&
          !cleanTag.includes('http')
        ) {
          const prettyTag = cleanTag.charAt(0).toUpperCase() + cleanTag.slice(1);
          addCandidate(prettyTag, prettyTag, 3 * favBoost, reasonLabel);
        }
      }
    }
  }

  // Ordenar por relevancia personal primero
  const sorted = Array.from(candidates.values()).sort((a, b) => b.score - a.score);

  // 3. Completar con temas base equilibrados solo si el historial aún no alcanza el límite
  if (sorted.length < limit) {
    for (const fallback of FALLBACK_STARTER_TOPICS) {
      if (sorted.length >= limit) break;
      const alreadyInManual = existingItems.some((item) =>
        areTopicsEquivalent(item.label, fallback.label)
      );
      const alreadyInSorted = sorted.some((item) =>
        areTopicsEquivalent(item.label, fallback.label)
      );
      if (!alreadyInManual && !alreadyInSorted) {
        sorted.push({
          label: fallback.label,
          query: fallback.query,
          score: 1,
          reason: 'Tema sugerido por defecto',
        });
      }
    }
  }

  return sorted.slice(0, limit);
}

export interface ResolvedHomeTopicChip {
  id: string;
  label: string;
  query: string;
  freshness: HomeTopicFreshness;
  source: 'manual' | 'auto';
  reason?: string;
}

export function resolveHomeTopicChips({
  menu,
  savedVideos,
  playlists,
}: {
  menu: HomeTopicMenu;
  savedVideos: YouTubeVideoMetadata[];
  playlists: UserPlaylist[];
}): ResolvedHomeTopicChip[] {
  const result: ResolvedHomeTopicChip[] = [];

  for (const item of menu.items || []) {
    const cleanLabel = (item.label || '').trim();
    if (!cleanLabel) continue;
    result.push({
      id: item.id,
      label: cleanLabel,
      query: (item.query || cleanLabel).trim(),
      freshness: item.freshness || menu.defaultFreshness || 'recent_relevant',
      source: 'manual',
    });
  }

  const minTarget = Math.max(1, menu.minItems || 8);
  if (menu.autoFillToMin && result.length < minTarget) {
    const needed = minTarget - result.length;
    const suggestions = getRecommendedTopicSuggestions({
      savedVideos,
      playlists,
      existingItems: menu.items || [],
      limit: needed + 4,
    });

    for (const sug of suggestions) {
      if (result.length >= minTarget) break;
      if (result.some((existing) => areTopicsEquivalent(existing.label, sug.label))) {
        continue;
      }
      result.push({
        id: `auto-${canonicalTopicKey(sug.label)}`,
        label: sug.label,
        query: sug.query,
        freshness: menu.defaultFreshness || 'recent_relevant',
        source: 'auto',
        reason: sug.reason,
      });
    }
  }

  return result;
}
