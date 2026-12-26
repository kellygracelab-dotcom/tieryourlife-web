/**
 * One card's picture as production gives it: the page's own data (tyl-preload,
 * read from Firestore) names Storage's address, GET /lists/{id} the site's.
 */
export const pagePicture = (listId: string, name: string): string =>
  `https://firebasestorage.googleapis.com/v0/b/tieryourlife.firebasestorage.app/o/published%2F${listId}%2F${name}?alt=media`;

export const apiPicture = (listId: string, name: string): string =>
  `https://tieryourlife.com/img/original/published/${listId}/${name}`;
