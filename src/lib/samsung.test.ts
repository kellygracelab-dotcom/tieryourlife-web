import { describe, expect, it } from "vitest";
import { markSamsung } from "./samsung";

describe("markSamsung", () => {
  it("marks the page in Samsung's browser alone", () => {
    const page = document.createElement("html");
    markSamsung(
      page,
      "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36",
    );
    expect(page.dataset.browser).toBeUndefined();
    markSamsung(
      page,
      "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/31.0 Chrome/143.0.0.0 Mobile Safari/537.36",
    );
    expect(page.dataset.browser).toBe("samsung");
  });
});
