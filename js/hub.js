// Inkvoy Official Website Hub — Live Announcements & Direct APK Update Sync

export const CURRENT_APP_VERSION = '1.2.5';
export const CURRENT_VERSION_CODE = 55;
export const DEFAULT_HUB_URL = 'http://59.110.5.166';

const KEY_URL = 'inkvoy.hub.url';
const KEY_DISMISSED = 'inkvoy.hub.dismissed';
const KEY_CACHE = 'inkvoy.hub.cache';

export function normalizeHubUrl(raw) {
  let u = String(raw || '').trim();
  if (!u) return DEFAULT_HUB_URL;
  if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
  return u.replace(/\/+$/, '');
}

export function getHubUrl() {
  try {
    return normalizeHubUrl(localStorage.getItem(KEY_URL) || DEFAULT_HUB_URL);
  } catch {
    return DEFAULT_HUB_URL;
  }
}

export function setHubUrl(raw) {
  const clean = normalizeHubUrl(raw);
  try { localStorage.setItem(KEY_URL, clean); } catch {}
  return clean;
}

export function getDismissedIds() {
  try {
    const arr = JSON.parse(localStorage.getItem(KEY_DISMISSED) || '[]');
    return Array.isArray(arr) ? arr.map(String) : [];
  } catch {
    return [];
  }
}

export function dismissAnnouncement(id) {
  if (!id) return;
  const set = new Set(getDismissedIds());
  set.add(String(id));
  try { localStorage.setItem(KEY_DISMISSED, JSON.stringify([...set].slice(-80))); } catch {}
}

export function clearDismissedAnnouncements() {
  try { localStorage.removeItem(KEY_DISMISSED); } catch {}
}

export function getCachedHubData() {
  try {
    const raw = localStorage.getItem(KEY_CACHE);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveCachedHubData(data) {
  try { localStorage.setItem(KEY_CACHE, JSON.stringify(data)); } catch {}
}

async function fetchJsonSmart(url, nativeFetch) {
  // Prefer native Java HttpURLConnection bridge (zero CORS & zero Mixed-Content blocks in WebView)
  if (typeof nativeFetch === 'function') {
    try {
      const r = await nativeFetch(url);
      if (r && r.ok && typeof r.body === 'string') {
        return JSON.parse(r.body);
      }
      if (r && r.status) {
        throw new Error(`HTTP ${r.status}`);
      }
    } catch (nativeErr) {
      // Fall through to browser fetch only if native operation is unavailable
      if (nativeErr && /HTTP \d+/.test(String(nativeErr.message || ''))) throw nativeErr;
    }
  }
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 7000) : null;
  try {
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: ctrl ? ctrl.signal : undefined,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function resolveHubAssetUrl(baseUrl, pathOrUrl) {
  const s = String(pathOrUrl || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return `${normalizeHubUrl(baseUrl)}/${s.replace(/^\/+/, '')}`;
}

export function getActiveAnnouncement(announcements) {
  if (!Array.isArray(announcements) || !announcements.length) return null;
  const dismissed = new Set(getDismissedIds());
  const candidates = announcements.filter(a => a && a.id && a.active !== false && !dismissed.has(String(a.id)));
  if (!candidates.length) return null;
  candidates.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
  return candidates[0];
}

export async function syncHub({ url, nativeFetch } = {}) {
  const baseUrl = url ? setHubUrl(url) : getHubUrl();
  const stamp = Date.now();
  const result = {
    ok: false,
    siteUrl: baseUrl,
    syncedAt: stamp,
    announcements: [],
    latestVersion: null,
    hasUpdate: false,
    error: '',
  };

  try {
    const [annRes, verRes] = await Promise.allSettled([
      fetchJsonSmart(`${baseUrl}/api/announcement.json?t=${stamp}`, nativeFetch),
      fetchJsonSmart(`${baseUrl}/api/version.json?t=${stamp}`, nativeFetch),
    ]);

    let anySuccess = false;
    if (annRes.status === 'fulfilled' && annRes.value) {
      anySuccess = true;
      const list = Array.isArray(annRes.value)
        ? annRes.value
        : Array.isArray(annRes.value.announcements)
          ? annRes.value.announcements
          : [];
      result.announcements = list.filter(x => x && typeof x === 'object');
    }

    if (verRes.status === 'fulfilled' && verRes.value && typeof verRes.value === 'object') {
      anySuccess = true;
      const v = verRes.value;
      const remoteCode = Number(v.versionCode || 0);
      result.latestVersion = {
        version: String(v.version || ''),
        versionCode: remoteCode,
        releasedAt: String(v.releasedAt || ''),
        notes: String(v.notes || ''),
        changelog: Array.isArray(v.changelog) ? v.changelog.map(String) : [],
        apkUrl: resolveHubAssetUrl(baseUrl, v.apkUrl || '/downloads/inkvoy-latest.apk'),
        sourceUrl: resolveHubAssetUrl(baseUrl, v.sourceUrl || ''),
        githubUrl: String(v.githubUrl || 'https://github.com/Wyun09/inkvoy/releases'),
      };
      result.hasUpdate = remoteCode > CURRENT_VERSION_CODE;
    }

    if (!anySuccess) {
      const reason = (annRes.status === 'rejected' && annRes.reason?.message) ||
        (verRes.status === 'rejected' && verRes.reason?.message) ||
        '无法连接到官网服务器';
      result.error = reason;
    } else {
      result.ok = true;
      saveCachedHubData(result);
    }
  } catch (err) {
    result.error = err?.message || '同步失败';
  }

  return result;
}
