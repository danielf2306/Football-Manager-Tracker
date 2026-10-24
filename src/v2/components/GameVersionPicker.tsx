import * as React from 'react';
import { GAME_VERSIONS } from '@/src/gameVersion';
import '../styles/home.css';

/** FM24 … FM27 as one segmented row (new save, rename save). */
export function GameVersionPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="gv-pick" role="radiogroup" aria-label="Football Manager version">
      {GAME_VERSIONS.map((v) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          className={value === v ? 'on' : ''}
          onClick={() => onChange(v)}
        >
          {v}
        </button>
      ))}
    </div>
  );
}
