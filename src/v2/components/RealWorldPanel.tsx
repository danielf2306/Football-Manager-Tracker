import * as React from 'react';
import { useToast } from '../hooks/ToastProvider';
import { realWorldCard } from '@/src/realH2h';
import '../styles/realWorld.css';

/* ──────────────────────────────────────────────────────────────────────────
   RealWorldPanel — the real-world all-time record of the club you manage
   against an opponent (real_h2h, src/realH2h.ts), "With your FM saves" =
   real + every save's FM meetings, and an Edit / Add form
   (PUT /api/real-h2h). Shown in the pre-match report and on the club page.
   ────────────────────────────────────────────────────────────────────── */

export type RealWorld = {
  team_name: string; opponent: string; played: number | null; wins: number | null; draws: number | null; losses: number | null;
  goals_for: number | null; goals_against: number | null; scope: string | null; as_of: string | null;
  source_url: string | null; source_note: string | null; is_user_edited: number;
  confidence?: 'high' | 'medium' | 'low' | null;
} | null;

export type Rec = { played: number; wins: number; draws: number; losses: number; goalsFor: number; goalsAgainst: number };

/** The real-world all-time record against them, real + FM, and an edit form. */
export function RealWorldPanel({
  real, fm, ourTeam, opponent, onSaved,
}: {
  real: RealWorld;
  fm: Rec | null;
  ourTeam: string;
  opponent: string;
  onSaved: () => void;
}) {
  const { showToast } = useToast();
  const [editing, setEditing] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const blank = { wins: '', draws: '', losses: '', goals_for: '', goals_against: '', scope: 'all competitions', as_of: '' };
  const [form, setForm] = React.useState(blank);
  const start = () => {
    setForm(real ? {
      wins: String(real.wins ?? ''), draws: String(real.draws ?? ''), losses: String(real.losses ?? ''),
      goals_for: real.goals_for == null ? '' : String(real.goals_for), goals_against: real.goals_against == null ? '' : String(real.goals_against),
      scope: real.scope ?? '', as_of: real.as_of ?? '',
    } : blank);
    setEditing(true);
  };
  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/real-h2h', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ team_name: ourTeam, opponent, ...form }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || `Save failed (HTTP ${res.status})`);
      setEditing(false);
      showToast({ tone: 'success', message: 'Real-world record saved' });
      onSaved();
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Save failed' });
    } finally {
      setSaving(false);
    }
  };

  const field = (k: keyof typeof form, label: string, wide = false) => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: wide ? '1 1 100%' : '1 1 64px', fontSize: 11, color: 'var(--ink-3)' }}>
      {label}
      <input
        value={form[k]}
        inputMode={wide ? undefined : 'numeric'}
        onChange={(e) => setForm({ ...form, [k]: e.target.value })}
        style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 8, padding: '6px 8px', color: 'var(--ink)', fontSize: 13 }}
      />
    </label>
  );

  const card = realWorldCard(real as any, fm);

  return (
    <div className="rw-card">
      <div className="rw-head">
        <span className="rw-eyebrow">All-time · real world</span>
        {!editing && (
          <button type="button" className="rw-edit" onClick={start}>{card ? 'Edit' : 'Add'}</button>
        )}
      </div>

      {editing ? (
        <div className="rw-form">
          {field('wins', 'Won')}{field('draws', 'Drawn')}{field('losses', 'Lost')}
          {field('goals_for', 'Goals for')}{field('goals_against', 'Goals against')}
          {field('scope', 'Scope (all competitions / league only)', true)}
          {field('as_of', 'As of (e.g. 2025-03)', true)}
          <div className="rw-form-links">
            {real?.source_url && <a className="rw-btn" href={real.source_url} target="_blank" rel="noreferrer">Source ↗</a>}
            <a className="rw-btn ghost" href="/api/real-h2h" target="_blank" rel="noreferrer">All clubs ↗</a>
          </div>
          <div className="rw-form-actions">
            <button type="button" className="btn btn-ghost" style={{ width: 'auto', height: 36, padding: '0 16px' }} onClick={() => setEditing(false)} disabled={saving}>Cancel</button>
            <button type="button" className="btn btn-pri" style={{ width: 'auto', height: 36, padding: '0 16px' }} onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      ) : card ? (
        <>
          <div className="rw-total">
            <span className="rw-big">{card.played}</span>
            <span className="rw-total-l">
              <span className="rw-total-a">meetings</span>
              {card.goals && <span className="rw-total-b">Goals {card.goals}</span>}
            </span>
          </div>

          <div className="rw-tiles">
            <div className="rw-tile w"><span className="v">{card.wins}</span><span className="l">Won · <b>{card.pct.w}%</b></span></div>
            <div className="rw-tile d"><span className="v">{card.draws}</span><span className="l">Drawn · <b>{card.pct.d}%</b></span></div>
            <div className="rw-tile l"><span className="v">{card.losses}</span><span className="l">Lost · <b>{card.pct.l}%</b></span></div>
          </div>

          <div className="rw-bar" aria-hidden="true">
            <span className="w" style={{ flexGrow: card.wins }} />
            <span className="d" style={{ flexGrow: card.draws }} />
            <span className="l" style={{ flexGrow: card.losses }} />
          </div>

          {card.combined && card.fm && (
            <div className="rw-plus">
              <div className="rw-plus-head">
                <span className="rw-plus-eyebrow">Real + your FM saves</span>
                {card.delta && <span className="rw-pill">{card.delta}</span>}
              </div>
              <div className="rw-plus-total">
                <span className="rw-mid">{card.combined.played}</span>
                <span>W{card.combined.wins} · D{card.combined.draws} · L{card.combined.losses}{card.combined.goals ? ` · ${card.combined.goals}` : ''}</span>
              </div>
              <div className="rw-share" aria-hidden="true">
                <span className="real" style={{ flexGrow: card.played }} />
                <span className="fm" style={{ flexGrow: Math.max(card.fm.played, card.played / 60) }} />
              </div>
              <div className="rw-share-l"><span>Real history · {card.played}</span><span>FM · {card.fm.played}</span></div>
            </div>
          )}

          {card.fmWinPct != null && (
            <div className="rw-rates">
              <div className="rw-rate">
                <div className="rw-rate-l"><span>Real win rate</span><b>{card.realWinPct}%</b></div>
                <div className="rw-meter"><span className="w" style={{ width: `${card.realWinPct}%` }} /></div>
              </div>
              <div className="rw-rate">
                <div className="rw-rate-l"><span>Your FM win rate</span><b>{card.fmWinPct}%</b></div>
                <div className="rw-meter"><span className="fm" style={{ width: `${card.fmWinPct}%` }} /></div>
              </div>
            </div>
          )}

          <div className="rw-foot">
            <div className="rw-foot-l">
              <span className="rw-foot-a">{[card.scope, card.asOf ? `as of ${card.asOf}` : null].filter(Boolean).join(' · ') || 'Real-world record'}</span>
              <span className="rw-conf">
                {card.confidence === 'user' ? 'Your own figures' : card.confidence ? (
                  <>
                    <span className="rw-dots" aria-hidden="true">
                      {[0, 1, 2].map((i) => <span key={i} className={i < ({ low: 1, medium: 2, high: 3 } as const)[card.confidence as 'low' | 'medium' | 'high'] ? 'on' : ''} />)}
                    </span>
                    {card.confidence.charAt(0).toUpperCase() + card.confidence.slice(1)} confidence
                  </>
                ) : null}
              </span>
            </div>
          </div>
          {card.note && <div className="rw-note" dir="auto">{card.note}</div>}
        </>
      ) : (
        <div className="rw-empty">No real-world record against {opponent} yet — add one from a source you trust.</div>
      )}
    </div>
  );
}
