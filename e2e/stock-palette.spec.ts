import { expect, test } from "@playwright/test";
import { mockBackend, nameNewList } from "./fixtures";

const stock = [
  ["S", "#B03A32", "#F1948C", "#B03A32"],
  ["A", "#C06A25", "#E9A867", "#C06A25"],
  ["B", "#B88A00", "#D8C05A", "#B88A00"],
  ["C", "#3F7F55", "#7FC393", "#3F7F55"],
  ["D", "#3C6E99", "#86B8DE", "#3C6E99"],
];
const old = [
  ...stock,
  ["B-old", "#a98b1f", "#d8c05a", "#B88A00"],
  ["C-picker", "#3f7f55", "#8fd3a3", "#3F7F55"],
  ["D-picker", "#3c6e99", "#8fc3e8", "#3C6E99"],
  ["Purple", "#6B4E9E", "#C9A9F0", "#6B4E9E"],
  ["Teal", "#2F7D7D", "#7ED4D4", "#2F7D7D"],
  ["Pink", "#A63A66", "#F09BB9", "#A63A66"],
  ["Custom", "#3F7F55", "#86B8DE", "Custom"],
];

for (const theme of ["light", "dark"] as const) {
  for (const kind of ["new", "Android"]) {
    test(`CT-002 ${theme} theme: stock swatches and no-op saves on the ${kind} board`, async ({
      page,
    }) => {
      await mockBackend(page);
      await page.emulateMedia({ colorScheme: theme });
      if (kind === "new") {
        await page.goto("/b/new");
        await nameNewList(page, "Fresh palette");
      } else {
        await page.addInitScript((rows) => {
          if (localStorage.getItem("tyl:board:old-palette") !== null) return;
          const tiers = rows.map(([label, colorLight, colorDark], position) => ({
            uid: "row" + position,
            label,
            colorLight,
            colorDark,
            caption: null,
            isPool: false,
            position,
          }));
          localStorage.setItem(
            "tyl:board:old-palette",
            JSON.stringify({
              uid: "old-palette",
              title: "Android import",
              editedAt: 100,
              tiers: [
                ...tiers,
                { uid: "pool", label: "Pool", position: tiers.length, isPool: true },
              ],
              items: [],
            }),
          );
        }, old);
        await page.goto("/b/old-palette");
      }
      const key = "tyl:board:" + new URL(page.url()).pathname.split("/").pop();
      const stored = () => page.evaluate((key) => localStorage.getItem(key), key);
      const before = await stored();
      expect(before).toBeTruthy();
      for (const [label, , , swatch] of kind === "new" ? stock : old) {
        await page.getByRole("button", { name: "Edit tier " + label, exact: true }).press("Enter");
        const dialog = page.getByRole("dialog");
        await expect(dialog.getByRole("button", { name: swatch, exact: true })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        if (swatch !== "Custom")
          await dialog.getByRole("button", { name: swatch, exact: true }).click();
        await dialog.getByRole("button", { name: "Save", exact: true }).click();
        await expect(dialog).toHaveCount(0);
      }
      expect(await stored()).toBe(before);
    });
  }
}
