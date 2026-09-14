import * as React from 'react';
import { Sheet, SheetTitle } from '@/src/components/ui/Sheet';
import { useFetch } from '../hooks/useFetch';
import { useToast } from '../hooks/ToastProvider';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   StadiumDuplicatesSheet — review grounds the scan thinks are the same place
   under two names, and decide each one.

   Nothing here decides anything on its own. `matches.stadium` is free OCR
   text, so the same ground drifts into several spellings — but a club can
   also genuinely have two home grounds (a relocation, or European nights at
   a bigger stadium). The sheet therefore shows the evidence and asks:

     · pick which spelling survives (radio),
     · untick any name that does NOT belong in the merge,
     · merge, or say "not the same" — which is remembered, so the scan
       stops re-asking about that pair.

   Backed by /api/stadiums/duplicates (report only) plus the explicit
   /api/stadiums/merge and /api/stadiums/duplicates/dismiss calls.
   ────────────────────────────────────────────────────────────────────── */

type Member = {
  name: string;
  matches: number;
  homeMatches: number;
  clubs: string[];
  saveIds: number[];
  firstVisit: string | null;
  lastVisit: string | null;
  city: string | null;
  country: string | null;
  teamName: string | null;
};

type Pair = {
  pairKey: string;
  a: string;
  b: string;
  confidence: 'high' | 'medium' | 'low';
  reasons: string[];
  nameSimilarity: number;
  sharedHomeClubs: string[];
  homeSpellsOverlap: boolean | null;
};

type Group = {
  suggested: string;
  confidence: 'high' | 'medium' | 'low';
  members: Member[];
  reasons: string[];
  pairs: Pair[];
};

type Response = {
  scanned: number;
  count: number;
  groupCount: number;
  dismissed: number;
  reasonLabels: Record<string, string>;
  groups: Group[];
};

export type StadiumDuplicatesSheetProps = {
  open: boolean;
  onClose: () => void;
  /** Fired after any merge, so the grounds list behind can refetch. */
  onChanged?: () => void;
};

export function StadiumDuplicatesSheet({ open, onClose, onChanged }: StadiumDuplicatesSheetProps) {
  const { data, loading, refetch } = useFetch<Response>(
    open ? '/api/stadiums/duplicates' : null,
  );
  const { showToast } = useToast();
  const [busy, setBusy] = React.useState<string | null>(null);

  const groups = data?.groups ?? [];

  return (
    <Sheet open={open} onClose={onClose} desktopWidth={560} ariaLabel="Duplicate grounds">
      <div className="bcast">
        <div className="rhero gold">
          <button
            type="button"
            className="bc-x"
            style={{ position: 'absolute', top: 12, right: 12 }}
            onClick={onClose}
            aria-label="Close"
          >
            ✕
          </button>
          <div className="emblem" aria-hidden>🔎</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            {/* Radix wants a real DialogTitle inside the content, not just an
                aria-label on it, or it warns and screen readers get nothing. */}
            <SheetTitle className="rt">Duplicate grounds</SheetTitle>
            <div className="rs">
              {data
                ? `${data.groupCount} to review · ${data.scanned} grounds scanned`
                : 'Scanning your grounds'}
            </div>
          </div>
        </div>

        <div className="note info">
          <span className="i" aria-hidden>ℹ️</span>
          <span>
            Nothing is merged until you say so. A club really can have two home grounds,
            so check the evidence before merging — and use <b>Not the same</b> to stop the
            scan asking again.
          </span>
        </div>

        {loading && !data ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>Scanning…</div>
        ) : groups.length === 0 ? (
          <div className="hint" style={{ textAlign: 'center', padding: 24 }}>
            No duplicate grounds found.
            {data && data.dismissed > 0 && (
              <>
                <br />
                {data.dismissed} pair{data.dismissed === 1 ? '' : 's'} previously marked as different.
              </>
            )}
          </div>
        ) : (
          groups.map((g) => (
            <GroupPanel
              key={g.members.map((m) => m.name).join('|')}
              group={g}
              reasonLabels={data?.reasonLabels ?? {}}
              busy={busy}
              setBusy={setBusy}
              onDone={() => {
                refetch();
                onChanged?.();
              }}
              showToast={showToast}
            />
          ))
        )}
      </div>
    </Sheet>
  );
}

