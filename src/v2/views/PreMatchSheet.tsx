import * as React from 'react';
import { Sheet } from '@/src/components/ui/Sheet';
import { clubBrandColors } from '../lib/clubColor';
import { readableForeground } from '../lib/colorNames';
import { playerDisplayName } from '../lib/playerDisplay';
import { useFetch } from '../hooks/useFetch';
import { ClubCrest } from '../components/ClubCrest';
import { WdlBar } from '../components/WdlBar';
import { RealWorldPanel, type RealWorld } from '../components/RealWorldPanel';
import '../styles/sheets.css';
import '../styles/home.css';

/* ──────────────────────────────────────────────────────────────────────────
   PreMatchSheet — the report a "Next matches" card opens before a game.
   Loads GET /api/seasons/:id/pre-match (src/preMatchReport.ts) and shows,
   in the RivalStatsSheet vocabulary:

     - Hero in the opponent's colours: date, competition, H/A, kickoff
     - The forecast (src/matchPrediction.ts): W/D/L %, likely score, xG
     - The real-world all-time record (src/realH2h.ts) + FM on top; editable
     - Head-to-head: W/D/L + goals, our record at this venue, last meetings
     - Their scorers against us (repeat scorers marked)
     - Their place in the latest league table, and the gap to us
     - The manager and formations they used against us
     - Our best players against them
     - Our players one step from a career milestone
     - This club against them across every save (FM26 + FM27 …)
     - A way through to the club's full page
   ────────────────────────────────────────────────────────────────────── */

export type PreMatchFixture = {
  opponent: string;
  match_date: string;
  competition: string | null;
  venue: 'home' | 'away' | 'neutral';
  kickoff: string | null;
};

type Meeting = {
  id: number; match_date: string | null; competition: string | null; venue: string | null;
  goals_for: number; goals_against: number; season_name: string | null; result: 'W' | 'D' | 'L';
};
type Rec = { played: number; wins: number; draws: number; losses: number; goalsFor: number; goalsAgainst: number };
type Report = {
  record: Rec;
  atVenue: (Rec & { venue: string }) | null;
  lastMeetings: Meeting[];
  dangerMen: Array<{ name: string; goals: number; repeat: boolean }>;
  table: { position: number; points: number; played: number; ourPosition: number | null; ourPoints: number | null } | null;
  manager: string | null;
  formations: Array<{ formation: string; count: number }>;
  ourBest: Array<{ name: string; apps: number; goals: number; assists: number; avgRating: number | null }>;
};
type Prediction = {
  ourGoals: number; theirGoals: number; win: number; draw: number; loss: number;
  score: { for: number; against: number }; confidence: 'low' | 'medium' | 'high'; basis: string[];
};
type PreMatchData = {
  opponent: string;
  ourTeam?: string;
  realWorld?: RealWorld;
  report: Report;
  prediction?: Prediction;
  milestones?: Array<{ name: string; text: string; needed: number }>;
  allSaves?: AllSaves;
};
type AllSaves = {
  record: Rec;
  bySave: Array<Rec & { id: number; name: string; gameVersion: string }>;
  byVersion: Array<Rec & { gameVersion: string }>;
  biggestWin: (Meeting & { saveName: string }) | null;
  heaviestDefeat: (Meeting & { saveName: string }) | null;
  ourScorers: Array<{ name: string; goals: number; assists: number; saves: number }>;
};

export function PreMatchSheet({
  open,
  seasonId,
  fixture,
  onClose,
  onOpenTeam,
  onSelectMatch,
  onSelectPlayerByName,
}: {
  open: boolean;
  seasonId: number | null;
  fixture: PreMatchFixture | null;
  onClose: () => void;
  onOpenTeam?: (teamName: string) => void;
  onSelectMatch?: (matchId: number) => void;
  onSelectPlayerByName?: (name: string) => void;
}) {
  const url = open && seasonId && fixture
    ? `/api/seasons/${seasonId}/pre-match?opponent=${encodeURIComponent(fixture.opponent)}&venue=${fixture.venue}`
    : null;
  const { data, loading, error, refetch } = useFetch<PreMatchData>(url);

  return (
    <Sheet open={open} onClose={onClose} desktopWidth={520} ariaLabel="Pre-match report">
      {open && fixture && (loading && !data
        ? <div className="hint" style={{ padding: 40, textAlign: 'center' }}>Loading the pre-match report…</div>
        : error && !data
          ? (
            <div style={{ padding: 32, textAlign: 'center' }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)', marginBottom: 6 }}>Couldn’t load the report</div>
              <div style={{ fontSize: 11, color: 'var(--ink-3)', marginBottom: 14 }}>{error}</div>
              <button type="button" className="btn btn-ghost" onClick={refetch}>Try again</button>
            </div>
          )
          : data
            ? <Body fixture={fixture} data={data} onSaved={refetch} onClose={onClose} onOpenTeam={onOpenTeam} onSelectMatch={onSelectMatch} onSelectPlayerByName={onSelectPlayerByName} />
            : null
      )}
    </Sheet>
  );
}

