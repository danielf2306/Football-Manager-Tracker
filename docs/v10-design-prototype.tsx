import React, { useState } from 'react';
import {
  Home, Calendar, Users, BarChart3, Trophy, ChevronLeft, Star, Flame,
  TrendingUp, Plane, MapPin, Target, Award, X,
} from 'lucide-react';

/* ═══════════════════════════════════════════════════════════════════════════
   FM TRACKER — V10 DESIGN PROTOTYPE (self-contained for Claude Design)

   This single file mirrors the V10 app's main screens with MOCK DATA so the
   whole visual language can be redesigned in one place. No project imports,
   no API — everything is inline. Edit freely: colours/spacing/typography are
   driven by the DESIGN TOKENS block right below.

   Screens: Home · Matches · Match detail · Squad · Player profile · Statistics
   ═════════════════════════════════════════════════════════════════════════ */

/* ─── DESIGN TOKENS — edit these first ──────────────────────────────────── */
const T = {
  bg: '#07070d',          // app background
  surface: '#12121c',     // cards
  surface2: '#0c0c14',    // nested / inputs
  border: '#1f2030',
  borderHover: '#2a2a3a',
  text: '#f3f4f6',
  muted: '#9ca3af',
  dim: '#6b7280',
  team: '#16a34a',        // team accent (this club = emerald)
  teamText: '#34d399',
  teamSoft: 'rgba(22,163,74,0.12)',
  teamBorder: 'rgba(22,163,74,0.35)',
  pos: '#34d399',
  neg: '#fb7185',
  gold: '#fbbf24',
  sky: '#38bdf8',
  radius: 16,
};

/* ─── MOCK DATA ─────────────────────────────────────────────────────────── */
const CLUB = { name: 'Maccabi Haifa', short: 'MCH' };

const MATCHES = [
  { id: 1, opp: 'Beitar', comp: 'Ligat HaAl', venue: 'home', gf: 3, ga: 1, date: '2024-09-14', poss: 61, xg: 2.4, shots: 16, sot: 8, players: [
    { name: 'D. Cohen', pos: 'ATT', g: 2, a: 0, r: 8.6, yc: 0 },
    { name: 'A. Levi', pos: 'MID', g: 1, a: 1, r: 8.1, yc: 0 },
    { name: 'Y. Katan', pos: 'MID', g: 0, a: 2, r: 7.8, yc: 1 },
    { name: 'R. Atar', pos: 'DEF', g: 0, a: 0, r: 7.2, yc: 0 },
    { name: 'N. David', pos: 'GK', g: 0, a: 0, r: 7.0, yc: 0 },
    { name: 'M. Haziza', pos: 'DEF', g: 0, a: 0, r: 6.8, yc: 1 },
  ] },
  { id: 2, opp: 'Hapoel TA', comp: 'Ligat HaAl', venue: 'away', gf: 1, ga: 1, date: '2024-09-21', poss: 48, xg: 1.1, shots: 9, sot: 3, players: [] },
  { id: 3, opp: 'PSG', comp: 'Champions League', venue: 'away', gf: 0, ga: 2, date: '2024-09-25', poss: 39, xg: 0.7, shots: 6, sot: 2, players: [] },
  { id: 4, opp: 'Ashdod', comp: 'Ligat HaAl', venue: 'home', gf: 4, ga: 0, date: '2024-09-29', poss: 64, xg: 3.1, shots: 19, sot: 11, players: [] },
];

const SQUAD = [
  { name: 'D. Cohen', pos: 'ATT', shirt: 9, apps: 12, g: 11, a: 3, r: 8.2, youth: false },
  { name: 'A. Levi', pos: 'MID', shirt: 8, apps: 12, g: 5, a: 7, r: 7.7, youth: false },
  { name: 'Y. Katan', pos: 'MID', shirt: 7, apps: 11, g: 2, a: 8, r: 7.6, youth: true },
  { name: 'R. Atar', pos: 'DEF', shirt: 3, apps: 12, g: 1, a: 1, r: 7.3, youth: false },
  { name: 'N. David', pos: 'GK', shirt: 1, apps: 12, g: 0, a: 0, r: 7.1, youth: false },
];

