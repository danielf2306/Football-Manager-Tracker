import * as React from 'react';
import { useToast } from '../hooks/ToastProvider';

/* ──────────────────────────────────────────────────────────────────────────
   ClaudeText — how the app shows a text Claude wrote: the match analysis
   (MatchDetailSheet), the scouting report on the next opponent
   (PreMatchSheet) and the season column (SeasonArticleSheet).

     - ClaudeTextBody: "# Headline" + "**Label** paragraph" blocks, dir=auto
       so Hebrew flows right to left;
     - ClaudeProgress / ClaudeError: the waiting bar and the error box;
     - ClaudeTextPanel: the whole card — stored text, Regenerate, or the
       first "write it" button — around a generate() the caller supplies.
   ────────────────────────────────────────────────────────────────────── */

/** Indeterminate shimmer bar — Claude returns all at once, so there's no
 *  real % to report, just "we're waiting for the model". */
export function ClaudeProgress({ label }: { label: string }) {
  return (
    <div className="mt-1 flex flex-col gap-2">
      <div
        style={{
          height: 6,
          borderRadius: 3,
          background: 'var(--surface-2)',
          overflow: 'hidden',
          position: 'relative',
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background:
              'linear-gradient(90deg, transparent 0%, var(--accent-strong, var(--accent)) 45%, var(--accent-strong, var(--accent)) 55%, transparent 100%)',
            backgroundSize: '200% 100%',
            animation: 'fmAnalysisShim 1.4s linear infinite',
          }}
        />
      </div>
      <div className="flex items-center gap-2 text-[11.5px]" style={{ color: 'var(--ink-2)' }}>
        <span
          aria-hidden
          style={{
            width: 8, height: 8, borderRadius: 4,
            background: 'var(--accent-strong, var(--accent))',
            animation: 'fmAnalysisPulse 1.2s ease-in-out infinite',
          }}
        />
        {label}
      </div>
      <style>{`
        @keyframes fmAnalysisShim { from { background-position: 200% 0 } to { background-position: -200% 0 } }
        @keyframes fmAnalysisPulse { 0%, 100% { opacity: 0.4 } 50% { opacity: 1 } }
      `}</style>
    </div>
  );
}

export function ClaudeError({ message }: { message: string }) {
  return (
    <div
      className="text-[12px] rounded-md px-3 py-2 mb-1"
      style={{
        background: 'color-mix(in srgb, var(--neg) 12%, var(--surface))',
        border: '1px solid color-mix(in srgb, var(--neg) 40%, var(--line))',
        color: 'var(--neg)',
      }}
    >
      {message}
    </div>
  );
}

/** Localised eyebrow for the labels Claude returns in English. */
const LABEL_HE: Record<string, string> = {
  'tactical': 'טקטי',
  'match summary': 'סיכום המשחק',
  'how to improve': 'איך להשתפר',
  'who they are': 'מי היריבה',
  'danger men': 'השחקנים המסוכנים',
  'how they play against us': 'איך הם משחקים מולנו',
  'game plan': 'תוכנית המשחק',
};

/** Render the paragraphs Claude returns: a "# Headline", "**Label** text"
 *  blocks, or plain paragraphs. `dir="auto"` so Hebrew flows RTL. */
