import { reloadAfresh } from "../lib/reloadAfresh";
import { strings } from "../strings";
import { Button } from "./Button";
import "./ReloadButton.css";

/** Loads the page again, under the words that ask for it (unchecked.ts). */
export function ReloadButton({ onClick = () => void reloadAfresh() }: { onClick?: () => void }) {
  return (
    <Button variant="tonal" icon="refresh" className="reload-button" onClick={onClick}>
      {strings.boot.reload}
    </Button>
  );
}
