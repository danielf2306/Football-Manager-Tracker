import * as React from 'react';
import { useToast } from '../hooks/ToastProvider';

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
  const blank = { wins: '', draws: '', losses: '', goals_for: '', goals_against: '', scope: 'all competitions', as_of: '', source_url: '' };
  const [form, setForm] = React.useState(blank);
  const start = () => {
    setForm(real ? {
      wins: String(real.wins ?? ''), draws: String(real.draws ?? ''), losses: String(real.losses ?? ''),
      goals_for: real.goals_for == null ? '' : String(real.goals_for), goals_against: real.goals_against == null ? '' : String(real.goals_against),
      scope: real.scope ?? '', as_of: real.as_of ?? '', source_url: real.source_url ?? '',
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

  const has = real && real.wins != null && real.draws != null && real.losses != null;
  const goals = (f: number | null | undefined, a: number | null | undefined) => (f != null && a != null ? `${f}–${a}` : null);
  const total = has && fm && fm.played > 0 ? {
    played: real!.wins! + real!.draws! + real!.losses! + fm.played,
    wins: real!.wins! + fm.wins, draws: real!.draws! + fm.draws, losses: real!.losses! + fm.losses,
    goals: real!.goals_for != null && real!.goals_against != null ? goals(real!.goals_for + fm.goalsFor, real!.goals_against + fm.goalsAgainst) : null,
  } : null;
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

  return (
    <div className="panel">
      <div className="ph">
        <span className="pt">Real world</span>
        {!editing && <button type="button" className="btn btn-ghost" style={{ width: 'auto', height: 26, padding: '0 12px', fontSize: 11, marginLeft: 'auto' }} onClick={start}>{has ? 'Edit' : 'Add'}</button>}
      </div>
      {editing ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: '4px 2px 8px' }}>
          {field('wins', 'Won')}{field('draws', 'Drawn')}{field('losses', 'Lost')}
          {field('goals_for', 'Goals for')}{field('goals_against', 'Goals against')}
          {field('scope', 'Scope (all competitions / league only)', true)}
          {field('as_of', 'As of (e.g. 2025-03)', true)}
          {field('source_url', 'Source link', true)}
          <div style={{ display: 'flex', gap: 8, width: '100%', justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-ghost" style={{ width: 'auto', height: 36, padding: '0 16px' }} onClick={() => setEditing(false)} disabled={saving}>Cancel</button>
            <button type="button" className="btn btn-pri" style={{ width: 'auto', height: 36, padding: '0 16px' }} onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      ) : has ? (
        <>
          <div className="rrow">
            <div className="rmain">
              <div className="a">Played {real!.wins! + real!.draws! + real!.losses!} · W{real!.wins} D{real!.draws} L{real!.losses}</div>
              <div className="b">
                {[real!.scope, real!.as_of ? `as of ${real!.as_of}` : null, real!.is_user_edited ? 'edited by you' : null].filter(Boolean).join(' · ')}
                {real!.source_url && <> · <a href={real!.source_url} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>source</a></>}
              </div>
            </div>
            {goals(real!.goals_for, real!.goals_against) && <span className="rval">{goals(real!.goals_for, real!.goals_against)}</span>}
          </div>
          {total && (
            <div className="rrow">
              <div className="rmain">
                <div className="a">With your FM saves · Played {total.played}</div>
                <div className="b">W{total.wins} D{total.draws} L{total.losses}</div>
              </div>
              {total.goals && <span className="rval" style={{ color: 'var(--gold)' }}>{total.goals}</span>}
            </div>
          )}
        </>
      ) : (
        <div className="hint" style={{ padding: '6px 4px' }}>No real-world record against {opponent} yet — add one from a source you trust.</div>
      )}
    </div>
  );
}
