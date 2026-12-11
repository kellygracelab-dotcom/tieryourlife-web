import { useNavigate } from "react-router";
import { strings } from "../../strings";
import { FEED_TOP_PANE_PATH, useIsOwner, usePinToTop, type PinProps } from "./feedTop";

/**
 * "Pin to feed top" in a list's ⋮ menu, for the owner alone (Designer's
 * brief, 11.12.2026, section 3). Anybody else sees nothing here, and the
 * backend refuses them anyway.
 */
export function PinToTopItem({
  listId,
  notify,
  deps,
  owner,
}: PinProps & {
  /** Known already, as in the admin's Lists pane; asked otherwise. */ owner?: boolean;
}) {
  return owner === undefined ? (
    <AskedPinItem listId={listId} notify={notify} deps={deps} />
  ) : owner ? (
    <PinItem listId={listId} notify={notify} deps={deps} />
  ) : null;
}

/** On a list's page: the owner is asked for, and the notice leads into the pane. */
function AskedPinItem(props: PinProps) {
  const navigate = useNavigate();
  const open = () => void navigate(FEED_TOP_PANE_PATH);
  return useIsOwner() ? <PinItem {...props} open={open} /> : null;
}

function PinItem(props: PinProps) {
  const { pin, busy } = usePinToTop(props);
  return (
    <li>
      <button type="button" className="menu__action" disabled={busy} onClick={pin}>
        {strings.feedTop.pin}
      </button>
    </li>
  );
}