const PLAYER = {
  name: 'D. Cohen', pos: 'ATT', shirt: 9, age: 24, youth: false,
  career: { apps: 86, goals: 61, assists: 14, rating: 7.9, seasons: 3 },
  seasons: [
    { name: '2022/23', apps: 30, g: 19, a: 4, r: 7.6 },
    { name: '2023/24', apps: 34, g: 24, a: 5, r: 7.9 },
    { name: '2024/25', apps: 22, g: 18, a: 5, r: 8.2 },
  ],
  debut: { opp: 'Bnei Sakhnin', date: '2022-08-20', age: 21 },
  clutch: { late: 7, wins: 31, pens: 5 },
  milestones: ['1 Goal', '10 Goals', '25 Goals', '50 Goals', '100 Apps'],
  transfers: [
    { type: 'Youth', club: 'Academy', fee: '—', season: '2021/22' },
    { type: 'Bought', club: 'Hapoel BS', fee: '£1.8M', season: '2022/23' },
  ],
};

const RATINGS_HIST = [2, 5, 9, 14, 11, 6, 3]; // <6 .. 8.5+
const RATING_LABELS = ['<6', '6.0', '6.5', '7.0', '7.5', '8.0', '8.5+'];

/* ─── PRIMITIVES ────────────────────────────────────────────────────────── */
function Tile({ children, className = '', pad = true }) {
  return (
    <div
      className={className}
      style={{
        background: T.surface, border: `1px solid ${T.border}`,
        borderRadius: 14, padding: pad ? 14 : 0, overflow: 'hidden',
      }}
    >
      {children}
    </div>
  );
}
function Label({ children }) {
  return (
    <p style={{ fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase', color: T.dim, fontWeight: 600, marginBottom: 8 }}>
      {children}
    </p>
  );
}
function Chip({ children, color = T.muted, bg = T.surface2, border = T.border }) {
  return (
    <span style={{ fontSize: 10, fontWeight: 600, padding: '4px 8px', borderRadius: 8, color, background: bg, border: `1px solid ${border}` }}>
      {children}
    </span>
  );
}
function ratingColor(r) { return r >= 7.5 ? T.teamText : r >= 7 ? T.text : r >= 6 ? T.gold : T.neg; }
function ResultPill({ gf, ga }) {
  const res = gf > ga ? 'W' : gf < ga ? 'L' : 'D';
  const c = res === 'W' ? T.pos : res === 'L' ? T.neg : T.dim;
  return <span style={{ color: c, fontWeight: 800, fontSize: 12 }}>{res}</span>;
}

/* ─── SCREENS ───────────────────────────────────────────────────────────── */
function HomeScreen({ onMatch }) {
  const last = MATCHES[3];
  const kpis = [
    { label: 'Played', v: 12 }, { label: 'Won', v: 8 }, { label: 'Drawn', v: 2 },
    { label: 'Lost', v: 2 }, { label: 'GF', v: 27 }, { label: 'GA', v: 9 },
  ];
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {/* Last match hero */}
      <div style={{ background: `linear-gradient(135deg, ${T.teamSoft}, transparent)`, border: `1px solid ${T.teamBorder}`, borderRadius: 16, padding: 18 }}>
        <Label>Last match · {last.comp}</Label>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ flex: 1, textAlign: 'right' }}>
            <p style={{ fontWeight: 700, color: T.text }}>{CLUB.name}</p>
            <p style={{ fontSize: 10, color: T.dim }}>Home</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 34, fontWeight: 800, color: T.text }}>{last.gf}</span>
            <span style={{ color: T.dim }}>–</span>
            <span style={{ fontSize: 34, fontWeight: 800, color: T.text }}>{last.ga}</span>
          </div>
          <div style={{ flex: 1 }}>
            <p style={{ fontWeight: 700, color: T.text }}>{last.opp}</p>
            <p style={{ fontSize: 10, color: T.dim }}>Away</p>
          </div>
        </div>
        <button onClick={() => onMatch(last.id)} style={{ marginTop: 12, width: '100%', padding: '8px', borderRadius: 10, background: T.team, color: '#fff', fontSize: 12, fontWeight: 700, border: 'none', cursor: 'pointer' }}>
          View match →
        </button>
      </div>

      {/* KPI grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 8 }}>
        {kpis.map((k) => (
          <Tile key={k.label} className="text-center">
            <p style={{ fontSize: 9, color: T.dim, textTransform: 'uppercase', letterSpacing: '0.1em' }}>{k.label}</p>
            <p style={{ fontSize: 22, fontWeight: 800, color: T.text, marginTop: 2 }}>{k.v}</p>
          </Tile>
        ))}
      </div>

      {/* Trophy strip */}
      <Tile>
        <Label>Season honours</Label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {['🏆 League leaders', '🥇 9-match unbeaten', '🎯 Top attack'].map((t) => (
            <Chip key={t} color={T.gold} bg="rgba(251,191,36,0.1)" border="rgba(251,191,36,0.3)">{t}</Chip>
          ))}
        </div>
      </Tile>
    </div>
  );
}

