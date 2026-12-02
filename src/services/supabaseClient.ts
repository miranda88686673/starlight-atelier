import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://vnphadzlbgreythjuvni.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_v3q80ResoYkmFxXGAkWNjA_utt5XezJ';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

export async function clearPreviousSupabaseSession(): Promise<void> {
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    // Silencioso
  }
}

export async function upsertSupabaseProfile(user: {
  id: string;
  email?: string;
  username?: string;
  displayName?: string;
  avatarGender?: string;
  online?: boolean;
}): Promise<void> {
  try {
    const payload = {
      id: user.id,
      email: user.email ?? '',
      username: user.username ?? 'Jogador',
      display_name: user.displayName ?? user.username ?? 'Jogador',
      avatar_gender: user.avatarGender ?? 'feminino',
      online: true,
      updated_at: new Date().toISOString(),
    };
    await supabase.from('profiles').upsert(payload, { onConflict: 'id' });
  } catch (err) {
    console.warn('[Supabase] Falha ao fazer upsert do profile:', err);
  }
}

export async function setSupabaseUserOffline(userId?: string): Promise<void> {
  if (!userId) return;
  try {
    await supabase
      .from('profiles')
      .update({ online: false, updated_at: new Date().toISOString() })
      .eq('id', userId);
  } catch {
    // Silencioso
  }
}
