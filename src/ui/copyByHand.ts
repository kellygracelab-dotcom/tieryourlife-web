import { strings } from "../strings";
import type { SnackbarNotice } from "./Snackbar";

/** The clipboard said no: the address in a field of its own, which one press selects. */
export const copyByHand = (address: string): SnackbarNotice => ({
  text: strings.share.copyByHand,
  address,
  long: true,
});
