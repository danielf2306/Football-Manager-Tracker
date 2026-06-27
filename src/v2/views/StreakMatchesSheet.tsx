import * as React from 'react';
import { Sheet } from '@/src/components/ui/Sheet';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   StreakMatchesSheet — the matches that compose a streak (current or best,
   any streak type), in the Broadcast record-hero layout. The server ships
   these arrays inline, so the sheet stays purely presentational.
   ────────────────────────────────────────────────────────────────────── */

export type StreakMatch = {
  id: number;
  season_id: number;
  season_name: string;
  match_date: string | null;
  competition: string;
  opponent: string;
  venue: 'home' | 'away' | 'neutral';
  goals_for: number;
  goals_against: number;
};

export type StreakMatchesSheetProps = {
  open: boolean;
  title: string;
  description?: string;
  matches: StreakMatch[];
  onClose: () => void;
  onSelectMatch?: (id: number) => void;
};

export function StreakMatchesSheet({
  open,
  title,
  description,
  matches,
  onClose,
  onSelectMatch,
}: StreakMatchesSheetProps) {
  const wins = matches.filter((m) => m.goals_for > m.goals_against).length;
  const gf = matches.reduce((s, m) => s + m.goals_for, 0);
  const ga = matches.reduce((s, m) => s + m.goals_against, 0);
  const clean = matches.filter((m) => m.goals_against === 0).length;

  return (
    <Sheet open={open} onClose={onClose} desktopWidth={460} ariaLabel={`${title} matches`}>
      <div className="bcast">
        <div className="rhero pos">
          <button type="button" className="bc-x" style={{ position: 'absolute', top: 12, right: 12 }} onClick={onClose} aria-label="Close">✕</button>
          <div className="emblem" aria-hidden>🔥</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="rt">{title}</div>
            <div className="rs" style={{ color: 'var(--pos)' }}>
              {description ?? `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}`}
            </div>
          </div>
        </div>

        {matches.length > 0 && (
          <div className="kpis">
            <div className="kpi"><div className="v pos">{wins}</div><div className="l">Wins</div></div>
            <div className="kpi"><div className="v">{gf}–{ga}</div><div className="l">GF–GA</div></div>
            <div className="kpi"><div className="v">{clean}</div><div className="l">Clean</div></div>
          </div>
        )}

        <div className="panel">
          <div className="ph"><span className="pt">The run<span className="ct">{matches.length}</span></span></div>
          {matches.length === 0 ? (
            <div className="hint" style={{ padding: 14, textAlign: 'center' }}>No matches in this streak yet.</div>
          ) : (
            matches.map((m, i) => {
              const result = m.goals_for > m.goals_against ? 'w' : m.goals_for === m.goals_against ? 'd' : 'l';
              const Tag: any = onSelectMatch ? 'button' : 'div';
              return (
                <Tag
                  key={m.id}
                  type={onSelectMatch ? 'button' : undefined}
                  className="rrow"
                  onClick={onSelectMatch ? () => onSelectMatch(m.id) : undefined}
                >
                  <span className="rk">{i + 1}</span>
                  <div className="rmain">
                    <div className="a">{m.venue === 'home' ? 'vs' : m.venue === 'neutral' ? 'v' : '@'} {m.opponent}</div>
                    <div className="b">
                      {m.competition}
                      {m.match_date && ` · ${formatDate(m.match_date)}`}
                      {` · ${m.season_name}`}
                    </div>
                  </div>
                  <span className={`score-pill ${result}`}>{m.goals_for}–{m.goals_against}</span>
                </Tag>
              );
            })
          )}
        </div>
      </div>
    </Sheet>
  );
}

function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
}