const fmtDate = (d: string | null, opts: Intl.DateTimeFormatOptions) => {
  if (!d) return null;
  const x = new Date(`${d.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' });
};
const venueWord = (v: string | null) => (v === 'home' ? 'Home' : v === 'away' ? 'Away' : v === 'neutral' ? 'Neutral' : '');
const ord = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

function Body({
  fixture, data, onSaved, onClose, onOpenTeam, onSelectMatch, onSelectPlayerByName,
}: {
  fixture: PreMatchFixture;
  data: PreMatchData;
  onSaved: () => void;
  onClose: () => void;
  onOpenTeam?: (teamName: string) => void;
  onSelectMatch?: (matchId: number) => void;
  onSelectPlayerByName?: (name: string) => void;
}) {
  const report = data.report;
  const colours = clubBrandColors(fixture.opponent);
  const heroPrimary = colours?.primary ?? '#2C3E70';
  const heroSecondary = colours?.secondary ?? readableForeground(heroPrimary);
  const heroInk = readableForeground(heroPrimary);
  const heroBg = `linear-gradient(135deg, ${heroPrimary} 0%, color-mix(in srgb, ${heroPrimary} 70%, ${heroSecondary} 30%) 100%)`;
  const r = report.record;
  const t = report.table;
  const gap = t && t.ourPoints != null ? t.ourPoints - t.points : null;

  return (
    <div className="bcast">
      <div className="rhero" style={{ background: heroBg, color: heroInk, position: 'relative', display: 'flex', alignItems: 'center', gap: 14, padding: '18px 20px 20px' }}>
        <button type="button" className="bc-x" style={{ position: 'absolute', top: 12, right: 12, color: heroInk }} onClick={onClose} aria-label="Close">✕</button>
        <ClubCrest name={fixture.opponent} size={52} radius={14} fontSize={15} style={{ boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.2), 0 8px 18px rgba(0,0,0,.35)' }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="rv-eyebrow" style={{ color: heroInk }}>Pre-match report</div>
          <div className="rt" style={{ color: heroInk }}>{fixture.opponent}</div>
          <div className="rs" style={{ color: heroInk, opacity: 0.85 }}>
            {[fmtDate(fixture.match_date, { weekday: 'short', day: 'numeric', month: 'short' }), fixture.competition, venueWord(fixture.venue), fixture.kickoff].filter(Boolean).join(' · ')}
          </div>
        </div>
      </div>

      {data.prediction && <Forecast p={data.prediction} />}

      {data.ourTeam && (
        <RealWorldPanel
          real={data.realWorld ?? null}
          fm={data.allSaves?.record ?? null}
          ourTeam={data.ourTeam}
          opponent={data.opponent}
          onSaved={onSaved}
        />
      )}

      {r.played === 0 ? (
        <div className="hint" style={{ padding: '16px 4px', textAlign: 'center' }}>
          First meeting with {fixture.opponent} in this club spell.
        </div>
      ) : (
        <>
          <div className="kpis four">
            <div className="kpi"><div className="v pos">{r.wins}</div><div className="l">W</div></div>
            <div className="kpi"><div className="v">{r.draws}</div><div className="l">D</div></div>
            <div className="kpi"><div className="v neg">{r.losses}</div><div className="l">L</div></div>
            <div className="kpi"><div className="v">{r.goalsFor}–{r.goalsAgainst}</div><div className="l">GF–GA</div></div>
          </div>
          <WdlBar w={r.wins} d={r.draws} l={r.losses} />
          {report.atVenue && (
            <div className="grp">
              <span className="gl">{venueWord(report.atVenue.venue)} <span className="opt">· {report.atVenue.played} {report.atVenue.played === 1 ? 'meeting' : 'meetings'}</span></span>
              <div className="row" style={{ gap: 6 }}>
                <span className="score-pill w">{report.atVenue.wins}W</span>
                <span className="score-pill d">{report.atVenue.draws}D</span>
                <span className="score-pill l">{report.atVenue.losses}L</span>
                <span className="score-pill d">{report.atVenue.goalsFor}–{report.atVenue.goalsAgainst}</span>
              </div>
            </div>
          )}

          <div className="panel">
            <div className="ph"><span className="pt">Last meetings<span className="ct">{report.lastMeetings.length}</span></span></div>
            {report.lastMeetings.map((m) => (
              <button
                key={m.id}
                type="button"
                className="rrow"
                onClick={onSelectMatch ? () => onSelectMatch(m.id) : undefined}
                disabled={!onSelectMatch}
              >
                <div className="rmain">
                  <div className="a">{m.goals_for}–{m.goals_against}{m.competition ? ` · ${m.competition}` : ''}</div>
                  <div className="b">{[fmtDate(m.match_date, { day: 'numeric', month: 'short', year: 'numeric' }) ?? m.season_name, venueWord(m.venue)].filter(Boolean).join(' · ')}</div>
                </div>
                <span className={`score-pill ${m.result.toLowerCase()}`}>{m.result}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {report.dangerMen.length > 0 && (
        <div className="panel">
          <div className="ph"><span className="pt">Their scorers vs you<span className="ct">{report.dangerMen.length}</span></span></div>
          {report.dangerMen.map((s) => (
            <div key={s.name} className="rrow">
              <div className="rmain">
                <div className="a">{playerDisplayName(s.name)}</div>
                <div className="b">{s.repeat ? 'Has scored against you more than once' : 'Scored against you'}</div>
              </div>
              <span className="rval neg">{s.goals}</span>
            </div>
          ))}
        </div>
      )}

      {t && (
        <div className="panel">
          <div className="ph"><span className="pt">In the table</span></div>
          <div className="rrow">
            <div className="rmain">
              <div className="a">{ord(t.position)} · {t.points} pts</div>
              <div className="b">
                {t.played} played
                {gap != null ? ` · ${gap === 0 ? 'level with you' : gap > 0 ? `${gap} pts behind you` : `${-gap} pts ahead of you`}` : ''}
              </div>
            </div>
            {t.ourPosition != null && <span className="rval">You: {ord(t.ourPosition)}</span>}
          </div>
        </div>
      )}

      {(report.manager || report.formations.length > 0) && (
        <div className="panel">
          <div className="ph"><span className="pt">How they line up</span></div>
          {report.manager && (
            <div className="rrow">
              <div className="rmain"><div className="a">{report.manager}</div><div className="b">Manager in the last meeting</div></div>
            </div>
          )}
          {report.formations.map((f) => (
            <div key={f.formation} className="rrow">
              <div className="rmain"><div className="a">{f.formation}</div><div className="b">Formation against you</div></div>
              <span className="rval">×{f.count}</span>
            </div>
          ))}
        </div>
      )}

      {report.ourBest.length > 0 && (
        <div className="panel">
          <div className="ph"><span className="pt">Our best vs {fixture.opponent}<span className="ct">{report.ourBest.length}</span></span></div>
          {report.ourBest.map((p) => (
            <button
              key={p.name}
              type="button"
              className="rrow"
              onClick={onSelectPlayerByName ? () => onSelectPlayerByName(p.name) : undefined}
              disabled={!onSelectPlayerByName}
            >
              <div className="rmain">
                <div className="a">{playerDisplayName(p.name)}</div>
                <div className="b">{p.apps} {p.apps === 1 ? 'game' : 'games'}{p.avgRating != null ? ` · avg ${p.avgRating.toFixed(2)}` : ''}</div>
              </div>
              <span className="rval pos">{p.goals}G {p.assists}A</span>
            </button>
          ))}
        </div>
      )}

      {data.milestones && data.milestones.length > 0 && (
        <div className="panel">
          <div className="ph"><span className="pt">Milestones within reach<span className="ct">{data.milestones.length}</span></span></div>
          {data.milestones.map((m) => (
            <button
              key={`${m.name}-${m.text}`}
              type="button"
              className="rrow"
              onClick={onSelectPlayerByName ? () => onSelectPlayerByName(m.name) : undefined}
              disabled={!onSelectPlayerByName}
            >
              <div className="rmain">
                <div className="a">{playerDisplayName(m.name)}</div>
                <div className="b">{m.text}</div>
              </div>
              <span className="rval" style={{ color: 'var(--gold)' }}>{m.needed === 1 ? 'Next' : `${m.needed} to go`}</span>
            </button>
          ))}
        </div>
      )}

      {data.allSaves && data.allSaves.bySave.length > 1 && (
        <AllSavesPanel h={data.allSaves} opponent={fixture.opponent} onSelectMatch={onSelectMatch} onSelectPlayerByName={onSelectPlayerByName} />
      )}

      {onOpenTeam && (
        <button type="button" className="btn btn-ghost" style={{ width: '100%' }} onClick={() => onOpenTeam(fixture.opponent)}>
          Full {fixture.opponent} page
        </button>
      )}
    </div>
  );
}

/** The forecast: W/D/L chances on one bar, the likely score and xG. */
function Forecast({ p }: { p: Prediction }) {
  const conf = p.confidence === 'high' ? 'Plenty of data' : p.confidence === 'medium' ? 'Some data' : 'Little data yet — a rough guess';
  return (
    <div className="panel">
      <div className="ph"><span className="pt">Forecast</span></div>
      <div className="kpis">
        <div className="kpi"><div className="v pos">{p.win}%</div><div className="l">Win</div></div>
        <div className="kpi"><div className="v">{p.draw}%</div><div className="l">Draw</div></div>
        <div className="kpi"><div className="v neg">{p.loss}%</div><div className="l">Loss</div></div>
      </div>
      <WdlBar w={p.win} d={p.draw} l={p.loss} />
      <div className="rrow">
        <div className="rmain">
          <div className="a">Most likely {p.score.for}–{p.score.against}</div>
          <div className="b">Expected goals {p.ourGoals.toFixed(1)}–{p.theirGoals.toFixed(1)} · {conf}</div>
        </div>
      </div>
      {p.basis.length > 0 && (
        <div className="hint" style={{ padding: '2px 4px 6px', fontSize: 11 }}>From: {p.basis.join(' · ')}</div>
      )}
    </div>
  );
}

/** This club against them in every save — shown once more than one save has met them. */
function AllSavesPanel({
  h, opponent, onSelectMatch, onSelectPlayerByName,
}: {
  h: AllSaves;
  opponent: string;
  onSelectMatch?: (matchId: number) => void;
  onSelectPlayerByName?: (name: string) => void;
}) {
  const r = h.record;
  const extreme = (m: (Meeting & { saveName: string }) | null, label: string, tone: 'pos' | 'neg') => m && (
    <button
      type="button"
      className="rrow"
      onClick={onSelectMatch ? () => onSelectMatch(m.id) : undefined}
      disabled={!onSelectMatch}
    >
      <div className="rmain">
        <div className="a">{label}</div>
        <div className="b">{[m.saveName, m.season_name, m.competition].filter(Boolean).join(' · ')}</div>
      </div>
      <span className={`rval ${tone}`}>{m.goals_for}–{m.goals_against}</span>
    </button>
  );
  return (
    <div className="panel">
      <div className="ph"><span className="pt">Across all your saves<span className="ct">{h.bySave.length}</span></span></div>
      <div className="rrow">
        <div className="rmain">
          <div className="a">Played {r.played} · W{r.wins} D{r.draws} L{r.losses}</div>
          <div className="b">{h.byVersion.map((v) => `${v.gameVersion}: W${v.wins} D${v.draws} L${v.losses}`).join(' · ') || 'Every save of this club'}</div>
        </div>
        <span className="rval">{r.goalsFor}–{r.goalsAgainst}</span>
      </div>
      {h.bySave.map((s) => (
        <div key={s.id} className="rrow">
          <div className="rmain">
            <div className="a">{s.name}</div>
            <div className="b">{s.gameVersion} · W{s.wins} D{s.draws} L{s.losses}</div>
          </div>
          <span className={`rval ${s.wins > s.losses ? 'pos' : s.wins < s.losses ? 'neg' : ''}`}>{s.goalsFor}–{s.goalsAgainst}</span>
        </div>
      ))}
      {extreme(h.biggestWin, 'Biggest win', 'pos')}
      {extreme(h.heaviestDefeat, 'Heaviest defeat', 'neg')}
      {h.ourScorers.slice(0, 3).map((p) => (
        <button
          key={p.name}
          type="button"
          className="rrow"
          onClick={onSelectPlayerByName ? () => onSelectPlayerByName(p.name) : undefined}
          disabled={!onSelectPlayerByName}
        >
          <div className="rmain">
            <div className="a">{playerDisplayName(p.name)}</div>
            <div className="b">vs {opponent}{p.saves > 1 ? ` · in ${p.saves} saves` : ''}</div>
          </div>
          <span className="rval pos">{p.goals}G {p.assists}A</span>
        </button>
      ))}
    </div>
  );
}

