import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const supabase = createClient(supabaseUrl, supabaseKey);

// Googleログイン処理
export async function signInWithGoogle() {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin,
    },
  });
  if (error) {
    console.error('Googleログイン失敗:', error);
    alert('ログインに失敗しました: ' + error.message);
  }
}

// ログアウト処理
export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) {
    console.error('ログアウト失敗:', error);
    alert('ログアウトに失敗しました: ' + error.message);
  }
}
