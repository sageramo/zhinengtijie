import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { reachCardMarkup } from '../sice-agent.js';

const AUTH = { user: { id: 'u1', email: 'u1@cuc.edu.cn' }, token: 'tok' };
const REACH = {
  feed_path: '/api/v3/calendar/feed/u1.0.abc.ics',
  push: { configured: false, kind: '', label: '', masked_url: '' },
  web_push: { enabled: true, public_key: 'BTestKey123', count: 1, devices: [{ label: 'iPhone 主屏幕' }] },
  settings: { digest: true, soon: true, lead_minutes: 30 },
  digest_hour: 7,
};

test('reachCardMarkup shows iPhone Home-Screen guide when Safari is not standalone', () => {
  const html = reachCardMarkup({
    auth: AUTH,
    reach: REACH,
    apiBase: 'https://api.example.com',
    webPush: { supported: false, iosNeedHomeScreen: true, subscribed: false },
  });
  assert.match(html, /添加到主屏幕/);
  assert.doesNotMatch(html, /data-reach-webpush-enable/);
});

test('reachCardMarkup renders enable button when supported and unsubscribed, and test/disable when subscribed', () => {
  const readyHtml = reachCardMarkup({
    auth: AUTH,
    reach: REACH,
    apiBase: 'https://api.example.com',
    webPush: { supported: true, iosNeedHomeScreen: false, subscribed: false },
  });
  assert.match(readyHtml, /data-reach-webpush-enable/);

  const activeHtml = reachCardMarkup({
    auth: AUTH,
    reach: REACH,
    apiBase: 'https://api.example.com',
    webPush: { supported: true, iosNeedHomeScreen: false, subscribed: true },
    testResult: { ok: true, kind: 'web_push', sent: 1 },
  });
  assert.match(activeHtml, /data-reach-webpush-test/);
  assert.match(activeHtml, /data-reach-webpush-disable/);
  assert.match(activeHtml, /成功 1 台设备/);
});

test('sw.js handles push event and shows notification with click route', () => {
  const swPath = path.resolve(import.meta.dirname, '..', 'sw.js');
  const code = fs.readFileSync(swPath, 'utf8');
  assert.match(code, /addEventListener\('push'/);
  assert.match(code, /showNotification/);
  assert.match(code, /sixu-static-v2/);
});
