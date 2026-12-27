import { useLayoutEffect, useRef, type FormEvent } from "react";
import { fill, strings } from "../../strings";
import { ClearButton } from "../../ui/ClearButton";
import { Icon } from "../../ui/Icon";
import { ScopeChip } from "../../ui/ScopeChip";
import { pressToType } from "../../ui/fieldPress";
import { useFittedPlaceholder } from "./fittedPlaceholder";
import "./search.css";

interface SearchBoxProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  /**
   * Takes the focus on arrival, but only where it is drawn: from 960 px the
   * search page hides its box for the bar's field (SearchPage.css).
   */
  autoFocus?: boolean;
  /** The section or topic the search keeps to, by name; a chip says it. */
  place?: string | null;
  /** The chip's cross, or Backspace in the empty field: the search goes everywhere. */
  onEverywhere?: () => void;
}

export function SearchBox({
  value,
  onChange,
  onSubmit,
  autoFocus = false,
  place = null,
  onEverywhere,
}: SearchBoxProps) {
  const field = useRef<HTMLInputElement>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(value.trim());
  };
  // The field CSS draws is the one the typing goes to, at every width: a
  // breakpoint copied here was 600 against the CSS's then 720, and on a tablet the
  // first letters went nowhere (audit WU15, 03.12). Before paint, as the
  // autofocus attribute did.
  useLayoutEffect(() => {
    const input = field.current;
    if (autoFocus && input !== null && input.getClientRects().length > 0) input.focus();
    // Only on arrival: later the focus stays where the person put it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The long hint where it fits whole, else "Search lists" (audit 66).
  const hint = useFittedPlaceholder(field, strings.home.searchPlaceholder, strings.nav.search);
  const scoped = place !== null && onEverywhere !== undefined;
  const label = scoped ? fill(strings.nav.searchIn, { place }) : strings.nav.search;
  const everywhere = () => {
    field.current?.focus();
    onEverywhere?.();
  };
  return (
    <form className="search-box" role="search" onSubmit={submit} onMouseDown={pressToType}>
      {/* The magnifier one sees is pressed too, and goes where Enter goes (audit WU03, 03.12). */}
      <button type="submit" className="search-box__go" aria-label={label} title={label}>
        <Icon name="search" />
      </button>
      {scoped && <ScopeChip name={place} onClear={everywhere} />}
      <input
        ref={field}
        type="search"
        value={value}
        placeholder={hint}
        aria-label={scoped ? fill(strings.nav.searchIn, { place }) : strings.home.searchPlaceholder}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Backspace" || value !== "" || !scoped) return;
          event.preventDefault();
          everywhere();
        }}
      />
      {value !== "" && (
        <ClearButton
          onClear={() => {
            onChange("");
            field.current?.focus();
          }}
        />
      )}
    </form>
  );
}
