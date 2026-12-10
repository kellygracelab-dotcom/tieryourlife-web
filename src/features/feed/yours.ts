import { givenAuthorName, isOwnList, type ListSummary } from "../../api/types";
import { useSession } from "../../app/session";
import type { Yours } from "../../ui/ListCard";
import { boardOfList } from "../boards/ownList";
import { boards as site } from "../boards/owners";

/**
 * Whose face a card wears when the list is the signed-in person's own; null on
 * anybody else's. Before the account is known, a list published from one of
 * this browser's boards is taken for one's own at once, with the face and
 * name it was published with (Danylo, 29.11: the card said the author's name,
 * then "Your list"), as the list's page opens one's own board (ListPage).
 */
export function useYours(): (list: ListSummary) => Yours | null {
  const { account } = useSession();
  return (list) => {
    if (account?.kind === "signedIn")
      return isOwnList(list, account.uid)
        ? { uid: account.uid, name: account.displayName, photoUrl: account.photoUrl }
        : null;
    if (account !== null || boardOfList(site, list.id) === null) return null;
    return { uid: list.authorUid, name: givenAuthorName(list), photoUrl: list.authorPhotoUrl };
  };
}
