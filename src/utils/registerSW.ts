export interface LocationLike {
  protocol: string;
  hostname: string;
}

export function shouldRegisterServiceWorker(loc: LocationLike): boolean {
  if (loc.protocol === 'https:') return true;
  if (loc.protocol === 'http:' && (loc.hostname === 'localhost' || loc.hostname === '127.0.0.1')) {
    return true;
  }
  return false;
}

export async function registerServiceWorker(): Promise<void> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  if (!('serviceWorker' in navigator)) return;
  if (!shouldRegisterServiceWorker(window.location)) return;

  try {
    await navigator.serviceWorker.register('./sw.js', { scope: './' });
  } catch {
    // Intentionally silent on restricted contexts, previews, or plain HTTP LAN hosts.
  }
}
