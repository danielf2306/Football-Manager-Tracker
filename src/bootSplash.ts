/**
 * Fade + remove the pre-React boot splash painted by index.html. The
 * splash is a single centred spinner; it stays visible until the first
 * real screen of the app is ready to render (LoginScreen when auth is
 * required, AppV2's rendered content otherwise), at which point that
 * screen calls this in a mount effect. Idempotent — subsequent calls
 * are cheap no-ops.
 */
export function hideBootSplash(): void {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('fm-boot-splash');
  if (!el) return;
  if (el.classList.contains('fade')) return;
  el.classList.add('fade');
  window.setTimeout(() => el.remove(), 300);
}
