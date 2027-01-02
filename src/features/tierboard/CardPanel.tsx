import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSaid } from "../../lib/authorsWords";
import { cardLabel } from "../../lib/cardText";
import { strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import type { NotesSeen, OpenCard } from "./cardNotes";
import { CardPoster, CardSteps } from "./CardPoster";
import { NoteField, NoteSays } from "./NoteField";
import type { SmallPicture } from "./pictureFit";
import { SeenLine } from "./SeenLine";
import { useNoteDraft } from "./useNoteDraft";
import { TierChip } from "./TierChip";
import "./card.css";

interface CardPanelProps {
  cards: readonly OpenCard[];
  at: number;
  onGo: (uid: string) => void;
  write: (uid: string, text: string) => boolean;
  /** Who else sees the words, on a list that is published. */
  seen?: NotesSeen | undefined;
  small: (item: number) => SmallPicture | null;
  onView: (item: number) => void;
  onAhead: (item: number) => void;
  onClose: () => void;
}

/**
 * The same card on a computer, beside the board (DESIGN of 02.01.2027, 5),
 * under the search when the cards left are there too: the board stays as it is
 * to rank on, its keys too, for the panel takes no focus as it opens. Escape
 * leaves the field first; the board's own Escape then closes the panel.
 */
export function CardPanel({
  cards,
  at,
  onGo,
  write,
  seen,
  small,
  onView,
  onAhead,
  onClose,
}: CardPanelProps) {
  const said = useSaid();
  const card = cards[at]!;
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const { draft, state, change, flush } = useNoteDraft(card.uid, card.text, write);
  const [gone, setGone] = useState<string | null>(null);
  const url = card.url === gone ? null : card.url;
  const name = cardLabel(card.title);
  useLayoutEffect(() => {
    if (box.current !== null) box.current.scrollTop = 0;
  }, [card.uid]);
  // The field is as tall as its words, and the panel scrolls them.
  const fit = useCallback(() => {
    const input = field.current;
    const panel = box.current;
    if (input === null || panel === null) return;
    const { scrollTop } = panel;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
    panel.scrollTop = scrollTop;
  }, []);
  useLayoutEffect(fit, [fit, draft]);
  // As wide as its place, which is another over the dock; and while a search's
  // answers stand there, it is not laid out and has no height to take.
  useEffect(() => {
    const panel = box.current;
    if (panel === null || typeof ResizeObserver === "undefined") return;
    let width = panel.clientWidth;
    const observer = new ResizeObserver(() => {
      if (panel.clientWidth === width) return;
      width = panel.clientWidth;
      if (width > 0) fit();
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, [fit]);
  return (
    <section className="card-panel" aria-label={name}>
      <div className="card-panel__bar">
        <CardSteps
          previous={at > 0}
          next={at < cards.length - 1}
          onStep={(by) => {
            const next = cards[at + by];
            if (next !== undefined) onGo(next.uid);
          }}
        />
        <span className="card-page__room" />
        {url !== null && (
          <button
            type="button"
            className="card-page__round"
            aria-label={strings.look.view}
            title={strings.look.view}
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              onView(card.item);
            }}
          >
            <Icon name="fullscreen" />
          </button>
        )}
        <button
          type="button"
          className="card-page__round"
          aria-label={strings.rankings.close}
          title={strings.rankings.close}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="card-panel__scroll" ref={box}>
        <div className="card-panel__card">
          {url !== null && (
            <CardPoster
              key={card.uid}
              url={url}
              small={() => small(card.item)}
              onView={() => onView(card.item)}
              onAhead={() => onAhead(card.item)}
              onGone={() => setGone(url)}
            />
          )}
          <div className="card-panel__head">
            <h2 className="card-panel__title" {...said(card.title)}>
              {name}
            </h2>
            <p className="card-panel__where">
              <TierChip tier={card.tier} />
              <NoteSays state={state} uid={card.uid} words={draft} seen={seen} lineUnder />
            </p>
          </div>
        </div>
        <NoteField
          title={card.title}
          draft={draft}
          field={field}
          onChange={change}
          onLeave={flush}
          onEscape={() => field.current?.blur()}
        />
        <SeenLine uid={card.uid} title={card.title} words={draft} seen={seen} onAct={flush} />
      </div>
    </section>
  );
}
