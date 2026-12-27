import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { forgetOpenListForTests } from "../features/boards/openVersion";
import { resetRunsForTests } from "../features/boards/publicationRuns";
import { forgetEveryRevisionToGoOver } from "../features/boards/publishedRevision";
import { forgetBoardSizeForTests } from "../features/tierboard/useBoardSize";
import { forgetToldForTests } from "../features/started/told";
import { resetStorageTroubleForTests } from "../lib/storage";
import { forgetPicturesCome } from "../lib/picturesCome";

afterEach(cleanup);

// A page of a hundred cards answers in a moment alone and in more than the
// default second with every worker busy: ListPage.test.tsx failed so, 26.12.2026.
// What does not come is still a failure, within the test's own fifteen seconds.
configure({ asyncUtilTimeout: 5_000 });

// jsdom cannot scroll, and says so loudly every time the router asks it to.
window.scrollTo = () => undefined;

afterEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

// What a blocked browser refused is held for the visit, and a test is a visit.
afterEach(() => resetStorageTroubleForTests());

// The site shows no board until Firebase has said who is here; a page test
// has no Firebase, and its boards are a guest's from the start.
window.localStorage.setItem("tyl:owners", "1");

// A test that switches to fake timers and fails before switching back would
// leave every later test in its file on a frozen clock.
afterEach(() => vi.useRealTimers());

// A publish on its way is kept outside the page (publicationRuns), and a test is a visit.
afterEach(() => resetRunsForTests());

// A refused Update met, kept for the tab: a test is a tab.
afterEach(() => forgetEveryRevisionToGoOver());

// What was told of the begun lists is kept for the visit, and a test is a visit.
afterEach(() => forgetToldForTests());

// The pictures that came are remembered for the visit, and a test is a visit.
afterEach(() => forgetPicturesCome());

// The list on the page keeps its unsaved version over a sign-in, and a test is a visit.
afterEach(() => forgetOpenListForTests());

// The window's size is read once and kept until it is resized; tests set it without saying so.
afterEach(() => forgetBoardSizeForTests());