function GroupPanel({
  group,
  reasonLabels,
  busy,
  setBusy,
  onDone,
  showToast,
}: {
  group: Group;
  reasonLabels: Record<string, string>;
  busy: string | null;
  setBusy: (v: string | null) => void;
  onDone: () => void;
  showToast: (t: { tone: 'success' | 'error'; message: string }) => void;
  key?: React.Key;
}) {
  const groupId = group.members.map((m) => m.name).join('|');
  const [survivor, setSurvivor] = React.useState(group.suggested);
  // Every other name is merged in by default; unticking one leaves it alone.
  const [included, setIncluded] = React.useState<Set<string>>(
    () => new Set(group.members.map((m) => m.name)),
  );

  React.useEffect(() => {
    setSurvivor(group.suggested);
    setIncluded(new Set(group.members.map((m) => m.name)));
  }, [groupId, group.suggested]);

  const toMerge = group.members
    .map((m) => m.name)
    .filter((n) => n !== survivor && included.has(n));
  const isBusy = busy === groupId;

  const merge = async () => {
    if (toMerge.length === 0 || isBusy) return;
    setBusy(groupId);
    try {
      let moved = 0;
      // One call per retired name, so a failure part-way leaves the merges
      // that already landed intact rather than rolling the lot back.
      for (const from of toMerge) {
        const res = await fetch('/api/stadiums/merge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ from, into: survivor }),
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          throw new Error(j.error || `HTTP ${res.status}`);
        }
        const j = await res.json();
        moved += Number(j.matchesMoved) || 0;
      }
      showToast({
        tone: 'success',
        message: `Merged into ${survivor} · ${moved} ${moved === 1 ? 'match' : 'matches'} moved`,
      });
      onDone();
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Could not merge' });
    } finally {
      setBusy(null);
    }
  };

  const dismiss = async () => {
    if (isBusy) return;
    setBusy(groupId);
    try {
      // A group is held together by its pairs, so all of them have to be
      // ruled apart or the scan re-forms the group on the next run.
      for (const p of group.pairs) {
        const res = await fetch('/api/stadiums/duplicates/dismiss', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ a: p.a, b: p.b }),
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          throw new Error(j.error || `HTTP ${res.status}`);
        }
      }
      showToast({ tone: 'success', message: 'Kept as separate grounds' });
      onDone();
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Could not save that' });
    } finally {
      setBusy(null);
    }
  };

  const overlap = group.pairs.find((p) => p.homeSpellsOverlap !== null)?.homeSpellsOverlap ?? null;
  const sharedClubs = Array.from(new Set(group.pairs.flatMap((p) => p.sharedHomeClubs)));

  return (
    <div className={'panel' + (group.confidence === 'high' ? '' : ' gold')}>
      <div className="ph">
        <span className="pn" aria-hidden>{group.members.length}</span>
        <span className="pt">
          {group.confidence === 'high' ? 'Almost certainly one ground' : 'Possibly one ground'}
          <span className="ct">{group.confidence}</span>
        </span>
      </div>

      <div className="pc">
        <div className="chips">
          {group.reasons.map((r) => (
            <span key={r} className="chip" style={{ cursor: 'default' }}>
              {reasonLabels[r] ?? r}
            </span>
          ))}
        </div>

        {sharedClubs.length > 0 && (
          <div className={'note ' + (overlap ? 'amber' : 'info')}>
            <span className="i" aria-hidden>{overlap ? '⚠️' : '📅'}</span>
            <span>
              {sharedClubs.join(', ')} played home matches at{' '}
              {group.members.length === 2 ? 'both' : 'several'} of these.{' '}
              {overlap === true
                ? 'The home spells overlap in time, which usually means one ground recorded under two names.'
                : overlap === false
                  ? 'The home spells do not overlap — that can just as easily be a real move to a new ground.'
                  : ''}
            </span>
          </div>
        )}

        <div className="tr-list">
          {group.members.map((m) => {
            const isSurvivor = m.name === survivor;
            return (
              <div className="tr-item" key={m.name} style={{ alignItems: 'flex-start' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, flex: 1, minWidth: 0, cursor: 'pointer' }}>
                  <input
                    type="radio"
                    name={`survivor-${groupId}`}
                    checked={isSurvivor}
                    onChange={() => setSurvivor(m.name)}
                    aria-label={`Keep ${m.name}`}
                  />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="tr-club" style={{ display: 'block', color: 'var(--ink)', fontWeight: isSurvivor ? 700 : 500 }}>
                      {m.name}
                    </span>
                    <span className="tr-szn" style={{ display: 'block' }}>
                      {describe(m)}
                    </span>
                  </span>
                </label>

                {isSurvivor ? (
                  <span className="tag in">Keep</span>
                ) : (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 5, flex: 'none', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={included.has(m.name)}
                      onChange={(e) => {
                        setIncluded((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(m.name);
                          else next.delete(m.name);
                          return next;
                        });
                      }}
                      aria-label={`Merge ${m.name} into ${survivor}`}
                    />
                    <span className="tr-szn">merge</span>
                  </label>
                )}
              </div>
            );
          })}
        </div>

        <div className="row">
          <button
            type="button"
            className="btn btn-pri btn-sm"
            disabled={isBusy || toMerge.length === 0}
            onClick={merge}
          >
            {isBusy
              ? 'Working…'
              : toMerge.length === 0
                ? 'Nothing selected'
                : `Merge ${toMerge.length} into ${survivor}`}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={isBusy} onClick={dismiss}>
            Not the same
          </button>
        </div>
      </div>
    </div>
  );
}

function describe(m: Member): string {
  const bits: string[] = [];
  bits.push(`${m.matches} ${m.matches === 1 ? 'match' : 'matches'}`);
  if (m.homeMatches > 0) bits.push(`${m.homeMatches} home`);
  const place = [m.city, m.country].filter(Boolean).join(', ');
  if (place) bits.push(place);
  const span = [m.firstVisit, m.lastVisit].filter(Boolean).map((d) => String(d).slice(0, 7));
  if (span.length === 2 && span[0] !== span[1]) bits.push(`${span[0]} → ${span[1]}`);
  else if (span.length > 0) bits.push(span[0]);
  return bits.join(' · ');
}
