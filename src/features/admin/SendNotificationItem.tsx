import { Link } from "react-router";
import { strings } from "../../strings";
import { useModerator } from "../moderation/useModerator";
import { notifyPersonPath } from "./pushLinks";
import { useAdminRole } from "./useAdminRole";

/**
 * "Send a notification" in the ⋮ of an author's page: the owner's alone
 * (Designer's brief of 11.12, П3). Only staff ask who they are to the admin,
 * so everybody else costs nothing more than the staff check they already have.
 */
export function SendNotificationItem({ uid }: { uid: string }) {
  const moderator = useModerator();
  return moderator.status === "yes" ? <OwnerItem uid={uid} /> : null;
}

function OwnerItem({ uid }: { uid: string }) {
  const role = useAdminRole();
  if (role.status !== "admin" || role.role !== "owner") return null;
  return (
    <li>
      <Link className="menu__action" to={notifyPersonPath(uid)}>
        {strings.push.sendNotification}
      </Link>
    </li>
  );
}
