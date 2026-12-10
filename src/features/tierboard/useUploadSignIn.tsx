import { useState } from "react";
import { useSession } from "../../app/session";
import { strings } from "../../strings";
import { WebPictureSignIn } from "./WebPictureSignIn";

/**
 * Upload images for a guest: their own pictures live in an account, so the
 * prompt #361 made for a picture from the web says so before the device's
 * picker opens, not after a choice that would go nowhere (audit WU08). Cancel
 * leaves the page as it was, and adding by name stays open to everyone.
 *
 * Sign in does not open the picker afterwards: the sign-in takes the press
 * away (a tab on a computer, Google's page on a phone), and a browser opens a
 * picker only from a press. Back on the page with an account, the focus is on
 * Upload images again, and the next press opens the picker at once.
 */
export function useUploadSignIn(openPicker: () => void) {
  const { account, signIn } = useSession();
  const signedIn = account?.kind === "signedIn";
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  if (signedIn && trigger !== null) setTrigger(null);

  const choose = (button: HTMLButtonElement | null) => {
    if (signedIn || button === null) {
      openPicker();
      return;
    }
    // Safari does not focus a button on a tap; the prompt hands the focus back to it.
    button.focus({ preventScroll: true });
    setTrigger(button);
  };

  const prompt =
    trigger === null ? null : (
      <WebPictureSignIn
        trigger={trigger}
        title={strings.new.uploadSignIn}
        body={strings.new.uploadSignInCopy}
        cancel
        onClose={() => setTrigger(null)}
        onSignIn={() => {
          setTrigger(null);
          void signIn();
        }}
      />
    );
  return { choose, prompt, asking: trigger !== null };
}
