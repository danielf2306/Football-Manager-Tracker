import * as React from 'react';
import { Sheet } from '@/src/components/ui/Sheet';
import { useFetch } from '../hooks/useFetch';
import { useToast } from '../hooks/ToastProvider';
import { fitImageToBudget } from '../lib/fitImage';
import { usePreferences } from '../hooks/PreferencesProvider';
import { competitionAccent } from '../lib/competitionColor';
import '../styles/sheets.css';
import '../styles/home.css';

/* ──────────────────────────────────────────────────────────────────────────
   StadiumDetailSheet — a venue's full record in the Broadcast layout: a blue
   record hero, the FM / home / away / neutral / real-world / combined
   aggregates as KPI blocks, first + last visit, the best and worst result at
   the ground, a per-competition split, then the match list (each row drills
   into MatchDetailSheet).

   The request is scoped by `saveId` when the caller knows it, so the numbers
   here line up with the stadium rows on the Records tab; `teamName` is the
   wider fallback (every save managed at that club).

   Both the ground's own details (city / country / capacity / home club) and
   its manually-entered real-world record are editable from the Edit panel.
   ────────────────────────────────────────────────────────────────────── */

type Aggregate = {
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  cleanSheets?: number;
  winRate: number;
};

type StadiumMatch = {
  id: number;
  opponent: string;
  competition: string;
  match_date: string | null;
  goals_for: number;
  goals_against: number;
  venue: 'home' | 'away' | 'neutral';
  season_id: number;
  season_name: string | null;
};

type CompetitionSplit = Aggregate & { competition: string };

type Response = {
  stadium: {
    id: number;
    name: string;
    city: string | null;
    country: string | null;
    capacity: number | null;
    team_name: string | null;
  };
  scope?: { saveId: number | null; teamName: string | null; kind: 'save' | 'team' | 'all' };
  image?: { hasImage: boolean; updatedAt: string | null; credit: string | null };
  fm: { all: Aggregate; home: Aggregate; away: Aggregate; neutral: Aggregate };
  realWorld: Aggregate & { notes?: string };
  combined: Aggregate;
  byCompetition?: CompetitionSplit[];
  timeline?: { firstVisit: string | null; lastVisit: string | null; seasons: string[] };
  extremes?: { biggestWin: StadiumMatch | null; heaviestDefeat: StadiumMatch | null };
  perMatch?: { goalsFor: number; goalsAgainst: number };
  matches: StadiumMatch[];
};

export type StadiumDetailSheetProps = {
  open: boolean;
  stadiumName: string | null;
  /** Optional — scopes the record to the active club when set. */
  teamName?: string | null;
  /** Optional — scopes the record to a single save. Takes precedence over teamName. */
  saveId?: number | null;
  onClose: () => void;
  onSelectMatch?: (id: number) => void;
};

