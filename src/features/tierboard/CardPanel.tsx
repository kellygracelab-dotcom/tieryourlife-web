import { useLayoutEffect, useRef, useState } from "react";
import { useSaid } from "../../lib/authorsWords";
import { cardLabel } from "../../lib/cardText";
import { plural, strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import type { OpenCard } from "./cardNotes";
import { CardPoster, CardSteps, TierChip } from "./CardPoster";
import { NoteField, NoteSays } from "./NoteField";
import type { SmallPicture } from "./pictureFit";
import { useNoteDraft } from "./useNoteDraft";
import "./card.css";

interface CardPanelProps {
  cards: readonly OpenCard[];
  at: number;
  onGo: (uid: string) => void;
  write: (uid: string, text: string) => boolean;
  small: (item: number) => SmallPicture | null;
  onView: (item: number) => void;
  onAhead: (item: number) => void;
  /** The cards left whose column the panel stands over: how many, and the way back to them. */
  left: { count: number; target: boolean; onShow: () => void } | null;
  onClose: () => void;
}

/**
 * The same card on a computer, beside the board (DESIGN of 02.01.2027, 5):
 * the board stays as it is to rank on, its keys too, for the panel takes no
 * focus as it opens. Escape leaves the field first; the board's own Escape
 * then closes the panel.
 */
export function CardPanel({
  cards,
  at,
  onGo,
  write,
  small,
  onView,
  onAhead,
  left,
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
  useLayoutEffect(() => {
    const input = field.current;
    const panel = box.current;
    if (input === null || panel === null) return;
    const { scrollTop } = panel;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
    panel.scrollTop = scrollTop;
  }, [draft]);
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
              <NoteSays state={state} length={draft.length} />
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
      </div>
      {left !== null && (
        // A card of a row let go here is one of them again.
        <button
          type="button"
          className={left.target ? "card-panel__left pool--target" : "card-panel__left"}
          data-drop="pool"
          onClick={left.onShow}
        >
          <span>{plural(strings.rank.left, left.count)}</span>
          <Icon name="chevron_right" />
        </button>
      )}
    </section>
  );
}
