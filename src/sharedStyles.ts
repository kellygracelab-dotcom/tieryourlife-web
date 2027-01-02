/*
 * The styles several pages share, before any page's own (main.tsx).
 *
 * A page's file says how its button or its tray differs, often in a rule no
 * stronger than the shared one, so the later of the two wins. Each component
 * brings its own styles, and in development these came first. The build put
 * each shared file into a piece of its own and linked the pieces after the
 * app's, so on the site itself the shared rules won: the tray beside the
 * board was not the grid it is meant to be (27.12.2026). Named here they are
 * in the first stylesheet, whatever the build does with the rest;
 * scripts/smoke-build.mjs says so when another file needs its line.
 */
import "./ui/Button.css";
import "./ui/FocusedPicture.css";
import "./ui/ListArt.css";
import "./ui/Skeleton.css";
import "./features/sections/backdrop.css";
import "./features/sections/proposal.css";
import "./ui/Snackbar.css";
import "./features/tierboard/board.css";
import "./ui/Chip.css";
import "./ui/CoverAdjust.css";
// /about comes with its words in the page (functions/src/aboutPaint.ts), before its piece of the app.
import "./pages/AboutPage.css";
// A house list's page comes with the lists like it (functions/src/listEnd.ts), as the feed draws them.
import "./ui/ListCard.css";
import "./features/feed/feed.css";
import "./pages/ListPageEnd.css";
// IGDB's line comes in the pages' own HTML (functions/src/igdbCredit.ts), and under the feed and the boards.
import "./ui/IgdbCredit.css";
// One's lists, the Share window and the way to reload are on the app's own pages and on the pages that come later.
import "./ui/ReloadButton.css";
import "./features/ranking/sharing.css";
import "./features/boards/boards.css";
// A card's tier is drawn on its page and, beside the card's words, in the staff's queues.
import "./features/tierboard/card.css";
