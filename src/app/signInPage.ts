import { completeSignIn, redirectToGoogle } from "../lib/signIn";
import { runSignInTab } from "../lib/signInTab";
import { strings } from "../strings";
import { signInDeps } from "./signInDeps";

// This route only owns the redirect. Board ownership, sync and any action
// that requested sign-in continue in the original page.
export async function openSignInPage(root: HTMLElement): Promise<void> {
  document.title = strings.nav.signIn + " · " + strings.brand;
  root.textContent = strings.nav.opening;
  // Browsers may restore this page from the back/forward cache on Back from
  // Google. Re-enter the returning branch just as for a fresh navigation.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) window.location.reload();
  });
  try {
    await runSignInTab(
      location.hash.slice(1),
      () => redirectToGoogle(signInDeps),
      () => completeSignIn(signInDeps),
    );
  } finally {
    root.textContent = strings.nav.returnToBoard;
    window.close();
  }
}
