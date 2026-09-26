/** Ticket do fragmento `#t=…` (base64url). Qualquer outra coisa vira null. */
export function ticketFromHash(hash: string): string | null {
  const value = new URLSearchParams(hash.replace(/^#/, '')).get('t');
  return value && /^[A-Za-z0-9_-]+$/.test(value) ? value : null;
}

/**
 * APIs que a página de transmissão precisa e este navegador não tem. Firefox e Safari não têm
 * MediaStreamTrackProcessor; na prática, só Chrome/Edge (e derivados do Chromium) transmitem.
 */
export function missingBroadcastApis(g: object): string[] {
  const has = (name: string) => name in g && typeof (g as Record<string, unknown>)[name] === 'function';
  const navigator = (g as { navigator?: { mediaDevices?: { getDisplayMedia?: unknown } } }).navigator;
  const missing = ['VideoEncoder', 'MediaStreamTrackProcessor', 'Worker'].filter((name) => !has(name));
  if (typeof navigator?.mediaDevices?.getDisplayMedia !== 'function') missing.push('getDisplayMedia');
  return missing;
}
