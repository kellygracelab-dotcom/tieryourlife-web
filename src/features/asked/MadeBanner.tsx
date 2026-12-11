import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { SearchMade, SearchWaits } from "../../api/push";
import { useSession } from "../../app/session";
import { loadSearchWaits, seenSearchMade } from "../../lib/api";
import { fillNodes } from "../../strings/fillNodes";
import { strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import "./asked.css";

export interface MadeBannerDeps {
  load: () => Promise<SearchWaits>;
  seen: (id: string) => Promise<void>;
}

const madeBannerDeps: MadeBannerDeps = { load: loadSearchWaits, seen: seenSearchMade };

/**
 * What this visit has asked, by account: the made search shown, or null once
 * closed or when there was none. Asked once a visit; the backend forgets the
 * one shown as soon as it is shown, so the next visit has it no more.
 */
let asked: { uid: string; made: SearchMade | null } | null = null;

export function forgetMadeBannerForTests(): void {
  asked = null;
}

/**
 * "We made {list}, which you looked for" [Open] [×] at the top of the home
 * page, once (Designer's brief of 11.12, evening, П4): the first search the
 * account waited for that is now a list. Never asked for a guest.
 */
export function MadeBanner({ deps = madeBannerDeps }: { deps?: MadeBannerDeps }) {
  const { account } = useSession();
  const uid = account?.kind === "signedIn" ? account.uid : null;
  // The visit's memory is drawn from; a change to it draws again.
  const [, redraw] = useState(0);
  const made: SearchMade | null = uid !== null && asked?.uid === uid ? asked.made : null;

  const { load, seen } = deps;
  useEffect(() => {
    if (uid === null || asked?.uid === uid) return;
    asked = { uid, made: null };
    let current = true;
    load().then(
      ({ ready }) => {
        const first = ready[0] ?? null;
        if (asked?.uid === uid) asked = { uid, made: first };
        if (current) redraw((n) => n + 1);
        // Shown once: the backend forgets it now.
        if (first !== null) seen(first.id).catch(() => undefined);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [uid, load, seen]);

  if (uid === null || made === null) return null;

  const close = () => {
    asked = { uid, made: null };
    redraw((n) => n + 1);
  };
  const listPath = `/l/${encodeURIComponent(made.listId)}`;
  return (
    <div className="made" role="status">
      <Icon name="celebration" className="made__icon" />
      <p className="made__text">
        {fillNodes(strings.push.made, { name: <strong>{made.listTitle}</strong> })}
      </p>
      <Link className="btn btn--tonal made__open" to={listPath} onClick={close}>
        <span>{strings.push.open}</span>
      </Link>
      <button type="button" className="made__close" aria-label={strings.push.close} onClick={close}>
        <Icon name="close" />
      </button>
    </div>
  );
}
