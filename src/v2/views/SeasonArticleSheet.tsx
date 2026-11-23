import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { useFetch } from '../hooks/useFetch';
import { ClaudeTextPanel, postJson } from '../components/ClaudeText';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   SeasonArticleSheet — the season column: Claude, in the same Hebrew
   pundit voice as the match analysis, writes a newspaper piece on the
   season so far (record, table, who led, the big moments). Stored per
   season (GET /api/seasons/:id/article); Rewrite asks for a new one.
   Opened from the season ⋯ menu.
   ────────────────────────────────────────────────────────────────────── */

export function SeasonArticleSheet({
  open,
  seasonId,
  seasonName,
  onClose,
}: {
  open: boolean;
  seasonId: number | null;
  seasonName: string | null;
  onClose: () => void;
}) {
  const { data, loading, refetch } = useFetch<{ article: string | null; createdAt: string | null }>(
    open && seasonId ? `/api/seasons/${seasonId}/article` : null,
  );
  const [fresh, setFresh] = React.useState<{ article: string; createdAt: string | null } | null>(null);
  React.useEffect(() => { setFresh(null); }, [seasonId]);

  const write = async () => {
    if (!seasonId) throw new Error('No season');
    const out = await postJson<{ article: string; createdAt: string | null }>(`/api/seasons/${seasonId}/article`);
    setFresh(out);
    refetch();
  };

  const article = fresh?.article ?? data?.article ?? null;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={560}
      ariaLabel="Season column"
      header={
        <>
          <div className="bc-head">
            <div className="min-w-0">
              <SheetTitle className="bc-title">Season column</SheetTitle>
              <SheetDescription className="bc-desc">{seasonName ?? 'Season'} · written by Claude</SheetDescription>
            </div>
          </div>
          <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
        </>
      }
    >
      <div className="bcast">
        <ClaudeTextPanel
          text={article}
          createdAt={fresh?.createdAt ?? data?.createdAt}
          loading={loading && !data && !fresh}
          generate={write}
          intro="A newspaper column on this season — the record and the table, who carried the team, the big wins and the bad days, and what has to happen next. Written in Hebrew, in the match analysis' voice."
          firstLabel="Write the season column"
          readyToast="Season column ready"
        />
      </div>
    </Sheet>
  );
}
