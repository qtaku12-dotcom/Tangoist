import { supabase } from './supabase';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

// Service Workerの登録（アプリ起動時に呼ぶ）
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch (err) {
    console.error('Service Worker 登録エラー:', err);
    return null;
  }
}

// Push通知の許可取得＆Supabaseへの購読情報保存
export async function subscribePushNotification(userId: string): Promise<void> {
  if (!('Notification' in window) || !('PushManager' in window)) {
    throw new Error('この端末・ブラウザはプッシュ通知に対応していません（ホーム画面に追加してお試しください）');
  }

  const vapidPublicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY;
  if (!vapidPublicKey) {
    throw new Error('環境変数 VITE_VAPID_PUBLIC_KEY が設定されていません');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('通知の権限が許可されませんでした。端末の設定から通知をオンにしてください');
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();

  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
  }

  const subJson = subscription.toJSON();
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint: subJson.endpoint,
      subscription: subJson,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'endpoint' }
  );

  if (error) {
    throw new Error('購読情報の保存に失敗しました: ' + error.message);
  }
}

// 購読解除
export async function unsubscribePushNotification(userId: string): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    const endpoint = subscription.endpoint;
    await subscription.unsubscribe();
    await supabase
      .from('push_subscriptions')
      .delete()
      .eq('user_id', userId)
      .eq('endpoint', endpoint);
  }
}

// スマホの通知欄に残っている通知を確実に消す
export async function clearActiveDueNotifications(): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.ready;

    // 1. SWスレッド側に直接消去させる（モバイルPWAで最も確実）
    if (registration.active) {
      registration.active.postMessage({ type: 'CLEAR_NOTIFICATIONS' });
    } else if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_NOTIFICATIONS' });
    }

    // 2. フォールバックとしてメインスレッドからも全通知を取得して閉じる
    const notifications = await registration.getNotifications();
    notifications.forEach((n) => n.close());
  } catch {
    // 無視
  }
}

// アプリアイコンのバッジを現在の復習待ち枚数と同期する（0枚のときだけ消す）
export async function syncAppBadge(dueCount: number): Promise<void> {
  if (typeof navigator === 'undefined') return;
  try {
    if (dueCount > 0 && 'setAppBadge' in navigator) {
      await (navigator as any).setAppBadge(dueCount);
    } else if (dueCount <= 0 && 'clearAppBadge' in navigator) {
      await (navigator as any).clearAppBadge();
    }
  } catch {

  }
}