function MatchesScreen({ onMatch }) {
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <Label>Matches · {MATCHES.length}</Label>
      {MATCHES.map((m) => (
        <button key={m.id} onClick={() => onMatch(m.id)} style={{ textAlign: 'left', cursor: 'pointer', background: T.surface, border: `1px solid ${T.border}`, borderRadius: 12, padding: 12, display: 'flex', alignItems: 'center', gap: 12 }}>
          <ResultPill gf={m.gf} ga={m.ga} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ fontSize: 14, color: T.text, fontWeight: 600 }}>
              {m.venue === 'home' ? 'vs' : '@'} {m.opp}
            </p>
            <p style={{ fontSize: 10, color: T.dim }}>{m.comp} · {m.date}</p>
          </div>
          <span style={{ fontSize: 16, fontWeight: 800, color: T.text, fontVariantNumeric: 'tabular-nums' }}>{m.gf}-{m.ga}</span>
        </button>
      ))}
    </div>
  );
}

function MatchDetailScreen({ id, onBack }) {
  const m = MATCHES.find((x) => x.id === id) || MATCHES[0];
  const squad = [...(m.players || [])].sort((a, b) => b.r - a.r);
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <button onClick={onBack} style={{ display: 'flex', alignItems: 'center', gap: 4, color: T.muted, background: 'none', border: 'none', cursor: 'pointer', fontSize: 12 }}>
        <ChevronLeft size={14} /> Matches
      </button>

      {/* Scoreline */}
      <div style={{ background: `linear-gradient(135deg, ${m.gf > m.ga ? 'rgba(52,211,153,0.12)' : 'rgba(251,113,133,0.12)'}, transparent)`, border: `1px solid ${T.border}`, borderRadius: 16, padding: 18, textAlign: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: T.text }}>{CLUB.name}</span>
          <span style={{ fontSize: 30, fontWeight: 800, color: T.text }}>{m.gf} – {m.ga}</span>
          <span style={{ fontSize: 14, fontWeight: 600, color: T.text }}>{m.opp}</span>
        </div>
        <p style={{ fontSize: 11, color: T.dim, marginTop: 8 }}>{m.comp} · {m.date} · {m.venue}</p>
      </div>

      {/* Team performance */}
      <div>
        <Label>Team performance</Label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {[['Possession', m.poss + '%'], ['xG', m.xg], ['Shots (on tgt)', `${m.shots} (${m.sot})`], ['Result', m.gf > m.ga ? 'Win' : m.gf < m.ga ? 'Loss' : 'Draw']].map(([l, v]) => (
            <Tile key={l}><div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ fontSize: 12, color: T.dim }}>{l}</span><span style={{ fontSize: 12, color: T.text, fontWeight: 700 }}>{v}</span></div></Tile>
          ))}
        </div>
      </div>

      {/* FULL squad (was capped at top-5 before the fix) */}
      <div>
        <Label>Squad ({squad.length})</Label>
        <Tile pad={false}>
          {squad.map((p, i) => (
            <div key={p.name} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderTop: i ? `1px solid ${T.border}` : 'none' }}>
              <Chip color={T.teamText} bg={T.teamSoft} border={T.teamBorder}>{p.pos}</Chip>
              <span style={{ flex: 1, fontSize: 13, color: T.text }}>{p.name}</span>
              <span style={{ fontSize: 11, color: T.dim }}>
                {p.g > 0 && <b style={{ color: T.teamText }}>{p.g}G </b>}
                {p.a > 0 && `${p.a}A `}
                {p.yc > 0 && '🟨'}
              </span>
              <span style={{ fontSize: 13, fontWeight: 800, color: ratingColor(p.r), width: 34, textAlign: 'right' }}>{p.r.toFixed(1)}</span>
            </div>
          ))}
        </Tile>
      </div>
    </div>
  );
}

