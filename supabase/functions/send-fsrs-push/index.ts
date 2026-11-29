// @ts-nocheck
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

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
  if (cronSecret && req.headers.get('x-cron-secret') !== cronSecret) {
    return new Response('Unauthorized', { status: 401 });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey);
  const now = new Date();
  const nowIso = now.toISOString();

  const jstDate = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const todayStr = jstDate.toISOString().slice(0, 10);
  const currentMinutes = jstDate.getUTCHours() * 60 + jstDate.getUTCMinutes();

  const { data: userSettingsList } = await supabase
    .from('user_settings')
    .select('user_id, settings');

  if (!userSettingsList || userSettingsList.length === 0) {
    return Response.json({ sent: 0, debug: ['no user_settings'] });
  }

  let sentCount = 0;
  const debug: any[] = [];

  for (const row of userSettingsList) {
    const s = row.settings || {};
    if (!s.notifyEnabled) {
      debug.push({ user: row.user_id, skip: 'notifyEnabled is false' });
      continue;
    }

    const userId = row.user_id;
    const minDue = s.notifyMinDueCards ?? 5;
    const maxPerDay = s.notifyMaxPerDay ?? 3;
    const autoAccumulate = s.notifyAutoAccumulate ?? true;
    const notifyTimes: string[] = Array.isArray(s.notifyTimes) ? s.notifyTimes : [];

    const { data: subs } = await supabase
      .from('push_subscriptions')
      .select('endpoint, subscription')
      .eq('user_id', userId);

    if (!subs || subs.length === 0) {
      debug.push({ user: userId, skip: 'no push_subscriptions' });
      continue;
    }

    const { data: dueCountData, error: countErr } = await supabase
      .rpc('get_user_due_count', { target_user_id: userId });

    if (countErr) {
      debug.push({ user: userId, countErr: countErr.message });
      continue;
    }

    const dueCount = dueCountData ?? 0;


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

    if (dueCount === 0) {
      if (prevCount > 0) {
        await supabase.from('notification_states').upsert({
          user_id: userId,
          last_notified_due_count: 0,
          daily_scheduled_count: dailyCount,
          last_scheduled_date: todayStr,
          last_triggered_slot: lastSlot,
          updated_at: nowIso,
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
      debug.push({ user: userId, skip: 'dueCount is 0' });
      continue;
    }

    if (dueCount < minDue) {
      debug.push({ user: userId, skip: `dueCount(${dueCount}) < minDue(${minDue})` });
      continue;
    }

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

    const isAccumulateTrigger =
      !isScheduledTrigger && autoAccumulate && dueCount !== prevCount;

    if (!isScheduledTrigger && !isAccumulateTrigger) {
      debug.push({
        user: userId,
        skip: 'trigger condition not met',
        dueCount,
        prevCount,
        autoAccumulate,
      });
      continue;
    }

    const payload = JSON.stringify({
      title: 'Tangoist 復習リマインダー',
      body: `現在 ${dueCount} 枚のカードが復習期日を迎えています。タップしてすぐ開始！`,
      dueCount,
      renotify: isScheduledTrigger,
    });

    let userSent = 0;
    for (const sub of subs) {
      try {
        await webpush.sendNotification(sub.subscription, payload);
        sentCount++;
        userSent++;
      } catch (err: any) {
        console.error('Push failed:', err);
        debug.push({
          user: userId,
          pushError: err?.message || String(err),
          statusCode: err?.statusCode,
          body: err?.body,
        });
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          await supabase
            .from('push_subscriptions')
            .delete()
            .eq('endpoint', sub.endpoint);
        }
      }
    }

    if (userSent > 0) {
      await supabase.from('notification_states').upsert({
        user_id: userId,
        last_notified_due_count: dueCount,
        daily_scheduled_count: isScheduledTrigger ? dailyCount + 1 : dailyCount,
        last_scheduled_date: todayStr,
        last_triggered_slot: isScheduledTrigger ? matchedSlot : lastSlot,
        updated_at: nowIso,
      });
    }
  }

  return Response.json({ sent: sentCount, debug });
});
