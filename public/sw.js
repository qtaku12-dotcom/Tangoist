const NOTIFICATION_TAG = 'tangoist-fsrs-due';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Web Push 受信時（1つの通知を上書き更新）
self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { title: 'Tangoist', body: event.data.text() };
  }

  const dueCount = payload.dueCount || 0;

  // 復習待ちが0枚になった場合は残っている通知を消す
  if (dueCount <= 0 && payload.clearIfZero) {
    event.waitUntil(
      self.registration.getNotifications({ tag: NOTIFICATION_TAG }).then((list) => {
        list.forEach((n) => n.close());
      })
    );
    return;
  }

  const title = payload.title || 'Tangoist 復習リマインダー';
  const options = {
    body: payload.body || `復習待ちが ${dueCount} 枚溜まっています`,
    icon: '/icon.png',
    badge: '/icon.png',
    tag: NOTIFICATION_TAG, // 同じタグで1つの通知に集約・上書き
    renotify: Boolean(payload.renotify), // 指定時刻のみ音を鳴らし、自動カウント更新時はサイレントにする
    data: {
      url: '/?study=fsrs',
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

// push イベント内の showNotification の直前または直後に追加
if ('setAppBadge' in self.navigator) {
  if (dueCount > 0) {
    self.navigator.setAppBadge(dueCount).catch(() => {});
  } else {
    self.navigator.clearAppBadge().catch(() => {});
  }
}


// 通知タップ時：瞬時にフラッシュカード（FSRS）画面を開く
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/?study=fsrs';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        // すでに開いているTangoistのウィンドウがあればフォーカスしてメッセージを送信
        for (const client of clientList) {
          if ('focus' in client) {
            client.postMessage({ type: 'OPEN_FSRS_STUDY' });
            return client.focus();
          }
        }
        // 開いていなければ新しく開く
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
  );
});
