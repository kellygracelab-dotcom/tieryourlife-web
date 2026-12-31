import { useSaid } from "../../lib/authorsWords";
import { useLayoutEffect, useRef, useState } from "react";
import { MediaImage } from "../../ui/MediaImage";
import type { PlayCard } from "./board";
import { useFitText } from "./useFitText";

/** What a card on Play's stage shows: its picture, or its name where it has none. */
export function CardFace({
  card,
  picture,
}: {
  card: PlayCard;
  /** The picture's one address on this card, once the card's size is known. */
  picture: (url: string) => string | null;
}) {
  const src = card.imageUrl === null ? null : picture(card.imageUrl);
  // Unseen until it has come: no broken or half-drawn picture over the card's own grey.
  const [came, setCame] = useState<string | null>(null);
  const image = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    // Fetched ahead and already decoded: shown at once, no load event awaited.
    const shown = image.current;
    if (src !== null && shown !== null && shown.complete && shown.naturalWidth > 0) setCame(src);
  }, [src]);
  if (card.imageUrl === null) return <FittedName name={card.name} />;
  if (src === null) return null;
  return (
    <MediaImage
      className={
        came === src ? "duel-card__picture" : "duel-card__picture duel-card__picture--waiting"
      }
      src={src}
      alt=""
      decoding="async"
      // The cards on the screen before the next ones (duelPictures.ts).
      fetchPriority="high"
      ref={image}
      onLoad={() => setCame(src)}
    />
  );
}

/** A card without a picture: its name inside, as large as five lines allow. */
function FittedName({ name }: { name: string }) {
  const text = useRef<HTMLSpanElement>(null);
  const said = useSaid();
  useFitText(text, name);
  return (
    <span ref={text} className="duel-card__text" {...said(name)}>
      {name}
    </span>
  );
}