export function StadiumDetailSheet({
  open,
  stadiumName,
  teamName,
  saveId,
  onClose,
  onSelectMatch,
}: StadiumDetailSheetProps) {
  const url = React.useMemo(() => {
    if (!open || !stadiumName) return null;
    const qs = new URLSearchParams();
    if (saveId !== null && saveId !== undefined) qs.set('saveId', String(saveId));
    else if (teamName) qs.set('team', teamName);
    const suffix = qs.toString();
    return `/api/stadiums/by-name/${encodeURIComponent(stadiumName)}/details${suffix ? `?${suffix}` : ''}`;
  }, [open, stadiumName, teamName, saveId]);

  const { data, loading, refetch } = useFetch<Response>(url, { persistKey: url ?? undefined });
  const [editing, setEditing] = React.useState(false);
  const [photoEditing, setPhotoEditing] = React.useState(false);

  // Close the editors whenever a different ground is opened.
  React.useEffect(() => { setEditing(false); setPhotoEditing(false); }, [stadiumName, open]);

  const location = data?.stadium?.city
    ? `${data.stadium.city}${data.stadium.country ? `, ${data.stadium.country}` : ''}`
    : data?.stadium?.country ?? null;
  const cap = data?.stadium?.capacity ? `${data.stadium.capacity.toLocaleString()} cap` : null;
  const sub = [location, cap].filter(Boolean).join(' · ') || (data ? `${data.matches?.length ?? 0} matches` : '');

  const { legacy } = usePreferences();
  return (
    <Sheet open={open} onClose={onClose} desktopWidth={480} ariaLabel="Stadium details">
      <div className="bcast">
        <div className={'rhero blue' + (legacy ? '' : ' sd-hero')}>
          <button type="button" className="bc-x" style={{ position: 'absolute', top: 12, right: 12 }} onClick={onClose} aria-label="Close">✕</button>
          <StadiumEmblem
            name={stadiumName}
            hasImage={!!data?.image?.hasImage}
            version={data?.image?.updatedAt ?? null}
            onEdit={stadiumName ? () => setPhotoEditing(true) : undefined}
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            {!legacy && <div className="rv-eyebrow">Stadium</div>}
            <div className="rt">{stadiumName ?? 'Stadium'}</div>
            <div className="rs">{sub}</div>
          </div>
        </div>

        {stadiumName && data && (
          <StadiumPhoto
            name={stadiumName}
            hasImage={!!data.image?.hasImage}
            version={data.image?.updatedAt ?? null}
            credit={data.image?.credit ?? null}
            onEdit={() => setPhotoEditing(true)}
          />
        )}

        {loading && !data ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>Loading…</div>
        ) : !data ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>Couldn't load this stadium's records.</div>
        ) : (
          <>
            <IdentityPanel
              stadium={data.stadium}
              editing={editing}
              onToggleEdit={() => setEditing((v) => !v)}
              onSaved={refetch}
            />

            {(editing || photoEditing) && stadiumName && (
              <PhotoPanel
                stadiumName={stadiumName}
                hasImage={!!data.image?.hasImage}
                credit={data.image?.credit ?? null}
                onSaved={refetch}
                onDone={() => setPhotoEditing(false)}
              />
            )}

            {editing && (
              <RealWorldPanel
                stadiumName={data.stadium.name}
                realWorld={data.realWorld}
                onSaved={refetch}
              />
            )}

            <AggBlock label="FM record" hint={scopeHint(data.scope)} agg={data.fm.all} tone="fm" />
            {data.fm.home.matches > 0 && <AggBlock label="Home venue" agg={data.fm.home} />}
            {data.fm.away.matches > 0 && <AggBlock label="Away venue" agg={data.fm.away} />}
            {data.fm.neutral.matches > 0 && <AggBlock label="Neutral venue" agg={data.fm.neutral} />}
            {data.realWorld.matches > 0 && <AggBlock label="Real world" agg={data.realWorld} />}
            {data.realWorld.matches > 0 && data.fm.all.matches > 0 && <AggBlock label="Combined" agg={data.combined} />}

            <VisitsBlock timeline={data.timeline} perMatch={data.perMatch} fm={data.fm.all} />

            <ExtremesBlock extremes={data.extremes} onSelectMatch={onSelectMatch} />

            <CompetitionsPanel rows={data.byCompetition} />

            <div className="panel">
              <div className="ph"><span className="pt">Matches<span className="ct">{data.matches.length}</span></span></div>
              {data.matches.slice(0, 50).map((m) => {
                const result = m.goals_for > m.goals_against ? 'w' : m.goals_for === m.goals_against ? 'd' : 'l';
                const tap = onSelectMatch ? () => onSelectMatch(m.id) : undefined;
                const Tag: any = tap ? 'button' : 'div';
                return (
                  <Tag key={m.id} type={tap ? 'button' : undefined} className="rrow" onClick={tap}>
                    <div className="rmain">
                      <div className="a">{m.venue === 'home' ? 'vs' : m.venue === 'neutral' ? 'v' : '@'} {m.opponent}</div>
                      <div className="b">
                        {m.competition}
                        {m.match_date && ` · ${formatDate(m.match_date)}`}
                        {m.season_name && ` · ${m.season_name}`}
                      </div>
                    </div>
                    <span className={`score-pill ${result}`}>{m.goals_for}–{m.goals_against}</span>
                  </Tag>
                );
              })}
              {data.matches.length === 0 && (
                <div className="hint" style={{ padding: '14px 13px', textAlign: 'center' }}>No matches recorded at this ground yet.</div>
              )}
              {data.matches.length > 50 && (
                <div className="hint" style={{ padding: '10px 13px', borderTop: '1px solid var(--line-soft)', textAlign: 'center' }}>
                  + {data.matches.length - 50} earlier matches
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}

/* ── The ground's photo ─────────────────────────────────────────────────── */

/** Image bytes come from their own endpoint, keyed by the upload timestamp so
 *  a new photo busts the cache instead of showing the old one. */
function stadiumImageSrc(name: string, version: string | null): string {
  const v = version ? `?v=${encodeURIComponent(version)}` : '';
  return `/api/stadiums/by-name/${encodeURIComponent(name)}/image${v}`;
}

/** The 60 px tile in the hero. Shows the ground's photo when it has one,
 *  the generic emoji when it doesn't — and either way it is the quickest
 *  route to changing the picture. */
function StadiumEmblem({
  name,
  hasImage,
  version,
  onEdit,
}: {
  name: string | null;
  hasImage: boolean;
  version: string | null;
  onEdit?: () => void;
}) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => { setFailed(false); }, [name, version]);
  const showPhoto = hasImage && !failed && name;

  const inner = showPhoto ? (
    <img
      src={stadiumImageSrc(name!, version)}
      alt=""
      onError={() => setFailed(true)}
      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
    />
  ) : (
    <span aria-hidden>🏟️</span>
  );

  if (!onEdit) return <div className="emblem" style={showPhoto ? { padding: 0, overflow: 'hidden' } : undefined}>{inner}</div>;
  return (
    <button
      type="button"
      className="emblem"
      onClick={onEdit}
      title={hasImage ? 'Change the photo' : 'Add a photo'}
      aria-label={hasImage ? 'Change the photo' : 'Add a photo'}
      style={{ padding: 0, overflow: 'hidden', cursor: 'pointer', font: 'inherit' }}
    >
      {inner}
    </button>
  );
}

/** The wide strip under the name. Deliberately shallow — the ground already
 *  has a thumbnail in the hero, so this is a band rather than a hero image.
 *  Tapping it opens the uploader; with no photo it becomes the invitation to
 *  add one. */
function StadiumPhoto({
  name,
  hasImage,
  version,
  credit,
  onEdit,
}: {
  name: string;
  hasImage: boolean;
  version: string | null;
  credit: string | null;
  onEdit: () => void;
}) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => { setFailed(false); }, [name, version]);

  if (!hasImage || failed) {
    return (
      <button
        type="button"
        onClick={onEdit}
        className="hint"
        style={{
          width: '100%', border: '1px dashed var(--line)', borderRadius: 12,
          background: 'var(--surface-2)', color: 'var(--ink-3)', cursor: 'pointer',
          padding: '11px 13px', textAlign: 'center', font: 'inherit', fontSize: 11.5,
        }}
      >
        📷 Add a photo of this ground
      </button>
    );
  }

  return (
    <figure style={{ margin: 0, position: 'relative', borderRadius: 12, overflow: 'hidden', border: '1px solid var(--line)', background: 'var(--surface-2)' }}>
      <button
        type="button"
        onClick={onEdit}
        title="Change the photo"
        style={{ display: 'block', width: '100%', padding: 0, border: 0, background: 'none', cursor: 'pointer' }}
      >
        <img
          src={stadiumImageSrc(name, version)}
          alt={name}
          onError={() => setFailed(true)}
          style={{ display: 'block', width: '100%', aspectRatio: '3 / 1', maxHeight: 170, objectFit: 'cover' }}
        />
      </button>
      <button
        type="button"
        onClick={onEdit}
        style={{
          position: 'absolute', right: 8, top: 8, height: 26, padding: '0 9px',
          borderRadius: 999, border: '1px solid rgba(255,255,255,.28)',
          background: 'rgba(0,0,0,.55)', color: '#fff', fontSize: 10.5, fontWeight: 800,
          letterSpacing: '.04em', cursor: 'pointer', backdropFilter: 'blur(4px)',
        }}
      >
        Change
      </button>
      {credit && (
        <figcaption className="hint" style={{ padding: '6px 11px', borderTop: '1px solid var(--line-soft)' }}>{credit}</figcaption>
      )}
    </figure>
  );
}