function SquadScreen({ onPlayer }) {
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <Label>Squad · {SQUAD.length}</Label>
      {SQUAD.map((p) => (
        <button key={p.name} onClick={() => onPlayer(p.name)} style={{ textAlign: 'left', cursor: 'pointer', background: T.surface, border: `1px solid ${T.border}`, borderRadius: 12, padding: 12, display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 30, height: 36, borderRadius: 8, background: T.teamSoft, border: `1px solid ${T.teamBorder}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 13, color: T.teamText }}>{p.shirt}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ fontSize: 14, color: T.text, fontWeight: 600 }}>
              {p.name}{p.youth && <span style={{ marginLeft: 6, fontSize: 9, color: T.sky, background: 'rgba(56,189,248,0.12)', border: '1px solid rgba(56,189,248,0.3)', borderRadius: 5, padding: '1px 5px' }}>Youth</span>}
            </p>
            <p style={{ fontSize: 10, color: T.dim }}>{p.pos} · {p.apps} apps</p>
          </div>
          <span style={{ fontSize: 11, color: T.dim }}><b style={{ color: T.teamText }}>{p.g}G</b> {p.a}A</span>
          <span style={{ fontSize: 14, fontWeight: 800, color: ratingColor(p.r) }}>{p.r.toFixed(1)}</span>
        </button>
      ))}
    </div>
  );
}

function PlayerScreen({ onBack }) {
  const p = PLAYER;
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <button onClick={onBack} style={{ display: 'flex', alignItems: 'center', gap: 4, color: T.muted, background: 'none', border: 'none', cursor: 'pointer', fontSize: 12 }}>
        <ChevronLeft size={14} /> Squad
      </button>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ width: 40, height: 48, borderRadius: 10, background: T.teamSoft, border: `1px solid ${T.teamBorder}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 18, color: T.teamText }}>{p.shirt}</div>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 800, color: T.text, margin: 0 }}>{p.name}</h2>
          <p style={{ fontSize: 12, color: T.dim, margin: 0 }}>{p.pos} · age {p.age}</p>
        </div>
      </div>

      {/* Career tiles */}
      <div>
        <Label>Career · {p.career.seasons} seasons</Label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 8 }}>
          {[['Apps', p.career.apps, false], ['Goals', p.career.goals, true], ['Assists', p.career.assists, true], ['Rating', p.career.rating, true]].map(([l, v, hl]) => (
            <Tile key={l} className="text-center">
              <p style={{ fontSize: 9, color: T.dim, textTransform: 'uppercase', letterSpacing: '0.1em' }}>{l}</p>
              <p style={{ fontSize: 18, fontWeight: 800, color: hl ? T.teamText : T.text, marginTop: 2 }}>{v}</p>
            </Tile>
          ))}
        </div>
      </div>

      {/* Debut + clutch */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <Tile>
          <p style={{ fontSize: 9, color: T.dim, textTransform: 'uppercase' }}>Debut</p>
          <p style={{ fontSize: 13, color: T.text, fontWeight: 600 }}>vs {p.debut.opp}</p>
          <p style={{ fontSize: 10, color: T.dim }}>{p.debut.date} · age {p.debut.age}</p>
        </Tile>
        <Tile>
          <p style={{ fontSize: 9, color: T.dim, textTransform: 'uppercase' }}>Clutch</p>
          <p style={{ fontSize: 13, color: T.text }}>
            <b style={{ color: T.gold }}>{p.clutch.late}</b> late · <b style={{ color: T.teamText }}>{p.clutch.wins}</b> in wins · {p.clutch.pens} pens
          </p>
        </Tile>
      </div>

      {/* Milestones */}
      <div>
        <Label>Milestones</Label>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {p.milestones.map((m) => <Chip key={m} color={T.teamText} bg={T.teamSoft} border={T.teamBorder}>{m}</Chip>)}
        </div>
      </div>

      {/* Season by season */}
      <div>
        <Label>Season by season</Label>
        <Tile pad={false}>
          {p.seasons.map((s, i) => (
            <div key={s.name} style={{ display: 'grid', gridTemplateColumns: '1fr 50px 40px 40px 50px', gap: 6, padding: '10px 12px', borderTop: i ? `1px solid ${T.border}` : 'none', alignItems: 'center' }}>
              <span style={{ fontSize: 13, color: T.text }}>{s.name}</span>
              <span style={{ fontSize: 13, color: T.muted, textAlign: 'right' }}>{s.apps}</span>
              <span style={{ fontSize: 13, color: T.teamText, fontWeight: 600, textAlign: 'right' }}>{s.g}</span>
              <span style={{ fontSize: 13, color: T.text, textAlign: 'right' }}>{s.a}</span>
              <span style={{ fontSize: 13, color: ratingColor(s.r), fontWeight: 700, textAlign: 'right' }}>{s.r.toFixed(2)}</span>
            </div>
          ))}
        </Tile>
      </div>

      {/* Transfers */}
      <div>
        <Label>Transfers</Label>
        <Tile pad={false}>
          {p.transfers.map((t, i) => {
            const arrival = ['Bought', 'Free', 'Loan', 'Youth'].includes(t.type);
            return (
              <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderTop: i ? `1px solid ${T.border}` : 'none' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Chip color={arrival ? T.teamText : T.neg} bg={arrival ? T.teamSoft : 'rgba(251,113,133,0.12)'} border={arrival ? T.teamBorder : 'rgba(251,113,133,0.3)'}>{t.type}</Chip>
                  <span style={{ fontSize: 12, color: T.muted }}>{t.club}</span>
                </div>
                <span style={{ fontSize: 11, color: T.dim }}>{t.fee} · {t.season}</span>
              </div>
            );
          })}
        </Tile>
      </div>
    </div>
  );
}

