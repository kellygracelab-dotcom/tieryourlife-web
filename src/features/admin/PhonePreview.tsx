import { useId } from "react";
import { strings } from "../../strings";

/**
 * How the push looks on an Android phone, as the brief draws it: the app's
 * mark, "TierYourLife · now", the title and the text. Empty fields show their
 * names, dimmed, so the shape is there before a word is typed.
 */
export function PhonePreview({ title, text }: { title: string; text: string }) {
  const captionId = useId();
  return (
    <figure className="push-preview" aria-labelledby={captionId}>
      <figcaption id={captionId} className="field__label">
        {strings.push.preview}
      </figcaption>
      <div className="push-preview__card">
        <img className="push-preview__mark" src="/favicon.svg" alt="" width="20" height="20" />
        <div className="push-preview__text">
          <p className="push-preview__app">
            {strings.brand} · {strings.push.now}
          </p>
          <p
            className={
              title.trim() === ""
                ? "push-preview__title push-preview--empty"
                : "push-preview__title"
            }
          >
            {title.trim() === "" ? strings.push.title : title}
          </p>
          <p
            className={
              text.trim() === "" ? "push-preview__body push-preview--empty" : "push-preview__body"
            }
          >
            {text.trim() === "" ? strings.push.text : text}
          </p>
        </div>
      </div>
    </figure>
  );
}
