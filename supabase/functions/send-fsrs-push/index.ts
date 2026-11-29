// @ts-nocheck
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;


const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY')!;
const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY')!;
const cronSecret = Deno.env.get('CRON_SECRET') || '';

webpush.setVapidDetails(
  'mailto:noreply@example.com',
  vapidPublicKey,
  vapidPrivateKey
);

Deno.serve(async (req) => {
  // Cronからの呼び出し認証チェック（任意）
  if (cronSecret && req.headers.get('x-cron-secret') !== cronSecret) {
    return new Response('Unauthorized', { status: 401 });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey);
  const now = new Date();

  // 日本時間 (JST) の日付と時刻を取得
  const jstDate = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const todayStr = jstDate.toISOString().slice(0, 10); // YYYY-MM-DD
  const currentMinutes = jstDate.getUTCHours() * 60 + jstDate.getUTCMinutes();

  // 1. 通知設定が有効なユーザーを取得
  const { data: userSettingsList } = await supabase
    .from('user_settings')
    .select('user_id, settings');

  if (!userSettingsList || userSettingsList.length === 0) {
    return Response.json({ sent: 0 });
  }

  let sentCount = 0;

  for (const row of userSettingsList) {
    const s = row.settings || {};
    if (!s.notifyEnabled) continue;

    const userId = row.user_id;
    const minDue = s.notifyMinDueCards ?? 5;
    const maxPerDay = s.notifyMaxPerDay ?? 3;
    const autoAccumulate = s.notifyAutoAccumulate ?? true;
    const notifyTimes: string[] = Array.isArray(s.notifyTimes) ? s.notifyTimes : [];

    // 購読デバイスがあるか確認
    const { data: subs } = await supabase
      .from('push_subscriptions')
      .select('endpoint, subscription')
      .eq('user_id', userId);

    if (!subs || subs.length === 0) continue;

    // 2. このユーザーのFSRS復習期日カード枚数をカウント（State.New = 0 以外で due <= now）
    const { data: cards } = await supabase
      .from('cards')
      .select('fsrs')
      .eq('user_id', userId);

    const dueCount = (cards || []).filter((c: any) => {
      const state = c.fsrs?.state ?? 0;
      const due = c.fsrs?.due ? new Date(c.fsrs.due) : null;
      return state !== 0 && due && due.getTime() <= now.getTime();
    }).length;

    // 現在の通知状態を取得
    const { data: stateRow } = await supabase
      .from('notification_states')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    const prevCount = stateRow?.last_notified_due_count ?? 0;
    const dailyCount =
      stateRow?.last_scheduled_date === todayStr
        ? stateRow.daily_scheduled_count
        : 0;
    const lastSlot = stateRow?.last_triggered_slot ?? '';

    // 復習が完了して0枚になっていたら状態をリセットし、スマホ側の残存通知も消去
    if (dueCount === 0) {
      if (prevCount > 0) {
        await supabase.from('notification_states').upsert({
          user_id: userId,
          last_notified_due_count: 0,
          daily_scheduled_count: dailyCount,
          last_scheduled_date: todayStr,
          last_triggered_slot: lastSlot,
          updated_at: now.toISOString(),
        });
        for (const sub of subs) {
          await webpush
            .sendNotification(
              sub.subscription,
              JSON.stringify({ dueCount: 0, clearIfZero: true })
            )
            .catch(() => {});
        }
      }
      continue;
    }

    if (dueCount < minDue) continue;

    // 3. 指定時刻枠（前後7分以内）に該当するか判定
    let matchedSlot = '';
    for (const timeStr of notifyTimes) {
      const [hh, mm] = timeStr.split(':').map(Number);
      const targetMinutes = hh * 60 + mm;
      if (Math.abs(currentMinutes - targetMinutes) <= 7) {
        matchedSlot = `${todayStr} ${timeStr}`;
        break;
      }
    }

    const isScheduledTrigger =
      matchedSlot !== '' &&
      matchedSlot !== lastSlot &&
      dailyCount < maxPerDay;

    // 自動蓄積トリガー（前回送った枚数から変化した時のみ静かに上書き）
    const isAccumulateTrigger =
      !isScheduledTrigger && autoAccumulate && dueCount !== prevCount;

    if (!isScheduledTrigger && !isAccumulateTrigger) continue;

    const payload = JSON.stringify({
      title: 'Tangoist 復習リマインダー',
      body: `現在 ${dueCount} 枚のカードが復習期日を迎えています。タップしてすぐ開始！`,
      dueCount,
      renotify: isScheduledTrigger, // 定時リマインドのみ音を鳴らし、自動加算時は静かに数値更新
    });

    // 4. 全登録端末（Android等）へWeb Push送信
    for (const sub of subs) {
      try {
        await webpush.sendNotification(sub.subscription, payload);
        sentCount++;
      } catch (err: any) {
        // 無効になった購読エンドポイントは自動削除
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          await supabase
            .from('push_subscriptions')
            .delete()
            .eq('endpoint', sub.endpoint);
        }
      }
    }

    // 5. 送信状態を更新
    await supabase.from('notification_states').upsert({
      user_id: userId,
      last_notified_due_count: dueCount,
      daily_scheduled_count: isScheduledTrigger ? dailyCount + 1 : dailyCount,
      last_scheduled_date: todayStr,
      last_triggered_slot: isScheduledTrigger ? matchedSlot : lastSlot,
      updated_at: now.toISOString(),
    });
  }

  return Response.json({ sent: sentCount });
});