function StatsScreen() {
  const maxH = Math.max(...RATINGS_HIST);
  const hot = [
    { name: 'D. Cohen', avg: 8.4, g: 5, a: 1, heat: 110 },
    { name: 'A. Levi', avg: 7.9, g: 2, a: 4, heat: 91 },
    { name: 'Y. Katan', avg: 7.6, g: 1, a: 5, heat: 84 },
  ];
  const maxHeat = hot[0].heat;
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {/* Headline metrics */}
      <div>
        <Label>Headline metrics</Label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 8 }}>
          {[['Poss', '58%'], ['xG', '2.1'], ['Conv', '19%'], ['OPPDA', '9.4']].map(([l, v]) => (
            <Tile key={l} className="text-center">
              <p style={{ fontSize: 9, color: T.dim, textTransform: 'uppercase' }}>{l}</p>
              <p style={{ fontSize: 18, fontWeight: 800, color: T.text }}>{v}</p>
            </Tile>
          ))}
        </div>
      </div>

      {/* Ratings distribution */}
      <div>
        <Label>Ratings distribution</Label>
        <Tile>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 110 }}>
            {RATINGS_HIST.map((c, i) => (
              <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
                <span style={{ fontSize: 9, color: T.dim }}>{c}</span>
                <div style={{ width: '100%', background: T.team, borderRadius: '3px 3px 0 0', height: `${(c / maxH) * 100}%` }} />
                <span style={{ fontSize: 9, color: T.dim }}>{RATING_LABELS[i]}</span>
              </div>
            ))}
          </div>
        </Tile>
      </div>

      {/* Hot players */}
      <div>
        <Label>Hot players · last 5</Label>
        <Tile pad={false}>
          {hot.map((p, i) => (
            <div key={p.name} style={{ display: 'grid', gridTemplateColumns: '18px 1fr auto', gap: 10, alignItems: 'center', padding: '10px 12px', borderTop: i ? `1px solid ${T.border}` : 'none' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: T.dim, textAlign: 'right' }}>{i + 1}</span>
              <div>
                <p style={{ fontSize: 13, color: T.text, fontWeight: 600, margin: 0 }}>{p.name}</p>
                <div style={{ height: 5, background: 'rgba(255,255,255,0.05)', borderRadius: 99, marginTop: 4, overflow: 'hidden' }}>
                  <div style={{ height: '100%', background: T.gold, width: `${(p.heat / maxHeat) * 100}%`, borderRadius: 99 }} />
                </div>
                <p style={{ fontSize: 10, color: T.dim, marginTop: 4 }}>
                  <b style={{ color: ratingColor(p.avg) }}>{p.avg}</b> avg · <b style={{ color: T.teamText }}>{p.g}G</b> {p.a}A
                </p>
              </div>
              <span style={{ fontSize: 14, fontWeight: 800, color: T.gold }}>{p.heat}</span>
            </div>
          ))}
        </Tile>
      </div>

      {/* Tactical DNA */}
      <div>
        <Label>Tactical DNA</Label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <Tile>
            <p style={{ fontSize: 9, color: T.pos, textTransform: 'uppercase' }}>Home</p>
            <p style={{ fontSize: 14, fontWeight: 700, color: T.text }}>5W 1D 0L</p>
          </Tile>
          <Tile>
            <p style={{ fontSize: 9, color: T.sky, textTransform: 'uppercase' }}>Away</p>
            <p style={{ fontSize: 14, fontWeight: 700, color: T.text }}>3W 1D 2L</p>
          </Tile>
        </div>
      </div>
    </div>
  );
}

