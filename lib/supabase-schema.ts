/**
 * Esquema SQL preparado para ejecutar directamente en el Editor SQL de Supabase.
 * Incluye tablas tipadas, índices de rendimiento y políticas de seguridad RLS.
 */
export const SUPABASE_SCHEMA_SQL = `-- ==============================================================
-- YOUTUBE CONTENT TOOLKIT — ESQUEMA COMPLETO PARA SUPABASE
-- ==============================================================

-- 1. Habilitar extensión para UUIDs
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. TABLA: videos (Historial de videos analizados)
CREATE TABLE IF NOT EXISTS public.videos (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    video_id VARCHAR(11) NOT NULL,
    url TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    channel_title TEXT,
    channel_url TEXT,
    published_at TIMESTAMPTZ,
    duration_seconds INTEGER DEFAULT 0,
    duration TEXT,
    view_count BIGINT DEFAULT 0,
    like_count BIGINT DEFAULT 0,
    comment_count BIGINT DEFAULT 0,
    tags TEXT[] DEFAULT ARRAY[]::TEXT[],
    thumbnails JSONB NOT NULL,
    is_live BOOLEAN DEFAULT FALSE,
    is_short BOOLEAN DEFAULT FALSE,
    is_favorite BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT unique_user_video UNIQUE (user_id, video_id)
);

-- Índices para búsqueda rápida
CREATE INDEX IF NOT EXISTS idx_videos_user_id ON public.videos(user_id);
CREATE INDEX IF NOT EXISTS idx_videos_video_id ON public.videos(video_id);
CREATE INDEX IF NOT EXISTS idx_videos_created_at ON public.videos(created_at DESC);

-- 3. TABLA: transcripts (Transcripciones y marcas de tiempo)
CREATE TABLE IF NOT EXISTS public.transcripts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    video_id VARCHAR(11) NOT NULL,
    language VARCHAR(10) DEFAULT 'es',
    language_name TEXT,
    is_auto_generated BOOLEAN DEFAULT FALSE,
    segments JSONB NOT NULL,
    full_text TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT unique_user_video_transcript UNIQUE (user_id, video_id)
);

CREATE INDEX IF NOT EXISTS idx_transcripts_user_video ON public.transcripts(user_id, video_id);

-- 4. TABLA: generated_content (Borradores y piezas creadas con IA)
CREATE TABLE IF NOT EXISTS public.generated_content (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    video_id VARCHAR(11) NOT NULL,
    video_title TEXT NOT NULL,
    type VARCHAR(50) NOT NULL, -- 'shorts_script', 'twitter_thread', 'linkedin_post', 'newsletter_summary'
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    model_used VARCHAR(50) DEFAULT 'gemini-3.8-flash',
    is_saved BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_generated_content_user_id ON public.generated_content(user_id);
CREATE INDEX IF NOT EXISTS idx_generated_content_video_id ON public.generated_content(video_id);

-- 5. TABLA: favorite_channels (Canales guardados en favoritos)
CREATE TABLE IF NOT EXISTS public.favorite_channels (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    channel_id VARCHAR(64) NOT NULL,
    title TEXT NOT NULL,
    handle TEXT,
    avatar_url TEXT,
    subscriber_count TEXT,
    added_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT unique_user_fav_channel UNIQUE (user_id, channel_id)
);

-- 6. TABLA: playlists (Listas de reproducción del usuario)
CREATE TABLE IF NOT EXISTS public.playlists (
    id TEXT PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    color VARCHAR(20) DEFAULT '#2848F0',
    items JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 7. TABLA: prompt_library (Biblioteca unificada de prompts: PAU, Script Intelligence, etc.)
CREATE TABLE IF NOT EXISTS public.prompt_library (
    id TEXT PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    prompt_group TEXT NOT NULL,
    description TEXT,
    prompt_text TEXT NOT NULL,
    version VARCHAR(20),
    script_prompt_id VARCHAR(80),
    script_code VARCHAR(40),
    script_file_name VARCHAR(120),
    is_built_in BOOLEAN DEFAULT FALSE,
    is_customized BOOLEAN DEFAULT FALSE,
    supported_variables TEXT[] DEFAULT ARRAY[]::TEXT[],
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_prompt_library_group ON public.prompt_library(user_id, prompt_group);

-- 8. TABLA: prompt_outputs (Salidas guardadas del Detector PAU y análisis)
CREATE TABLE IF NOT EXISTS public.prompt_outputs (
    id TEXT PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    prompt_id TEXT NOT NULL,
    prompt_name TEXT NOT NULL,
    prompt_version VARCHAR(20),
    video_id VARCHAR(11) NOT NULL,
    video_title TEXT NOT NULL,
    model_used VARCHAR(80),
    comments_count INTEGER DEFAULT 0,
    result JSONB NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 9. TABLA: script_structures (Fichas de Estructura de Script Intelligence)
CREATE TABLE IF NOT EXISTS public.script_structures (
    id TEXT PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    source_title_or_url TEXT,
    status VARCHAR(20) DEFAULT 'draft',
    version_number INTEGER DEFAULT 1,
    version_label VARCHAR(20) DEFAULT 'v1.0',
    tags TEXT[] DEFAULT ARRAY[]::TEXT[],
    structure_sheet_markdown TEXT NOT NULL,
    analysis_tabs JSONB NOT NULL,
    raw_markdown_response TEXT,
    provider_used VARCHAR(40),
    model_used VARCHAR(80),
    revision_history JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 10. TABLA: script_workspace_docs (Documentos de Fase 2 Formatter/Refiner/Persuader/Avatar y Fase 3)
CREATE TABLE IF NOT EXISTS public.script_workspace_docs (
    id TEXT PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    phase VARCHAR(20) NOT NULL,
    title TEXT NOT NULL,
    source_text TEXT NOT NULL,
    primary_output TEXT NOT NULL,
    secondary_output TEXT,
    control_notes TEXT,
    structure_id TEXT,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_script_docs_phase ON public.script_workspace_docs(user_id, phase);

-- 11. TABLA: error_logs (Registro persistente de errores de la aplicación)
CREATE TABLE IF NOT EXISTS public.error_logs (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    error_number INTEGER NOT NULL,
    error_code VARCHAR(40) NOT NULL,
    source TEXT NOT NULL,
    message TEXT NOT NULL,
    details TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==============================================================
-- POLÍTICAS DE SEGURIDAD (ROW LEVEL SECURITY - RLS)
-- ==============================================================

ALTER TABLE public.videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transcripts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generated_content ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.favorite_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.playlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prompt_library ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prompt_outputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.script_structures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.script_workspace_docs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.error_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Acceso por usuario en videos" ON public.videos FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Acceso por usuario en transcripts" ON public.transcripts FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Acceso por usuario en generated_content" ON public.generated_content FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Acceso por usuario en favorite_channels" ON public.favorite_channels FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Acceso por usuario en playlists" ON public.playlists FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Acceso por usuario en prompt_library" ON public.prompt_library FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Acceso por usuario en prompt_outputs" ON public.prompt_outputs FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Acceso por usuario en script_structures" ON public.script_structures FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Acceso por usuario en script_workspace_docs" ON public.script_workspace_docs FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Acceso por usuario en error_logs" ON public.error_logs FOR ALL USING (auth.uid() = user_id);
`;
