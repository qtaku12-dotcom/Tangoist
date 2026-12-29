import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const supabase = createClient(supabaseUrl, supabaseKey);

/**
 * 1,000件超のテーブルデータをページネーションで全件取得する汎用ヘルパー
 */
export async function fetchAllPages<T = any>(
  table: string,
  options: {
    select?: string;
    orderBy?: { column: string; ascending?: boolean }[];
    pageSize?: number;
  } = {}
): Promise<T[]> {
  const { select = '*', orderBy = [], pageSize = 1000 } = options;
  let allRows: T[] = [];
  let from = 0;

  while (true) {
    let query = supabase.from(table).select(select);
    for (const order of orderBy) {
      query = query.order(order.column, { ascending: order.ascending ?? true });
    }
    const { data, error } = await query.range(from, from + pageSize - 1);

    if (error) throw error;
    if (!data || data.length === 0) break;

    allRows = allRows.concat(data as T[]);
    if (data.length < pageSize) break;
    from += pageSize;
  }

  return allRows;
}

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