/* ─── APP SHELL ─────────────────────────────────────────────────────────── */
const TABS = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'matches', label: 'Matches', icon: Calendar },
  { id: 'squad', label: 'Squad', icon: Users },
  { id: 'stats', label: 'Stats', icon: BarChart3 },
  { id: 'records', label: 'Records', icon: Trophy },
];

export default function App() {
  const [tab, setTab] = useState('home');
  const [matchId, setMatchId] = useState(null);
  const [playerOpen, setPlayerOpen] = useState(false);

  let screen;
  if (matchId != null) screen = <MatchDetailScreen id={matchId} onBack={() => setMatchId(null)} />;
  else if (playerOpen) screen = <PlayerScreen onBack={() => setPlayerOpen(false)} />;
  else if (tab === 'home') screen = <HomeScreen onMatch={setMatchId} />;
  else if (tab === 'matches') screen = <MatchesScreen onMatch={setMatchId} />;
  else if (tab === 'squad') screen = <SquadScreen onPlayer={() => setPlayerOpen(true)} />;
  else if (tab === 'stats') screen = <StatsScreen />;
  else screen = (
    <div style={{ textAlign: 'center', padding: 40, color: T.dim }}>
      <Trophy size={32} style={{ margin: '0 auto 8px' }} />
      <p>Records & Hall of Fame</p>
    </div>
  );

  return (
    <div style={{ minHeight: '100vh', background: T.bg, color: T.text, fontFamily: 'ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif' }}>
      {/* Top bar */}
      <header style={{ position: 'sticky', top: 0, zIndex: 10, background: `${T.bg}cc`, backdropFilter: 'blur(8px)', borderBottom: `1px solid ${T.border}`, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ width: 28, height: 28, borderRadius: 8, background: T.team, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 11, color: '#fff' }}>{CLUB.short}</div>
        <div style={{ flex: 1 }}>
          <p style={{ fontSize: 14, fontWeight: 700, margin: 0 }}>{CLUB.name}</p>
          <p style={{ fontSize: 10, color: T.dim, margin: 0 }}>2024/25 · Ligat HaAl</p>
        </div>
        <Star size={18} color={T.gold} />
      </header>

      {/* Body */}
      <main style={{ maxWidth: 720, margin: '0 auto', padding: '16px 12px 90px' }}>{screen}</main>

      {/* Bottom nav */}
      <nav style={{ position: 'fixed', bottom: 0, left: 0, right: 0, background: T.bg, borderTop: `1px solid ${T.border}`, display: 'flex' }}>
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id && matchId == null && !playerOpen;
          return (
            <button key={t.id} onClick={() => { setTab(t.id); setMatchId(null); setPlayerOpen(false); }}
              style={{ flex: 1, padding: '10px 0', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, color: active ? T.teamText : T.dim }}>
              <Icon size={20} />
              <span style={{ fontSize: 9, fontWeight: 600 }}>{t.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
