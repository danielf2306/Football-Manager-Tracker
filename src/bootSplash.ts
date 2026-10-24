/**
 * Update the status line under the boot-splash spinner. The splash paints
 * from index.html before any JS runs and shows a hard-coded initial
 * message ("מעיר את השרת…"); React screens call this as each load stage
 * begins so the user knows what's happening instead of watching an
 * unlabelled spinner.
 *
 * Called concurrently from multiple mount effects — last write wins,
 * which is fine because the stages are strictly sequential in practice
 * (auth probe → saves fetch → first screen).
 */
export function setBootStatus(text: string, step?: number): void {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('fm-boot-status');
  if (!el) return;
  el.textContent = text;
  if (step != null) setBootStep(step);
}

/** Light the stage dots: earlier stages done, `step` (0-based) current. */
export function setBootStep(step: number): void {
  if (typeof document === 'undefined') return;
  const dots = document.querySelectorAll('#fm-boot-steps i');
  dots.forEach((d, i) => {
    d.classList.toggle('done', i < step);
    d.classList.toggle('on', i === step);
  });
}

/**
 * Fade + remove the pre-React boot splash painted by index.html. The
 * splash stays visible until the first real screen of the app is ready
 * to render (LoginScreen when auth is required, AppV2's rendered
 * content otherwise), at which point that screen calls this in a mount
 * effect. Idempotent — subsequent calls are cheap no-ops.
 */
export function hideBootSplash(): void {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('fm-boot-splash');
  if (!el) return;
  if (el.classList.contains('fade')) return;
  el.classList.add('fade');
  window.setTimeout(() => el.remove(), 300);
}
