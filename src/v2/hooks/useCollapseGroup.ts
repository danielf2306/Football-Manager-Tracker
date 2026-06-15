import * as React from 'react';

/* ──────────────────────────────────────────────────────────────────────────
   useCollapseGroup — tracks open/closed state for a named set of
   collapsible sections, persisting the choice in localStorage. Each
   view (Stats, Records) instantiates the hook with its own group id and
   list of section ids; the screen-level Expand-all / Collapse-all
   buttons call into the returned helpers.

   Default state: collapsed. The user explicitly asked to land on a
   folded screen and toggle from there.
   ────────────────────────────────────────────────────────────────────── */

const STORAGE_PREFIX = 'fm-v10-collapse-';

function readStored(groupId: string, valid: ReadonlyArray<string>): Set<string> | null {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + groupId);
    if (!raw) return null;
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return null;
    return new Set(arr.filter((v) => typeof v === 'string' && valid.includes(v)));
  } catch {
    return null;
  }
}

function persist(groupId: string, set: Set<string>): void {
  try {
    localStorage.setItem(STORAGE_PREFIX + groupId, JSON.stringify(Array.from(set)));
  } catch {
    /* private mode */
  }
}

/* Forget every persisted collapse group — used on save entry so the user
   always lands on a fully-folded set of categories. */
export function clearCollapseState(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}

export type CollapseGroup = {
  isOpen: (id: string) => boolean;
  toggle: (id: string) => void;
  expandAll: () => void;
  collapseAll: () => void;
};

export function useCollapseGroup(groupId: string, sectionIds: ReadonlyArray<string>): CollapseGroup {
  const [openSet, setOpenSet] = React.useState<Set<string>>(() => {
    const stored = readStored(groupId, sectionIds);
    return stored ?? new Set<string>();
  });

  const isOpen = React.useCallback((id: string) => openSet.has(id), [openSet]);

  const toggle = React.useCallback(
    (id: string) => {
      setOpenSet((prev) => {
        const next = new Set<string>(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        persist(groupId, next);
        return next;
      });
    },
    [groupId]
  );

  const expandAll = React.useCallback(() => {
    const next = new Set<string>(sectionIds);
    persist(groupId, next);
    setOpenSet(next);
  }, [groupId, sectionIds]);

  const collapseAll = React.useCallback(() => {
    const next = new Set<string>();
    persist(groupId, next);
    setOpenSet(next);
  }, [groupId]);

  return { isOpen, toggle, expandAll, collapseAll };
}
