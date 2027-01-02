import type { ReactNode } from "react";
import type { FoundPicture } from "../../api/pictures";
import { strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import { IgdbCredit } from "../../ui/IgdbCredit";
import { sourcesOf } from "./pictureNames";

/**
 * Whose pictures the answers are, over them: always as high, whatever names
 * come later, so the answers already there stay where they are (Designer,
 * 02.01.2027). IGDB's line stands under the other names, or after them in
 * `oneLine`, where `children` say how the search stands.
 */
export function FoundSources({
  items,
  oneLine = false,
  children,
}: {
  items: readonly FoundPicture[];
  oneLine?: boolean;
  children?: ReactNode;
}) {
  const igdb = items.some(({ source }) => source === "igdb");
  const sources = sourcesOf(items) ?? (igdb ? null : strings.new.otherSource);
  return (
    <div className={oneLine ? "cards__sources cards__sources--line" : "cards__sources"}>
      {sources !== null && (
        <p className="cards__source" title={sources}>
          {sources}
        </p>
      )}
      {igdb && <IgdbCredit />}
      {children}
    </div>
  );
}

/** A word on the search itself, apart from its answers: the web is off, other words were searched. */
export function FoundNotice({ text, status = false }: { text: string; status?: boolean }) {
  return (
    <p className="cards__notice" role={status ? "status" : undefined}>
      <Icon name="info" />
      <span>{text}</span>
    </p>
  );
}
