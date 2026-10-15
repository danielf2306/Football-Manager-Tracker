import * as React from 'react';
import { Sheet } from '@/src/components/ui/Sheet';
import { TrophyImage } from '../components/TrophyImage';
import { TrophyUploader } from '../components/TrophyUploader';
import { CommonsTrophyPicker } from '../components/CommonsTrophyPicker';
import { trophyCredit, useTrophyOverrideVersion } from '../lib/trophyImages';
import { useOpenCompetition } from '../hooks/PlayerNav';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   TrophyDetailSheet — one competition's title history, in the Broadcast gold
   record-hero layout. FM seasons resolve to a season id so the row drills into
   that Dashboard; historical (seed) years render as plain rows. Same props.
   ────────────────────────────────────────────────────────────────────── */

export type TrophyDetailSheetProps = {
  open: boolean;
  /** Competition name (e.g. "Ligat Ha'Al"). */
  title: string;
  /** Seed-data years entered manually in V9 (free-form strings). */
  historicalYears: string[];
  /** FM season names the server detected as wins for this competition. */
  fmYears: string[];
  /** Used to map FM season names to season ids so the rows are tappable. */
  fmSeasonByName: Record<string, number>;
  onClose: () => void;
  onSelectSeason?: (seasonId: number) => void;
};

const shortSeason = (s: string) => s.replace(/\s*Season$/i, '');

export function TrophyDetailSheet({
  open,
  title,
  historicalYears,
  fmYears,
  fmSeasonByName,
  onClose,
  onSelectSeason,
}: TrophyDetailSheetProps) {
  const openCompetition = useOpenCompetition();
  const total = historicalYears.length + fmYears.length;
  const rows = [
    ...fmYears.map((year) => ({ year, kind: 'fm' as const, sid: fmSeasonByName[year] })),
    ...historicalYears.map((year) => ({ year, kind: 'seed' as const, sid: undefined as number | undefined })),
  ];
  const latest = fmYears.length > 0 ? fmYears[fmYears.length - 1] : historicalYears.length > 0 ? historicalYears[historicalYears.length - 1] : undefined;

  return (
    <Sheet open={open} onClose={onClose} desktopWidth={440} ariaLabel={`${title} trophy years`}>
      <div className="bcast">
        <div className="rhero gold">
          <button type="button" className="bc-x" style={{ position: 'absolute', top: 12, right: 12 }} onClick={onClose} aria-label="Close">✕</button>
          <div className="emblem" aria-hidden>
            <TrophyImage competition={title} size={44} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="rt">{title}</div>
            <div className="rs">Won {total} {total === 1 ? 'time' : 'times'}</div>
            {openCompetition && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  openCompetition(title);
                }}
                style={{
                  marginTop: 8,
                  padding: '5px 10px',
                  fontSize: 11,
                  fontWeight: 800,
                  letterSpacing: '.1em',
                  textTransform: 'uppercase',
                  color: 'var(--gold, #fbbf24)',
                  background: 'rgba(251,191,36,0.12)',
                  border: '1px solid rgba(251,191,36,0.35)',
                  borderRadius: 8,
                  cursor: 'pointer',
                }}
              >
                Open full page →
              </button>
            )}
          </div>
        </div>

        {total > 0 && (
          <div className="kpis">
            <div className="kpi"><div className="v gold">{total}</div><div className="l">Titles</div></div>
            <div className="kpi"><div className="v">{fmYears.length}</div><div className="l">From FM</div></div>
            <div className="kpi"><div className="v">{latest ? shortSeason(latest) : '—'}</div><div className="l">Latest</div></div>
          </div>
        )}

        <div className="panel gold">
          <div className="ph"><span className="pt">Won in<span className="ct">{total} {total === 1 ? 'season' : 'seasons'}</span></span></div>
          {total === 0 ? (
            <div className="hint" style={{ padding: 14, textAlign: 'center' }}>No titles recorded yet.</div>
          ) : (
            rows.map((r, i) => {
              const tap = r.kind === 'fm' && r.sid != null && onSelectSeason ? () => onSelectSeason(r.sid as number) : undefined;
              const Tag: any = tap ? 'button' : 'div';
              return (
                <Tag key={`${r.kind}-${r.year}`} type={tap ? 'button' : undefined} className="rrow" onClick={tap}>
                  <span className="rk medal">{['①', '②', '③'][i] ?? i + 1}</span>
                  <div className="rmain">
                    <div className="a">{shortSeason(r.year)}</div>
                    <div className="b">{r.kind === 'fm' ? 'FM season' : 'Seed'}</div>
                  </div>
                  <span className="rval gold">Champions</span>
                </Tag>
              );
            })
          )}
        </div>

        <TrophyCredit competition={title} />
        <CommonsTrophyPicker competition={title} />
        <TrophyUploader competition={title} />
      </div>
    </Sheet>
  );
}

/** "Picture: Wikipedia (en) · Meisterschale" under an auto-imported trophy,
 *  so the source is visible (and a wrong pick is easy to spot and replace). */
function TrophyCredit({ competition }: { competition: string }) {
  useTrophyOverrideVersion();
  const credit = trophyCredit(competition);
  if (!credit) return null;
  return (
    <div className="hint" style={{ textAlign: 'center' }}>
      Picture: {credit} — free licence. Not the right cup? Upload your own below.
    </div>
  );
}
