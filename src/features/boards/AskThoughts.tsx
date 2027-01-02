import { useId, useRef } from "react";
import { createPortal } from "react-dom";
import { useSaid } from "../../lib/authorsWords";
import { cardLabel } from "../../lib/cardText";
import { sizedFor } from "../../lib/pictureSize";
import { fill, formatCount, plural, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { MediaImage } from "../../ui/MediaImage";
import { useModal } from "../../ui/useModal";
import type { Board } from "./model";
import { askedCards, type ThoughtsAsked } from "./useThoughts";
import "./publishing.css";

/** Cards named one by one; the rest are counted. */
const NAMED = 3;

/**
 * Asked before words nobody has seen go out to everybody (DESIGN, 2 and 2a):
 * which ones, and whether to show them or keep them. The focus is on the
 * title, so a second Enter sends nothing; closed, nothing is sent or chosen.
 */
export function AskThoughts({ board, asked }: { board: Board; asked: ThoughtsAsked }) {
  const { question, busy, failed, show, keep, close } = asked;
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const said = useSaid();
  useModal(box, close, ".ask-thoughts__title");
  const words = strings.thoughts;
  const cards = askedCards(board, question);
  const count = question.words.size;
  return createPortal(
    <div className="scrim" onClick={close}>
      <div
        ref={box}
        className="dialog ask-thoughts"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-what`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="publish-window__head">
          <h2
            id={`${id}-title`}
            className="publish-window__title publish-window__heading ask-thoughts__title"
            tabIndex={-1}
          >
            {question.kind === "more" ? plural(words.askTitle, count) : words.firstTitle}
          </h2>
          <button
            type="button"
            className="publish-window__close"
            aria-label={strings.publishWindow.close}
            disabled={busy}
            onClick={close}
          >
            <Icon name="close" />
          </button>
        </div>
        <ul className="ask-thoughts__cards">
          {cards.slice(0, NAMED).map((card) => (
            <li key={card.uid} className="ask-thoughts__card">
              {card.imageUrl === null ? (
                <span className="ask-thoughts__poster" />
              ) : (
                <MediaImage
                  className="ask-thoughts__poster"
                  {...sizedFor(card.imageUrl, 32)}
                  alt=""
                />
              )}
              <span className="ask-thoughts__text">
                <bdi className="ask-thoughts__name" {...said(card.title)}>
                  {cardLabel(card.title)}
                </bdi>
                <span className="ask-thoughts__words" dir="auto">
                  {question.words.get(card.uid)}
                </span>
              </span>
            </li>
          ))}
          {cards.length > NAMED && (
            <li className="ask-thoughts__more">
              {fill(words.askMore, { n: formatCount(cards.length - NAMED) })}
            </li>
          )}
        </ul>
        <p id={`${id}-what`} className="ask-thoughts__what">
          {question.kind === "card"
            ? plural(words.firstSends, count)
            : question.kind === "first"
              ? words.firstKeep
              : count === 1
                ? words.askKeepOne
                : words.askKeepMany}
        </p>
        {failed && (
          <p className="publish-window__alert" role="alert">
            <Icon name="error" />
            <span>{words.notSaved}</span>
          </p>
        )}
        <div className="dialog__actions ask-thoughts__actions">
          <Button
            variant="outlined"
            disabled={busy}
            onClick={question.kind === "card" ? close : keep}
          >
            {question.kind === "card" ? strings.rank.cancel : words.keep}
          </Button>
          <button
            type="button"
            className="btn btn--filled"
            aria-busy={busy || undefined}
            disabled={busy}
            onClick={show}
          >
            {busy && <span className="publish-ring" aria-hidden="true" />}
            <span>{question.kind === "more" ? strings.boards.update : words.show}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
