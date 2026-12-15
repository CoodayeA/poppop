/** Copies text, falling back to a hidden textarea where the async clipboard API is missing or blocked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy path (older Safari, insecure origins).
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  area.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

export const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

/**
 * Opens the system share sheet when the device has one (iOS, Android), otherwise copies the URL.
 * Resolves to what happened so callers can show the right confirmation.
 */
export async function shareLink(input: {
  title: string;
  text?: string;
  url: string;
}): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  if (canNativeShare) {
    try {
      await navigator.share(input);
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
    }
  }
  return (await copyText(input.url)) ? 'copied' : 'failed';
}
