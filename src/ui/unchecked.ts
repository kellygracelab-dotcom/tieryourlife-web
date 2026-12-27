import type { ApiError } from "../api/errors";
import { reloadAfresh } from "../lib/reloadAfresh";
import { strings } from "../strings";
import type { SnackbarNotice } from "./Snackbar";

/**
 * What a press says when the server could not tell the browser from a robot
 * (401 APP_UNVERIFIED). After one refusal Firebase asks for no new token for a
 * day, for as long as the page stays open: "Try again" could never work, and
 * loading the page again does (Backend, 27.12.2026).
 */
export const uncheckedText = (): string => strings.list.uncheckedSend;

export const uncheckedNotice = (): SnackbarNotice => ({
  text: uncheckedText(),
  action: { text: strings.boot.reload, onClick: () => void reloadAfresh() },
  long: true,
});

/** That, with Reload; or `otherwise` for any other failure. */
export const noticeOf = (error: ApiError, otherwise: SnackbarNotice): SnackbarNotice =>
  error.kind === "appUnverified" ? uncheckedNotice() : otherwise;
