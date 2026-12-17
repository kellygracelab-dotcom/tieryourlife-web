import { expect, test, type Locator, type Page } from "@playwright/test";
import { shot, signIn } from "./signedIn";

/*
 * What waits for staff, on the avatar in the bar (Designer, 11.12.2026):
 * Material's badge at the face's top corner, the same number as the menu's
 * Admin pill, a count of its own on each queue of the admin page, and a
 * decision lowers it. Every request the page makes is answered here.
 */

/** The vite server's backend paths: whatever a test does not answer is a 404, never a real call. */
const BACKEND = /^\/(lists|boards|api|img|adoptGuestCredits|3\/search)(\/|$)/;

interface Counts {
  reports: number;
  proposals: number;
  awaitingApproval: number;
  updatesAwaiting: number;
  subjectReports: number;
}

const waitingList = (id: string, title: string) => ({
  id,
  title,
  authorUid: "u2",
  authorName: "Fern",
  authorPhotoUrl: null,
  category: "film_tv",
  itemCount: 7,
  coverImageUrl: null,
  previewImages: [],
  tierColors: ["#ff7f7f"],
  updatedAt: Date.now() - 60_000,
  takeCount: 0,
  publishedAt: Date.now() - 60_000,
  underReview: false,
  publishedBy: { uid: "u2", name: "Fern" },
});

/**
 * A signed-in person, staff or not, with the backend's counts. A list
 * approved here leaves the queue and the count, as the backend's would.
 */
async function openAs(page: Page, staff: boolean, counts: Counts) {
  // Registered first, so asked last: what nothing below answers is a 404.
  await page.route(
    (url) => BACKEND.test(url.pathname),
    (route) => route.fulfill({ status: 404, json: { error: "NOT_MOCKED", code: "NOT_FOUND" } }),
  );
  await signIn(page);
  const asked = { counts: 0 };
  const queue = [waitingList("L-one", "Ramen in Lviv"), waitingList("L-two", "Frieren cast")];
  if (staff) {
    await page.route("**/lists/reports", (route) => route.fulfill({ json: { reports: [] } }));
    await page.route("**/lists/sections", (route) =>
      route.fulfill({ json: { sections: [], role: "moderator", version: 1 } }),
    );
    await page.route("**/lists/admin/approvals", (route) =>
      route.fulfill({ json: { lists: queue } }),
    );
    await page.route("**/lists/*/approve", (route) => {
      const id = new URL(route.request().url()).pathname.split("/")[2];
      queue.splice(
        queue.findIndex((list) => list.id === id),
        1,
      );
      counts.awaitingApproval -= 1;
      return route.fulfill({ status: 204 });
    });
  }
  // Answered to staff only, as the backend does; a test for anybody else counts the asking.
  await page.route("**/lists/admin/counts", (route) => {
    asked.counts += 1;
    return staff
      ? route.fulfill({ json: counts })
      : route.fulfill({ status: 403, json: { error: "Not staff", code: "NOT_YOURS" } });
  });
  return asked;
}

const avatar = (page: Page) => page.locator("summary.menu__button--face");
const badge = (page: Page) => avatar(page).locator(".count-badge");

/** The badge's drawing, and the colours it should take from the theme. */
const lookOf = (badgeAt: Locator) =>
  badgeAt.evaluate((element) => {
    const style = getComputedStyle(element);
    const probe = document.createElement("span");
    document.body.append(probe);
    const colourOf = (token: string) => {
      probe.style.color = `var(${token})`;
      return getComputedStyle(probe).color;
    };
    const theme = {
      error: colourOf("--error"),
      onError: colourOf("--on-error"),
      paper: colourOf("--paper"),
    };
    probe.remove();
    const box = element.getBoundingClientRect();
    const face = element.parentElement!.querySelector(".face")!.getBoundingClientRect();
    return {
      height: style.height,
      minWidth: style.minWidth,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      outlineWidth: style.outlineWidth,
      outlineStyle: style.outlineStyle,
      outlineColor: style.outlineColor,
      background: style.backgroundColor,
      color: style.color,
      theme,
      box: { left: box.left, top: box.top, width: box.width, height: box.height },
      face: { left: face.left, right: face.right, top: face.top, width: face.width },
    };
  });

