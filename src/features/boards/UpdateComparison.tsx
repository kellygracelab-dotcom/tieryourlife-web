import { useState } from "react";
import type { PublishRequest } from "../../api/lists";
import { ownPictureRef } from "../../lib/privatePictureRef";
import { strings } from "../../strings";
import { FocusedPicture } from "../../ui/FocusedPicture";
import type { UpdateReview } from "./checkPublication";

function art(url: string, focus?: PublishRequest["coverFocus"]) {
  return (
    <FocusedPicture
      key={url}
      className="update-comparison__picture"
      src={url}
      focus={focus}
      loading="lazy"
    />
  );
}

export function UpdateComparison({
  review,
  section,
}: {
  review: UpdateReview;
  section: (id: string) => string;
}) {
  const [side, setSide] = useState(0);
  const remote = review.list!;
  const draft = review.outgoing;
  const picture = (url: string | null, id?: string | null) =>
    id ? ownPictureRef(review.account, id) : url;
  const mine = draft.items.map((card) => ({
    ...card,
    imageUrl: picture(card.imageUrl, card.pictureId),
  }));
  const chosen = draft.coverImageUrls ?? [];
  const auto = [...new Set(mine.flatMap((card) => (card.imageUrl ? [card.imageUrl] : [])))].slice(
    0,
    6,
  );
  const covers = (single: string | null, previews: string[]) => (single ? [single] : previews);
  const published = {
    ...remote,
    cover: covers(remote.coverImageUrl, remote.previewImages),
    topic: remote.topicName ?? remote.topicId,
  };
  const keptTopic = draft.category === remote.category && !draft.noTopic ? published.topic : null;
  const chosenTopic =
    draft.topicId && draft.topicId === remote.topicId ? published.topic : draft.topicId;
  const yours = {
    ...draft,
    items: mine,
    cover: covers(
      picture(draft.coverImageUrl, draft.coverPictureId),
      chosen.length ? chosen : auto,
    ),
    topic: draft.newTopic ?? chosenTopic ?? keptTopic,
  };
  const labels = [strings.new.comparePublished, strings.new.compareYours];
  return (
    <div className="update-comparison" data-side={side}>
      <div className="update-comparison__switch">
        {labels.map((label, i) => (
          <button key={label} type="button" aria-pressed={side === i} onClick={() => setSide(i)}>
            {label}
          </button>
        ))}
      </div>
      <div className="update-comparison__columns">
        {[published, yours].map((version, i) => (
          <section key={i} aria-label={labels[i]}>
            <h3>{labels[i]}</h3>
            <strong>{version.title}</strong>
            <p>
              {section(version.category)}
              {version.topic ? " · " + version.topic : ""}
            </p>
            <div aria-label={strings.boards.cover}>
              {version.cover.map((url) =>
                art(
                  url,
                  version.cover.length === 1
                    ? version.coverFocus
                    : version.items.find((item) => item.imageUrl === url)?.pictureFocus,
                ),
              )}
            </div>
            {[...version.tiers, null].map((tier, index) => {
              const cards = version.items.filter(
                (card) => (card.tierIndex ?? null) === (tier ? index : null),
              );
              const other = i === 0 ? yours : published;
              const otherCards = other.items.filter(
                (card) => (card.tierIndex ?? null) === (tier ? index : null),
              );
              const different =
                cards.length !== otherCards.length ||
                cards.some((card, n) => {
                  const counterpart = otherCards[n];
                  return (
                    !counterpart ||
                    card.title !== counterpart.title ||
                    card.credit !== counterpart.credit ||
                    card.imageUrl !== counterpart.imageUrl ||
                    JSON.stringify(card.attribution) !== JSON.stringify(counterpart.attribution) ||
                    JSON.stringify(card.pictureFocus ?? null) !==
                      JSON.stringify(counterpart.pictureFocus ?? null)
                  );
                });
              return (
                <details key={index} open={different}>
                  <summary>
                    {tier && (
                      <span
                        className="update-comparison__colors"
                        style={{
                          background: `linear-gradient(90deg,${tier.colorLight} 50%,${tier.colorDark} 50%)`,
                        }}
                      />
                    )}
                    {tier?.label ?? strings.boards.cardsLeft}
                    {tier?.caption ? " · " + tier.caption : ""} ({cards.length})
                  </summary>
                  <ol>
                    {cards.map((card, n) => (
                      <li key={n}>
                        {card.imageUrl && art(card.imageUrl, card.pictureFocus)} {card.title}{" "}
                        {card.credit}
                        {card.attribution && (
                          <small>
                            {[
                              card.attribution.source,
                              card.attribution.author,
                              card.attribution.license,
                              card.attribution.link,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                        )}
                      </li>
                    ))}
                  </ol>
                </details>
              );
            })}
          </section>
        ))}
      </div>
    </div>
  );
}