function PhotoPanel({
  stadiumName,
  hasImage,
  credit,
  onSaved,
  onDone,
}: {
  stadiumName: string;
  hasImage: boolean;
  credit: string | null;
  onSaved: () => void;
  /** Present when the panel was opened by tapping the picture, so it can
   *  close itself again once the job is done. */
  onDone?: () => void;
}) {
  const { showToast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const [creditText, setCreditText] = React.useState(credit ?? '');
  const fileRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => { setCreditText(credit ?? ''); }, [stadiumName, credit]);

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const dataUrl = await fitImageToBudget(file, { maxDim: 1600, maxBytes: 600 * 1024 });
      const res = await fetch(`/api/stadiums/by-name/${encodeURIComponent(stadiumName)}/image`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image_data_url: dataUrl, credit: creditText }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Upload failed');
      showToast({ tone: 'success', message: 'Stadium photo saved' });
      onSaved();
      onDone?.();
    } catch (e: any) {
      showToast({ tone: 'error', message: e?.message || 'Upload failed' });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const saveCredit = async () => {
    setBusy(true);
    try {
      // Sending no image_data_url updates just the caption, leaving the
      // stored bytes where they are.
      const res = await fetch(`/api/stadiums/by-name/${encodeURIComponent(stadiumName)}/image`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credit: creditText }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Save failed');
      showToast({ tone: 'success', message: 'Caption saved' });
      onSaved();
    } catch (e: any) {
      showToast({ tone: 'error', message: e?.message || 'Save failed' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/stadiums/by-name/${encodeURIComponent(stadiumName)}/image`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Remove failed');
      showToast({ tone: 'success', message: 'Photo removed' });
      onSaved();
    } catch (e: any) {
      showToast({ tone: 'error', message: e?.message || 'Remove failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <div className="ph">
        <span className="pt">Photo</span>
        {onDone && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ width: 'auto', padding: '0 12px', marginLeft: 'auto' }}
            onClick={onDone}
          >
            Done
          </button>
        )}
      </div>
      <div style={{ padding: 13, display: 'flex', flexDirection: 'column', gap: 11 }}>
        <div className="note info">
          <span className="i">&#8505;&#65038;</span>
          <span>Pick a picture of the ground. It is resized and compressed here before upload, so a phone photo is fine.</span>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }}
        />
        <div className="grp">
          <span className="gl">Caption<span className="opt">optional</span></span>
          <input
            className="field"
            value={creditText}
            onChange={(e) => setCreditText(e.target.value)}
            placeholder="e.g. Sammy Ofer Stadium, 2025"
            maxLength={300}
          />
        </div>
        <button type="button" className="btn btn-pri btn-sm" onClick={() => fileRef.current?.click()} disabled={busy}>
          {busy ? 'Working…' : hasImage ? 'Replace photo' : 'Upload photo'}
        </button>
        {hasImage && (
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={saveCredit} disabled={busy}>Save caption</button>
            <button type="button" className="btn btn-danger btn-sm" onClick={remove} disabled={busy}>Remove photo</button>
          </>
        )}
      </div>
    </div>
  );
}

/* ── The ground's own details, with an inline editor ────────────────────── */

function IdentityPanel({
  stadium,
  editing,
  onToggleEdit,
  onSaved,
}: {
  stadium: Response['stadium'];
  editing: boolean;
  onToggleEdit: () => void;
  onSaved: () => void;
}) {
  const { showToast } = useToast();
  const [city, setCity] = React.useState(stadium.city ?? '');
  const [country, setCountry] = React.useState(stadium.country ?? '');
  const [capacity, setCapacity] = React.useState(stadium.capacity != null ? String(stadium.capacity) : '');
  const [club, setClub] = React.useState(stadium.team_name ?? '');
  const [saving, setSaving] = React.useState(false);

  // Re-seed the form whenever the underlying row changes (another ground, or
  // a refetch after a save).
  React.useEffect(() => {
    setCity(stadium.city ?? '');
    setCountry(stadium.country ?? '');
    setCapacity(stadium.capacity != null ? String(stadium.capacity) : '');
    setClub(stadium.team_name ?? '');
  }, [stadium.id, stadium.city, stadium.country, stadium.capacity, stadium.team_name]);

  const save = async () => {
    const trimmed = capacity.trim();
    if (trimmed !== '' && (!/^\d+$/.test(trimmed) || Number(trimmed) < 0)) {
      showToast({ tone: 'error', message: 'Capacity must be a whole number' });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/stadiums/by-name/${encodeURIComponent(stadium.name)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ city, country, capacity: trimmed, team_name: club }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Save failed');
      showToast({ tone: 'success', message: 'Stadium details saved' });
      onSaved();
      onToggleEdit();
    } catch (e: any) {
      showToast({ tone: 'error', message: e?.message || 'Save failed' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="panel">
      <div className="ph">
        <span className="pt">Ground</span>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          style={{ width: 'auto', padding: '0 12px', marginLeft: 'auto' }}
          onClick={onToggleEdit}
        >
          {editing ? 'Done' : 'Edit'}
        </button>
      </div>

      {!editing ? (
        <div className="list">
          <div className="li"><span className="k">City</span><span className="v">{stadium.city || '—'}</span></div>
          <div className="li"><span className="k">Country</span><span className="v">{stadium.country || '—'}</span></div>
          <div className="li">
            <span className="k">Capacity</span>
            <span className="v">{stadium.capacity != null ? stadium.capacity.toLocaleString() : '—'}</span>
          </div>
          <div className="li"><span className="k">Home club</span><span className="v">{stadium.team_name || '—'}</span></div>
        </div>
      ) : (
        <div style={{ padding: 13, display: 'flex', flexDirection: 'column', gap: 11 }}>
          <div className="grp">
            <span className="gl">City</span>
            <input className="field" value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Haifa" />
          </div>
          <div className="grp">
            <span className="gl">Country</span>
            <input className="field" value={country} onChange={(e) => setCountry(e.target.value)} placeholder="e.g. Israel" />
          </div>
          <div className="grp">
            <span className="gl">Capacity<span className="opt">seats</span></span>
            <input
              className="field"
              value={capacity}
              onChange={(e) => setCapacity(e.target.value.replace(/[^\d]/g, ''))}
              inputMode="numeric"
              placeholder="e.g. 30870"
            />
          </div>
          <div className="grp">
            <span className="gl">Home club</span>
            <input className="field" value={club} onChange={(e) => setClub(e.target.value)} placeholder="e.g. Maccabi Haifa" />
          </div>
          <button type="button" className="btn btn-pri btn-sm" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save ground details'}
          </button>
        </div>
      )}
    </div>
  );
}

/* ── Manually-entered real-world record ────────────────────────────────── */

function RealWorldPanel({
  stadiumName,
  realWorld,
  onSaved,
}: {
  stadiumName: string;
  realWorld: Response['realWorld'];
  onSaved: () => void;
}) {
  const { showToast } = useToast();
  const num = (v: number | undefined) => (v ? String(v) : '');
  const [wins, setWins] = React.useState(num(realWorld.wins));
  const [draws, setDraws] = React.useState(num(realWorld.draws));
  const [losses, setLosses] = React.useState(num(realWorld.losses));
  const [gf, setGf] = React.useState(num(realWorld.goalsFor));
  const [ga, setGa] = React.useState(num(realWorld.goalsAgainst));
  const [notes, setNotes] = React.useState(realWorld.notes ?? '');
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    setWins(num(realWorld.wins));
    setDraws(num(realWorld.draws));
    setLosses(num(realWorld.losses));
    setGf(num(realWorld.goalsFor));
    setGa(num(realWorld.goalsAgainst));
    setNotes(realWorld.notes ?? '');
  }, [stadiumName, realWorld.wins, realWorld.draws, realWorld.losses, realWorld.goalsFor, realWorld.goalsAgainst, realWorld.notes]);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/stadiums/by-name/${encodeURIComponent(stadiumName)}/real-world`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wins: Number(wins) || 0,
          draws: Number(draws) || 0,
          losses: Number(losses) || 0,
          goalsFor: Number(gf) || 0,
          goalsAgainst: Number(ga) || 0,
          notes,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Save failed');
      showToast({ tone: 'success', message: 'Real-world record saved' });
      onSaved();
    } catch (e: any) {
      showToast({ tone: 'error', message: e?.message || 'Save failed' });
    } finally {
      setSaving(false);
    }
  };

  const digits = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) =>
    set(e.target.value.replace(/[^\d]/g, ''));

  return (
    <div className="panel">
      <div className="ph"><span className="pt">Real-world record</span></div>
      <div style={{ padding: 13, display: 'flex', flexDirection: 'column', gap: 11 }}>
        <div className="note info">
          <span className="i">ℹ︎</span>
          <span>Results you played at this ground outside the save. Added on top of the FM record in the Combined block.</span>
        </div>
        <div className="kpis c3">
          <div className="grp">
            <span className="gl">Wins</span>
            <input className="field" value={wins} onChange={digits(setWins)} inputMode="numeric" placeholder="0" />
          </div>
          <div className="grp">
            <span className="gl">Draws</span>
            <input className="field" value={draws} onChange={digits(setDraws)} inputMode="numeric" placeholder="0" />
          </div>
          <div className="grp">
            <span className="gl">Losses</span>
            <input className="field" value={losses} onChange={digits(setLosses)} inputMode="numeric" placeholder="0" />
          </div>
        </div>
        <div className="kpis two">
          <div className="grp">
            <span className="gl">Goals for</span>
            <input className="field" value={gf} onChange={digits(setGf)} inputMode="numeric" placeholder="0" />
          </div>
          <div className="grp">
            <span className="gl">Goals against</span>
            <input className="field" value={ga} onChange={digits(setGa)} inputMode="numeric" placeholder="0" />
          </div>
        </div>
        <div className="grp">
          <span className="gl">Notes<span className="opt">optional</span></span>
          <textarea className="field" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything worth remembering about this ground" />
        </div>
        <button type="button" className="btn btn-pri btn-sm" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save real-world record'}
        </button>
      </div>
    </div>
  );
}

/* ── First / last visit + scoring rate ──────────────────────────────────── */

function VisitsBlock({
  timeline,
  perMatch,
  fm,
}: {
  timeline: Response['timeline'];
  perMatch: Response['perMatch'];
  fm: Aggregate;
}) {
  if (!timeline || fm.matches === 0) return null;
  const seasons = timeline.seasons ?? [];
  return (
    <div className="grp">
      <span className="gl">Visits</span>
      <div className="list">
        <div className="li">
          <span className="k">First visit</span>
          <span className="v">{timeline.firstVisit ? formatDate(timeline.firstVisit) : '—'}</span>
        </div>
        <div className="li">
          <span className="k">Last visit</span>
          <span className="v">{timeline.lastVisit ? formatDate(timeline.lastVisit) : '—'}</span>
        </div>
        {seasons.length > 0 && (
          <div className="li">
            <span className="k">Seasons</span>
            <span className="v">{seasons.length === 1 ? seasons[0] : `${seasons.length} seasons`}</span>
          </div>
        )}
        {perMatch && (
          <div className="li">
            <span className="k">Goals per match</span>
            <span className="v">{perMatch.goalsFor} scored · {perMatch.goalsAgainst} conceded</span>
          </div>
        )}
        {typeof fm.cleanSheets === 'number' && (
          <div className="li">
            <span className="k">Clean sheets</span>
            <span className="v">{fm.cleanSheets}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Best and worst result at the ground ───────────────────────────────── */

function ExtremesBlock({
  extremes,
  onSelectMatch,
}: {
  extremes: Response['extremes'];
  onSelectMatch?: (id: number) => void;
}) {
  if (!extremes) return null;
  const { biggestWin, heaviestDefeat } = extremes;
  if (!biggestWin && !heaviestDefeat) return null;

  const row = (label: string, m: StadiumMatch | null, tone: 'w' | 'l') => {
    if (!m) return null;
    const tap = onSelectMatch ? () => onSelectMatch(m.id) : undefined;
    const Tag: any = tap ? 'button' : 'div';
    return (
      <Tag type={tap ? 'button' : undefined} className="rrow" onClick={tap}>
        <div className="rmain">
          <div className="a">{label}</div>
          <div className="b">
            {m.venue === 'home' ? 'vs' : m.venue === 'neutral' ? 'v' : '@'} {m.opponent}
            {m.match_date && ` · ${formatDate(m.match_date)}`}
          </div>
        </div>
        <span className={`score-pill ${tone}`}>{m.goals_for}–{m.goals_against}</span>
      </Tag>
    );
  };

  return (
    <div className="panel">
      <div className="ph"><span className="pt">Best &amp; worst</span></div>
      {row('Biggest win', biggestWin, 'w')}
      {row('Heaviest defeat', heaviestDefeat, 'l')}
    </div>
  );
}

/* ── Per-competition split ─────────────────────────────────────────────── */

function CompetitionsPanel({ rows }: { rows: CompetitionSplit[] | undefined }) {
  const { legacy } = usePreferences();
  if (!rows || rows.length < 2) return null;
  return (
    <div className="panel">
      <div className="ph"><span className="pt">By competition<span className="ct">{rows.length}</span></span></div>
      <div className="list">
        {rows.map((r) => (
          <div className="li" key={r.competition}>
            <span className="k" style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {!legacy && <i className="sd-dot" style={{ background: competitionAccent(r.competition) }} />}
              {r.competition}
            </span>
            <span className="v" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {r.matches} · {r.wins}-{r.draws}-{r.losses} · {r.winRate}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function AggBlock({ label, hint, agg, tone }: { label: string; hint?: string; agg: Aggregate; tone?: 'fm' }) {
  const { legacy } = usePreferences();
  return (
    <div className={'grp' + (!legacy && tone ? ' sd-' + tone : '')}>
      <span className="gl">{label}{hint && <span className="opt">{hint}</span>}</span>
      <div className="kpis four">
        <div className="kpi"><div className="v">{agg.matches}</div><div className="l">Played</div></div>
        <div className="kpi"><div className="v">{agg.wins}–{agg.draws}–{agg.losses}</div><div className="l">W–D–L</div></div>
        <div className="kpi"><div className="v">{agg.goalsFor}–{agg.goalsAgainst}</div><div className="l">Goals</div></div>
        <div className="kpi"><div className="v blue">{agg.winRate}%</div><div className="l">Win</div></div>
      </div>
    </div>
  );
}

/** What the FM aggregates actually cover, so a sheet opened from a
 *  season-scoped table doesn't read as a mismatch. */
function scopeHint(scope: Response['scope']): string {
  if (!scope) return 'all seasons';
  if (scope.kind === 'save') return 'all seasons in this save';
  if (scope.kind === 'team' && scope.teamName) return `all seasons at ${scope.teamName}`;
  return 'every save';
}

function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
}