export function ClaudeTextBody({ text }: { text: string }) {
  const paras = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return (
    <div className="flex flex-col gap-3">
      {paras.map((p, i) => {
        const h = p.match(/^#{1,3}\s+(.+)$/);
        if (h) {
          return (
            <h4 key={i} dir="auto" className="text-[17px] font-extrabold leading-[1.3]" style={{ color: 'var(--ink)' }}>{h[1].replace(/\*\*/g, '')}</h4>
          );
        }
        const m = p.match(/^\*\*([^*]+)\*\*\s*[—:-]?\s*(.*)$/s);
        if (!m) {
          return (
            <p key={i} dir="auto" className="text-[13px] leading-[1.55]" style={{ color: 'var(--ink)' }}>{p.replace(/\*\*/g, '')}</p>
          );
        }
        const [, rawLabel, body] = m;
        const label = LABEL_HE[rawLabel.trim().toLowerCase()] ?? rawLabel;
        return (
          <div key={i}>
            <div
              dir="auto"
              className="text-[10px] font-bold uppercase tracking-[0.14em] mb-1"
              style={{ color: 'var(--accent-strong, var(--accent))' }}
            >
              {label}
            </div>
            <p dir="auto" className="text-[13px] leading-[1.55]" style={{ color: 'var(--ink)' }}>{body}</p>
          </div>
        );
      })}
    </div>
  );
}

const writtenOn = (at: string | null | undefined) => {
  if (!at) return null;
  const d = new Date(at.includes('T') ? at : `${at.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

/**
 * A stored Claude text with its Regenerate button, or the button that
 * writes it the first time. `generate` returns the new text (or throws
 * with a message to show).
 */
export function ClaudeTextPanel({
  text,
  createdAt,
  loading = false,
  generate,
  intro,
  firstLabel,
  readyToast,
}: {
  text: string | null;
  createdAt?: string | null;
  loading?: boolean;
  generate: () => Promise<void>;
  /** What the first button will write, shown above it. */
  intro: string;
  firstLabel: string;
  readyToast: string;
}) {
  const { showToast } = useToast();
  const [generating, setGenerating] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const run = async () => {
    setGenerating(true);
    setError(null);
    try {
      await generate();
      showToast({ tone: 'success', message: readyToast });
    } catch (e: any) {
      const msg = e?.message || 'Claude didn’t answer — try again.';
      setError(msg);
      showToast({ tone: 'error', message: msg });
    } finally {
      setGenerating(false);
    }
  };

  const on = writtenOn(createdAt);
  return (
    <div className="rounded-2xl border p-4" style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)' }}>
      {loading ? (
        <div className="text-[12px]" style={{ color: 'var(--ink-3)' }}>Loading…</div>
      ) : text ? (
        <>
          <ClaudeTextBody text={text} />
          {generating && <ClaudeProgress label="Rewriting with Claude…" />}
          {error && !generating && <ClaudeError message={error} />}
          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="text-[11px]" style={{ color: 'var(--ink-3)' }}>{on ? `Written ${on}` : ''}</span>
            <button
              type="button"
              onClick={run}
              disabled={generating}
              className="text-[12px] font-semibold px-3 py-1.5 rounded-md border disabled:opacity-50"
              style={{ background: 'transparent', borderColor: 'var(--line)', color: 'var(--ink-2)' }}
            >
              {generating ? 'Rewriting…' : 'Rewrite'}
            </button>
          </div>
        </>
      ) : generating ? (
        <ClaudeProgress label="Writing with Claude — this can take up to a minute" />
      ) : (
        <div className="flex flex-col gap-2 items-start">
          <div className="text-[12.5px]" style={{ color: 'var(--ink-2)' }}>{intro}</div>
          {error && <ClaudeError message={error} />}
          <button
            type="button"
            onClick={run}
            className="text-[13px] font-semibold px-3.5 py-2 rounded-md"
            style={{
              background: 'linear-gradient(135deg, var(--accent-strong, var(--accent)), var(--accent))',
              color: 'var(--on-accent, white)',
              border: 0,
            }}
          >
            {firstLabel}
          </button>
        </div>
      )}
    </div>
  );
}

/** POSTs and returns the parsed JSON, or throws with the server's message. */
export async function postJson<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await res.text();
  let data: any = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch {
    throw new Error(`Server returned non-JSON (HTTP ${res.status}). Check the deploy is up.`);
  }
  if (!res.ok) throw new Error(data.error || `Request failed (HTTP ${res.status})`);
  return data as T;
}
