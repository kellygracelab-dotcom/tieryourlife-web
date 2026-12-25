/**
 * Whether search engines may show the site (audit WB30): the one switch.
 *
 * Closed, every page says `noindex`, as since the launch. Open, the home page,
 * the sections, the topics, the house lists and About no longer say it, and
 * robots.txt names the sitemap; everything else (people's lists, rankings,
 * profiles, search, settings, one's own lists, admin) goes on saying it. The
 * function reads it for the pages it draws, the build for the home page and
 * robots.txt (config/search-pages.ts), so one release opens or closes both.
 *
 * Opened on Danylo's word of 25.12.2026 (WB30).
 */
export const SEARCH_OPEN: boolean = true;
