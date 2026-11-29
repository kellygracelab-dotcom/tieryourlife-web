import { RouterProvider, type DataRouter } from "react-router";

/**
 * The router's pages, drawn as soon as the router moves. Its moves are not
 * React transitions: a transition waits behind every other update and for
 * anything that suspends, and a page busy with itself left the address at
 * /b and the list on the screen, Back dead too, until a reload (Danylo's
 * Pizza styles, 29.11: the view transition gave up after 4 s and the move
 * never came). Now a move is drawn like a press; a page that suspends shows
 * its own placeholder.
 */
export function SiteRouter({ router }: { router: DataRouter }) {
  return <RouterProvider router={router} useTransitions={false} />;
}
