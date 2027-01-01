import { useEffect, useRef, useState } from "react";
import { copyText } from "../../lib/copyText";
import { drawLinkPicture } from "../../lib/linkPicture";
import { publishForLink, shared } from "../../lib/usageEvents";
import { strings } from "../../strings";
import { sendLink, waysHere } from "./handing";
import { ShareWindow, useMoment } from "./ShareWindow";
import type { Shared } from "./share";

/** What a list of one's own has for a link. */
export type ListLink =
  | {
      kind: "out";
      /** What the share sheet says beside the address. */
      hook: string;
      /** The list as it is out is behind the board. */
      behind: boolean;
      /** Just published for the link's sake: it is handed over as the window opens. */
      fresh?: boolean;
    }
  | { kind: "publish"; onPublish: () => void }
  /** Out, but opening for nobody yet: a moderator looks at it. */
  | { kind: "none" };

/**
 * Share on a list of one's own, out or not: the window every list has
 * (ShareWindow.tsx). A list that is not out is published from here through
 * the ordinary window, and its link is here when that is done.
 */
export function ShareList({
  ranking,
  link,
  onSaid,
  onClose,
}: {
  ranking: Shared;
  link: ListLink;
  onSaid: (text: string) => void;
  onClose: () => void;
}) {
  const { address, list } = ranking;
  const [ways] = useState(waysHere);
  // The same object while the window is open: it is what the picture is drawn from.
  const [drawn] = useState(ranking);
  const [copied, markCopied] = useMoment();
  const [refused, setRefused] = useState(false);
  const fresh = link.kind === "out" && link.fresh === true;

  const copy = (quietly: boolean) =>
    copyText(address).then(
      () => {
        shared("link");
        markCopied();
      },
      () => {
        if (!quietly) setRefused(true);
      },
    );
  const press = () => {
    void drawLinkPicture(address);
    if (ways !== "sheet" || link.kind !== "out") return void copy(false);
    void sendLink({ text: link.hook, url: address }).then((sent) => {
      if (sent === "sent") shared("link");
      if (sent === "refused") setRefused(true);
    });
  };
  // On the clipboard without another press where the browser lets it; the address is there to read either way.
  const handOver = useRef(fresh && ways !== "sheet" ? () => void copy(true) : null);
  useEffect(() => {
    handOver.current?.();
    handOver.current = null;
  }, []);

  return (
    <ShareWindow
      ranking={drawn}
      ways={ways}
      name={list.title}
      address={address}
      link={
        link.kind !== "out"
          ? null
          : {
              press,
              busy: false,
              copied,
              address:
                refused || fresh ? { url: address, label: strings.share.address, refused } : null,
              note: link.behind ? strings.share.linkBehind : strings.share.listLinkNote,
            }
      }
      publish={
        link.kind !== "publish"
          ? undefined
          : () => {
              publishForLink();
              onClose();
              link.onPublish();
            }
      }
      onSaid={onSaid}
      onClose={onClose}
    />
  );
}
