import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const RAW_SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  'https://mkxqxkqyymvprfnvhgqy.supabase.co/rest/v1/';

// @supabase/supabase-js agrega "/rest/v1" internamente, por lo que normalizamos la URL base del proyecto.
export const SUPABASE_URL = RAW_SUPABASE_URL
  .replace(/\/rest\/v1\/?$/i, '')
  .replace(/\/+$/, '');

export const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'sb_publishable_FEn4RxKMsQgqtCPYUJB2rQ_c7hN_caZ';

let supabaseInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (!supabaseInstance) {
    supabaseInstance = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }
  return supabaseInstance;
}
