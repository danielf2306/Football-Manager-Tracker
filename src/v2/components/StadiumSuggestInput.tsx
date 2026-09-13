import * as React from 'react';

/* ──────────────────────────────────────────────────────────────────────────
   StadiumSuggestInput — plain <input> plus a small suggestion popup that
   only opens once the user has typed at least one character. Prevents
   the datalist behaviour where every focus dumped hundreds of stadium
   names over the form.
   ────────────────────────────────────────────────────────────────────── */

export function StadiumSuggestInput({
  value,
  onChange,
  candidates,
  placeholder,
  disabled,
  minChars = 1,
  maxSuggestions = 6,
  style,
}: {
  value: string;
  onChange: (next: string) => void;
  candidates: string[];
  placeholder?: string;
  disabled?: boolean;
  minChars?: number;
  maxSuggestions?: number;
  style?: React.CSSProperties;
}) {
  const [focused, setFocused] = React.useState(false);
  const [muted, setMuted] = React.useState(false);
  const closeTimer = React.useRef<number | null>(null);
  React.useEffect(() => () => { if (closeTimer.current != null) window.clearTimeout(closeTimer.current); }, []);

  const trimmed = value.trim().toLowerCase();
  const shouldShow = focused && !muted && trimmed.length >= minChars;
  const suggestions = React.useMemo(() => {
    if (!shouldShow) return [];
    // Prefix matches first, then substring matches — closer to how a
    // user picks their opponent's ground.
    const prefix: string[] = [];
    const contains: string[] = [];
    for (const c of candidates) {
      const cl = c.toLowerCase();
      if (cl === trimmed) continue;
      if (cl.startsWith(trimmed)) prefix.push(c);
      else if (cl.includes(trimmed)) contains.push(c);
      if (prefix.length >= maxSuggestions) break;
    }
    return [...prefix, ...contains].slice(0, maxSuggestions);
  }, [shouldShow, trimmed, candidates, maxSuggestions]);

  const pick = (s: string) => {
    onChange(s);
    setMuted(true);
    // Re-arm suggestion mode as soon as the user types again.
  };

  const defaultInputStyle: React.CSSProperties = {
    width: '100%',
    height: 38,
    background: 'var(--field, var(--surface-2))',
    border: '1px solid var(--line)',
    borderRadius: 10,
    color: 'var(--ink)',
    padding: '0 12px',
    font: 'inherit',
    boxSizing: 'border-box',
  };

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      <input
        type="text"
        value={value}
        onChange={(e) => { setMuted(false); onChange(e.target.value); }}
        onFocus={() => { setMuted(false); setFocused(true); }}
        onBlur={() => {
          // Delay so a click on a suggestion has time to register before
          // the popup unmounts.
          closeTimer.current = window.setTimeout(() => setFocused(false), 120);
        }}
        placeholder={placeholder}
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
        style={{ ...defaultInputStyle, ...style }}
      />
      {suggestions.length > 0 && (
        <ul
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0, right: 0,
            zIndex: 10,
            background: 'var(--surface, #fff)',
            border: '1px solid var(--line)',
            borderRadius: 10,
            boxShadow: '0 12px 28px -8px rgba(0,0,0,.35)',
            padding: 4,
            margin: 0,
            listStyle: 'none',
            maxHeight: 260,
            overflowY: 'auto',
          }}
          role="listbox"
        >
          {suggestions.map((s) => (
            <li key={s}>
              <button
                type="button"
                // Use mousedown so we run before the input's blur fires
                // — otherwise the popup dismisses first and the click
                // never lands.
                onMouseDown={(e) => { e.preventDefault(); pick(s); }}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--ink)',
                  font: 'inherit',
                  fontSize: 13,
                  cursor: 'pointer',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = 'color-mix(in srgb, var(--ink) 6%, transparent)')}
                onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
              >
                {s}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