test.describe("the admin badge on the avatar", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`staff see what waits on the face, drawn as Material's badge (${scheme})`, async ({
      page,
    }, info) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openAs(page, true, {
        reports: 1,
        proposals: 0,
        awaitingApproval: 2,
        updatesAwaiting: 0,
        subjectReports: 0,
      });
      await page.goto("/b");
      await expect(badge(page)).toHaveText("3");
      await expect(avatar(page)).toHaveAttribute("aria-label", "Your account, 3 waiting");
      await expect(badge(page)).toHaveAttribute("aria-hidden", "true");
      await expect(badge(page)).toBeVisible();

      const look = await lookOf(badge(page));
      expect(look.height).toBe("16px");
      expect(look.minWidth).toBe("16px");
      expect(look.fontSize).toBe("11px");
      expect(look.fontWeight).toBe("500");
      expect(look.outlineWidth).toBe("2px");
      expect(look.outlineStyle).toBe("solid");
      expect(look.outlineColor).toBe(look.theme.paper);
      expect(look.background).toBe(look.theme.error);
      expect(look.color).toBe(look.theme.onError);
      expect(look.box.height).toBe(16);
      expect(look.box.width).toBeGreaterThanOrEqual(16);
      // At the face's top end corner: above its top, starting past its middle.
      expect(look.box.top).toBeLessThan(look.face.top);
      expect(look.box.left).toBeGreaterThan(look.face.left + look.face.width / 2);
      expect(look.box.left + look.box.width).toBeGreaterThan(look.face.right);
      // Whole inside the window, a phone's narrow bar included.
      const width = page.viewportSize()?.width ?? 0;
      expect(look.box.left + look.box.width).toBeLessThanOrEqual(width);
      await shot(page, `badge-${info.project.name}-${scheme}`);

      // The menu's Admin row says the same number in its pill.
      await avatar(page).click();
      await expect(page.getByRole("link", { name: /Admin/ }).locator(".menu__pill")).toHaveText(
        "3",
      );
      await shot(page, `badge-${info.project.name}-${scheme}-menu`);
    });
  }

  test("shows 99+ above 99, and the full count in the button's name", async ({ page }) => {
    await openAs(page, true, {
      reports: 70,
      proposals: 30,
      awaitingApproval: 5,
      updatesAwaiting: 0,
      subjectReports: 0,
    });
    await page.goto("/b");
    await expect(badge(page)).toHaveText("99+");
    await expect(avatar(page)).toHaveAttribute("aria-label", "Your account, 105 waiting");
    const look = await lookOf(badge(page));
    expect(look.box.height).toBe(16);
    expect(look.box.left + look.box.width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  });

  test("staff see each queue's own count in the admin page, and a decision lowers it", async ({
    page,
  }, info) => {
    const counts = {
      reports: 1,
      proposals: 2,
      awaitingApproval: 2,
      updatesAwaiting: 0,
      subjectReports: 3,
    };
    const asked = await openAs(page, true, counts);
    await page.goto("/admin");
    const panes = page.getByRole("navigation", { name: "Admin" });
    await expect(panes.getByRole("link", { name: "Awaiting approval, 2 waiting" })).toBeVisible();
    await expect(panes.getByRole("link", { name: "Reports, 4 waiting" })).toBeVisible();
    await expect(panes.getByRole("link", { name: "Proposals, 2 waiting" })).toBeVisible();
    await expect(
      panes
        .getByRole("link", { name: "Updates to check", exact: true })
        .locator(".admin__pane-count"),
    ).toHaveCount(0);
    await expect(
      panes.getByRole("link", { name: "Sections", exact: true }).locator(".admin__pane-count"),
    ).toHaveCount(0);
    await expect(badge(page)).toHaveText("8");
    // The bar and the admin page share one question.
    expect(asked.counts).toBe(1);
    await shot(page, `badge-${info.project.name}-admin-panes`);

    await page.goto("/admin/approvals");
    await expect(badge(page)).toHaveText("8");
    const cards = page.getByRole("list", { name: "Awaiting approval" }).getByRole("listitem");
    await cards.first().getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.locator(".snackbar")).toContainText("Approved. It’s in the feed now.");
    await expect(badge(page)).toHaveText("7");
    await expect(avatar(page)).toHaveAttribute("aria-label", "Your account, 7 waiting");
    if (await panes.isVisible()) {
      await expect(panes.getByRole("link", { name: "Awaiting approval, 1 waiting" })).toBeVisible();
    }
  });

  test("a person who is not staff sees no badge and never asks for the count", async ({ page }) => {
    const asked = await openAs(page, false, {
      reports: 5,
      proposals: 5,
      awaitingApproval: 5,
      updatesAwaiting: 5,
      subjectReports: 5,
    });
    // The backend's refusal of the reports is what says this person is not staff.
    const refused = page.waitForResponse((response) => response.url().endsWith("/lists/reports"));
    await page.goto("/b");
    expect((await refused).status()).toBe(403);
    await expect(avatar(page)).toBeVisible();
    await expect(avatar(page)).toHaveAttribute("aria-label", "Your account");
    await avatar(page).click();
    await expect(page.locator(".menu__list").getByRole("link", { name: "Settings" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Admin/ })).toHaveCount(0);
    await expect(badge(page)).toHaveCount(0);
    expect(asked.counts).toBe(0);
  });
});
