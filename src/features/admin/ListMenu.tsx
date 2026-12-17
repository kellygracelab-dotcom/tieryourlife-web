import type { ReactNode } from "react";
import type { Marks } from "../../api/communityAdmin";
import { fill, strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import { Menu } from "../../ui/Menu";
import type { ListActions, MenuList } from "./listActions";

const words = () => strings.admin.community;

/** A list's own page on the site. */
export const listHref = (id: string): string => `/l/${encodeURIComponent(id)}`;

/**
 * The items of the list menu (BRIEF v2, section 5; after-1, after-7): each
 * switch says its opposite once on, a house list has no Staff pick item at
 * all, and Pin to top is the owner's (the feed's top is theirs alone).
 */
export function ListMenuItems({
  list,
  marks,
  actions,
  owner,
  open = true,
}: {
  list: MenuList;
  marks: Marks;
  actions: ListActions;
  owner: boolean;
  /** Open the list, left out where the row has its own. */
  open?: boolean;
}) {
  const busy = actions.busy.has(list.id);
  const item = (text: string, onClick: () => void, icon?: "star" | "publish") => (
    <li>
      <button
        type="button"
        className="menu__action menu__row community-menu__item"
        disabled={busy}
        onClick={onClick}
      >
        {icon !== undefined && <Icon name={icon} />}
        <span>{text}</span>
      </button>
    </li>
  );
  return (
    <>
      {item(marks.offNew ? words().putBackInNew : words().removeFromNew, () =>
        actions.flip(list, "new", marks),
      )}
      {item(marks.offHome ? words().showOnHome : words().keepOffHome, () =>
        actions.flip(list, "home", marks),
      )}
      {!list.house &&
        item(
          marks.staffPick ? words().removeStaffPick : words().makeStaffPick,
          () => actions.flip(list, "pick", marks),
          "star",
        )}
      {owner && (
        <>
          <li className="menu__divider" role="separator" />
          {item(words().pinToTop, () => actions.pin(list), "publish")}
        </>
      )}
      {open && (
        <li>
          <a
            className="menu__action menu__row community-menu__item"
            href={listHref(list.id)}
            target="_blank"
            rel="noopener"
          >
            <Icon name="open_in_new" />
            <span>{words().openList}</span>
          </a>
        </li>
      )}
    </>
  );
}

/** The ⋮ of a list, with the menu's items and any of the place's own after them. */
export function ListMenu({
  list,
  marks,
  actions,
  owner,
  button,
  children,
}: {
  list: MenuList;
  marks: Marks;
  actions: ListActions;
  owner: boolean;
  /** The button's face: ⋮ unless said. */
  button?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Menu
      label={fill(words().listMenu, { title: list.title })}
      button={button ?? <Icon name="more_vert" />}
      buttonClassName={button === undefined ? "menu__button" : "btn btn--filled community-actions"}
    >
      <ListMenuItems list={list} marks={marks} actions={actions} owner={owner} />
      {children}
    </Menu>
  );
}
