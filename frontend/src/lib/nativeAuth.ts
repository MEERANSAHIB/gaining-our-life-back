import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';

/**
 * Google sign-in inside the Android app.
 *
 * Google refuses OAuth in embedded WebViews ("disallowed_useragent"), so the app opens the flow
 * in a Chrome Custom Tab. The backend then deep-links back with a short-lived code that only this
 * app instance can redeem, because it is bound to a PKCE verifier kept here and never sent to
 * the browser. See backend/app/routers/auth.py (google_callback, google_app_exchange).
 */

const RETURN_PREFIX = 'com.gainingourlifeback.app://auth/google';
const VERIFIER_KEY = 'lifeback_google_pkce_v1';
const VERIFIER_MAX_AGE_MS = 10 * 60 * 1000;

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32))); // 43 chars
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

/** Open Google sign-in in a Chrome Custom Tab. */
export async function startNativeGoogleSignIn(): Promise<void> {
  const { verifier, challenge } = await createPkcePair();
  localStorage.setItem(VERIFIER_KEY, JSON.stringify({ verifier, at: Date.now() }));
  const url = `${window.location.origin}/api/v1/auth/google?platform=android&challenge=${challenge}`;
  await Browser.open({ url, presentationStyle: 'popover' });
}

function takeVerifier(): string | null {
  const raw = localStorage.getItem(VERIFIER_KEY);
  localStorage.removeItem(VERIFIER_KEY); // single use
  if (!raw) return null;
  try {
    const { verifier, at } = JSON.parse(raw) as { verifier?: string; at?: number };
    if (!verifier || !at || Date.now() - at > VERIFIER_MAX_AGE_MS) return null;
    return verifier;
  } catch {
    return null;
  }
}

const HANDLED_KEY = 'lifeback_google_return_handled_v1';

/** Remember handled return links for this app session (survives WebView reloads). */
function alreadyHandled(url: string): boolean {
  if (sessionStorage.getItem(HANDLED_KEY) === url) return true;
  sessionStorage.setItem(HANDLED_KEY, url);
  return false;
}

export type NativeGoogleResult =
  | { kind: 'code'; code: string; verifier: string }
  | { kind: 'error'; reason: string };

function parseReturnUrl(url: string): NativeGoogleResult | null {
  if (!url.startsWith(RETURN_PREFIX)) return null;
  const query = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
  const params = new URLSearchParams(query);
  const error = params.get('error');
  if (error) {
    takeVerifier();
    return { kind: 'error', reason: error };
  }
  const code = params.get('code');
  const verifier = takeVerifier();
  if (!code || !verifier) return { kind: 'error', reason: 'expired' };
  return { kind: 'code', code, verifier };
}

/**
 * Call once at startup. Fires `handler` when Google sign-in returns to the app, both while the
 * app is running and when the return link cold-starts it. Returns an unsubscribe function.
 */
export function onNativeGoogleReturn(handler: (result: NativeGoogleResult) => void): () => void {
  if (!isNativeApp()) return () => {};
  let removed = false;
  let remove: (() => void) | null = null;

  const deliver = (url: string | undefined): void => {
    // The launch URL is reported on every getLaunchUrl() call (and effects can run twice);
    // handle each return link only once.
    if (!url || !url.startsWith(RETURN_PREFIX) || alreadyHandled(url)) return;
    const result = parseReturnUrl(url);
    if (!result) return;
    void Browser.close().catch(() => undefined);
    handler(result);
  };

  void CapApp.addListener('appUrlOpen', ({ url }) => deliver(url)).then((h) => {
    if (removed) void h.remove();
    else remove = () => void h.remove();
  });
  void CapApp.getLaunchUrl().then((launch) => deliver(launch?.url));

  return () => {
    removed = true;
    remove?.();
  };
}
