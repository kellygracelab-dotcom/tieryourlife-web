import { afterEach, expect, it, vi } from "vitest";
import { ApiFailure } from "../api/errors";
import { leftServedPage, orServed, resetServedPageForTests } from "./servedPage";
import { beginWork } from "./work";

afterEach(() => {
  resetServedPageForTests();
  vi.useRealTimers();
});

const refused = () => Promise.reject(new ApiFailure({ kind: "appUnverified" }));
const at = (path: string) => ({ path: () => path, reload: vi.fn() });

it("loads the page from the server once, whatever it was refused, and waits for it", async () => {
  vi.useFakeTimers();
  leftServedPage();
  const deps = at("/l/a");
  const said = vi.fn();
  orServed(refused(), deps).catch(said);
  orServed(refused(), deps).catch(said);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(deps.reload).toHaveBeenCalledOnce();
  expect(said).not.toHaveBeenCalled();
  // The load never came: the page says what it always said.
  await vi.advanceTimersByTimeAsync(6_000);
  expect(said).toHaveBeenCalledTimes(2);
});

it.each(["/", "/l/a", "/r/abcdefgh", "/s/games", "/s/games/t/chess"])(
  "knows %s for a page the server draws",
  async (path) => {
    vi.useFakeTimers();
    leftServedPage();
    const deps = at(path);
    void orServed(refused(), deps).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(deps.reload).toHaveBeenCalledOnce();
  },
);

it("says the refusal where a load would bring nothing", async () => {
  // The page the tab was loaded with: again would be round and round.
  const here = at("/l/a");
  await expect(orServed(refused(), here)).rejects.toThrow();
  expect(here.reload).not.toHaveBeenCalled();
  leftServedPage();
  for (const path of ["/search", "/b/mine", "/b/new", "/u/ana", "/settings"]) {
    const deps = at(path);
    await expect(orServed(refused(), deps)).rejects.toThrow();
    expect(deps.reload).not.toHaveBeenCalled();
  }
  // Something is on its way out: not cut short.
  const over = beginWork();
  const busy = at("/l/a");
  await expect(orServed(refused(), busy)).rejects.toThrow();
  over();
  expect(busy.reload).not.toHaveBeenCalled();
  // Any other failure is no matter for a load.
  const offline = at("/l/a");
  await expect(
    orServed(Promise.reject(new ApiFailure({ kind: "offline" })), offline),
  ).rejects.toThrow();
  expect(offline.reload).not.toHaveBeenCalled();
});
