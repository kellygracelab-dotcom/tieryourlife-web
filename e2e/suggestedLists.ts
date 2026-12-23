import type { Page, Request, Route } from "@playwright/test";
import { mockBackend } from "./fixtures";

/** The three house lists a list begun at "Start with" offers its first cards from (features/boards/suggested.ts). */
export const POPULAR = {
  Films: { id: "U2agP2mKlTwD2H1srEMI", category: "film_tv" },
  Games: { id: "dASUJSZvXBH3RnsV3kr1", category: "games" },
  Books: { id: "BMqZt2LBLnabhNDGTpA9", category: "books" },
} as const;

const NAMES = [
  ["Alien", "Чужой", "Alien – Das unheimliche Wesen", "فضائي"],
  ["The Godfather", "Крёстный отец", "Der Pate", "العراب"],
  ["Casablanca", "Касабланка", "Casablanca", "الدار البيضاء"],
  // Named by the languages the list has them in; this one by none.
  ["Heat"],
  ["Jaws", "Челюсти", "Der weiße Hai", "الفك المفترس"],
  ["Vertigo", "Головокружение", "Aus dem Reich der Toten", "دوار"],
  // No picture: it is passed over, and the twelve go on after it.
  ["Without a picture", "Без картинки"],
  ["Psycho", "Психо", "Psycho", "سايكو"],
  ["Fargo", "Фарго", "Fargo", "فارغو"],
  ["Rocky", "Рокки", "Rocky", "روكي"],
  ["Amélie", "Амели", "Die fabelhafte Welt der Amélie", "أميلي"],
  ["Metropolis", "Метрополис", "Metropolis", "متروبوليس"],
  ["Rear Window", "Окно во двор", "Das Fenster zum Hof", "النافذة الخلفية"],
  // Past the twelfth.
  ["Thirteenth", "Тринадцатая"],
] as const;

export const NO_PICTURE = "Without a picture";
export const OFFERED = NAMES.map(([name]) => name)
  .filter((name) => name !== NO_PICTURE)
  .slice(0, 12);

export const pictureOf = (name: string): string =>
  `https://pictures.example.test/${encodeURIComponent(name)}.svg`;

const words = (at: number): Record<string, string> =>
  Object.fromEntries(
    NAMES.flatMap((names) => (names[at] === undefined ? [] : [[names[0], names[at]]])),
  );

/** One of the house's lists as the backend answers it: ranked, credited, translated. */
export const popularList = (id: string, category: string) => ({
  id,
  title: "Popular ones",
  authorUid: "house",
  authorName: "TierYourLife",
  authorPhotoUrl: null,
  category,
  itemCount: NAMES.length,
  coverImageUrl: null,
  previewImages: [],
  tierColors: ["#b03a32"],
  updatedAt: 1_700_000_000_000,
  takeCount: 12,
  tiers: [{ label: "S", caption: null, colorLight: "#b03a32", colorDark: "#f1948c" }],
  items: NAMES.map(([name], index) => ({
    title: name,
    imageUrl: name === NO_PICTURE ? null : pictureOf(name),
    credit: `Photographer ${index}`,
    attribution: { source: "commons", link: `https://commons.example.test/${index}` },
    ...(index === 1 ? { pictureFocus: { x: 0.5, y: 0.25, scale: 1.4 } } : {}),
    tierIndex: 0,
  })),
  translations: { ru: words(1), de: words(2), ar: words(3) },
});

const HUES = [12, 210, 45, 160, 330, 265, 90, 190, 20, 300, 130, 240, 60, 0];

/** A poster made here: two colours and a shape, one for each name. */
function poster(name: string): string {
  const at = Math.max(
    0,
    NAMES.findIndex((names) => names[0] === name),
  );
  const hue = HUES[at]!;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="342" height="513" viewBox="0 0 342 513">
<defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="hsl(${hue} 60% 62%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360} 55% 26%)"/></linearGradient></defs>
<rect width="342" height="513" fill="url(#g)"/><circle cx="${90 + ((at * 47) % 170)}" cy="${150 + ((at * 31) % 120)}" r="${50 + ((at * 13) % 45)}" fill="hsl(${(hue + 180) % 360} 70% 80% / .8)"/>
<path d="M0 ${330 + ((at * 17) % 60)} L171 ${250 + ((at * 23) % 60)} L342 360 V513 H0Z" fill="hsl(${hue} 40% 15% / .65)"/></svg>`;
}

export interface Popular {
  /** Every read of one of the three lists. */
  reads: Request[];
  /** Every request that would count one as taken, or anything sent of the list itself. */
  counted: string[];
  /** What the site says of its own use. */
  stats: string[];
}

/** The site's backend, with the three lists on it; `answer` says it another way. */
export async function popularBackend(
  page: Page,
  answer?: (route: Route, id: string, category: string) => Promise<void>,
): Promise<Popular> {
  const seen: Popular = { reads: [], counted: [], stats: [] };
  await mockBackend(page);
  await page.route("**/lists/lists/sections*", (route) =>
    route.fulfill({ json: { sections: [] } }),
  );
  await page.route("**/lists/stats", (route) => {
    seen.stats.push(route.request().postData() ?? "");
    return route.fulfill({ status: 204 });
  });
  await page.route("**/lists?*", (route) =>
    route.fulfill({ json: { items: [], nextCursor: null } }),
  );
  await page.route("https://pictures.example.test/**", (route) => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname.slice(1, -4));
    return route.fulfill({ contentType: "image/svg+xml", body: poster(name) });
  });
  for (const { id, category } of Object.values(POPULAR)) {
    await page.route(`**/lists/${id}{,/**,\\?*}`, async (route) => {
      const request = route.request();
      if (request.method() !== "GET" || !new URL(request.url()).pathname.endsWith(`/${id}`)) {
        seen.counted.push(`${request.method()} ${request.url()}`);
        return route.fulfill({ json: { counted: true } });
      }
      seen.reads.push(request);
      if (answer === undefined) await route.fulfill({ json: popularList(id, category) });
      else await answer(route, id, category);
    });
  }
  return seen;
}
