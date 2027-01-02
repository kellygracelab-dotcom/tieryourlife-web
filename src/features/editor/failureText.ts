import type { ApiError } from "../../api/errors";
import { formatLocale, fill, strings } from "../../strings";
import { uncheckedText } from "../../ui/unchecked";

/**
 * What a refused publish says, in the page's own words. The proxy's own
 * reason is English, so it is not passed on.
 */
/** What the proxy says when a list has more pictures from other sites than it fetches for one (QA S11). */
export const WEB_PICTURES_TOO_MANY = "Too many pictures from other sites";

/** What the proxy says when the words shown on a list's cards are too long together (CONTRACT, 02.01.2027). */
export const CARD_TEXTS_TOO_MUCH = ["Too much text on the cards", "Too many hidden cards"];

/**
 * [titleOf] names the card a refused picture from another site is on, when
 * the caller has the cards: the person is told which one to change.
 */
export function failureText(
  error: ApiError,
  mode: "new" | "edit",
  titleOf: (imageUrl: string) => string | null = () => null,
): string {
  switch (error.kind) {
    case "appUnverified":
      return uncheckedText();
    case "offline":
      return strings.new.failedOffline;
    // A ban with an end says when it ends, as the app and the proposal form do.
    case "banned":
      return error.until === null
        ? strings.new.failedBanned
        : fill(strings.new.failedBannedUntil, {
            date: new Intl.DateTimeFormat(formatLocale(), { dateStyle: "long" }).format(
              error.until,
            ),
          });
    // Trying again sends the same photo: the way out is to remove it or keep the list private.
    // An animation, or a photo SafeSearch could not judge (since 19.11.2026): a still one will do.
    case "pictureRefused": {
      const title = error.imageUrl === undefined ? null : titleOf(error.imageUrl);
      const unchecked = error.because === "unchecked";
      if (title === null) {
        return unchecked ? strings.new.failedPictureUnchecked : strings.new.failedPictureRefused;
      }
      return fill(
        unchecked ? strings.new.failedPictureUncheckedCard : strings.new.failedPictureRefusedCard,
        { title },
      );
    }
    case "sourceChanged":
      return strings.rank.failedChanged;
    case "rulesNotAccepted":
    case "rulesChanged":
      return strings.rules.declined;
    case "publicationChanged":
      return strings.new.publicationChanged;
    case "tooManyLists":
      if (error.retryAt === undefined) return strings.new.failedTooMany;
      return fill(strings.new.weeklyPublicationLimit, {
        date: new Intl.DateTimeFormat(formatLocale(), {
          dateStyle: "medium",
          timeStyle: "medium",
        }).format(Math.ceil(error.retryAt / 1000) * 1000),
      });
    case "tooManyTopics":
      return strings.boards.topicTooMany;
    case "notSignedIn":
    case "unauthenticated":
      return strings.new.failedSignedOut;
    case "notFound":
      return mode === "edit" ? strings.new.failedGone : strings.new.failedOther;
    case "notYours":
      return strings.new.notYours;
    case "tooLarge":
      if (error.detail !== null && CARD_TEXTS_TOO_MUCH.includes(error.detail)) {
        return strings.thoughts.tooMuch;
      }
      return error.detail === WEB_PICTURES_TOO_MANY
        ? strings.new.failedWebPicturesTooMany
        : strings.new.failedTooLarge;
    // The account's pictures from other sites, or photographs checked, for today
    // are used up; nothing was published.
    case "tooManyRequests":
      if (error.code === "WEB_PICTURES_DAILY_LIMIT") return strings.new.failedWebPicturesToday;
      return error.code === "VISION_DAILY_LIMIT"
        ? strings.new.failedVisionToday
        : strings.new.failedOther;
    // A section that no longer takes lists is changed under Category, so the text says where.
    // More tiers than the feed takes says what to change: the limit itself.
    case "invalid":
      if (error.code === "TOO_MANY_TIERS") return strings.new.tooManyTiers;
      return error.field === "category" ? strings.new.failedCategory : strings.new.failedInvalid;
    default:
      return strings.new.failedOther;
  }
}
