import { useEffect } from "react";
import type { AccountLook, ColourChoice, ColourWritten, CornerChoice } from "../../api/settings";
import { useSession } from "../../app/session";
import { keepColourSetting, keepCornerSetting, loadLook } from "../../lib/api";
import { keepColour, readColour, showColour, subscribeToChoices } from "../../lib/colourTheme";
import { keepCorner, readCorner, subscribeToCornerChoices } from "../../lib/noteCorner";

export interface LookApi {
  load: () => Promise<AccountLook>;
  keepColour: (choice: ColourChoice) => Promise<ColourWritten>;
  keepCorner: (choice: CornerChoice) => Promise<{ kept: CornerChoice | null; landed: boolean }>;
}

const siteApi: LookApi = {
  load: loadLook,
  keepColour: keepColourSetting,
  keepCorner: keepCornerSetting,
};

/** The account's choice, kept here and drawn; a name the site does not know is kept as it came, and drawn as Lavender. */
function adoptColour(choice: ColourChoice): void {
  keepColour(choice);
  void showColour(choice);
}

/** The least time between two readings of the account on coming back to the tab. */
export const RECHECK_GAP_MS = 30_000;

/** The later of two choices wins: the account's is taken here, or this device's is written there. */
function settle<T extends { changedAt: number }>(
  theirs: T | null,
  ours: T | null,
  adopt: (choice: T) => void,
  write: (choice: T) => void,
): void {
  if (theirs !== null && (ours === null || theirs.changedAt > ours.changedAt)) adopt(theirs);
  else if (ours !== null && (theirs === null || ours.changedAt > theirs.changedAt)) write(ours);
}

/**
 * How the site looks follows the account: the colour (artboard 59, contract
 * of 18.11.2026) and the corner of cards with words (02.01.2027). At the
 * start, on sign-in and on coming back to the tab (no oftener than
 * RECHECK_GAP_MS) the account's choices are read; the later one wins, the
 * account's taken here or this device's written there. Each choice made here
 * goes up at once; an earlier one than the account's is answered with what
 * the account keeps, which is then drawn. A guest's stay on the device.
 */
export function LookSync({ api = siteApi }: { api?: LookApi }) {
  const { account } = useSession();
  const uid = account?.kind === "signedIn" ? account.uid : null;

  // What this device kept is drawn again from the colour library: index.html
  // put the last drawing on before the first paint.
  useEffect(() => {
    void showColour(readColour());
  }, []);

  useEffect(() => {
    if (uid === null) return;
    let alive = true;
    // Offline or refused: the device keeps its choice, and the next sign-in tries again.
    const writer =
      <T,>(
        keep: (choice: T) => Promise<{ kept: T | null; landed: boolean }>,
        adopt: (choice: T) => void,
      ) =>
      (choice: T): void =>
        void keep(choice).then(
          (written) => {
            if (alive && !written.landed && written.kept !== null) adopt(written.kept);
          },
          () => undefined,
        );
    const writeColour = writer(api.keepColour, adoptColour);
    const writeCorner = writer(api.keepCorner, keepCorner);
    let readAt = 0;
    const read = () => {
      readAt = Date.now();
      void api.load().then(
        (look) => {
          if (!alive) return;
          settle(look.colour, readColour(), adoptColour, writeColour);
          settle(look.noteCorner, readCorner(), keepCorner, writeCorner);
        },
        () => undefined,
      );
    };
    read();
    // What was chosen on the phone meanwhile shows when the person comes back (QA 19.11, D4).
    const again = () => {
      if (document.visibilityState === "visible" && Date.now() - readAt >= RECHECK_GAP_MS) read();
    };
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    const stopColour = subscribeToChoices(writeColour);
    const stopCorner = subscribeToCornerChoices(writeCorner);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
      stopColour();
      stopCorner();
    };
  }, [uid, api]);

  return null;
}
