import { render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { setStrings } from "../strings";
import { badgeText, waitingLabel } from "./badgeText";
import { CountBadge } from "./CountBadge";

afterEach(() => setStrings("en", null));

describe("CountBadge", () => {
  it("writes 1 to 99 as the number and anything above as 99+", () => {
    expect(badgeText(1)).toBe("1");
    expect(badgeText(99)).toBe("99");
    expect(badgeText(100)).toBe("99+");
    expect(badgeText(12_345)).toBe("99+");
  });

  it("is nothing at all at 0: no dot and no zero", () => {
    expect(badgeText(0)).toBeNull();
    expect(badgeText(-1)).toBeNull();
    const { container } = render(<CountBadge count={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("is hidden from a screen reader, which hears the count in its owner's name", () => {
    const { container } = render(<CountBadge count={100} className="x" />);
    const badge = container.querySelector(".count-badge");
    expect(badge).toHaveTextContent("99+");
    expect(badge).toHaveAttribute("aria-hidden", "true");
    expect(badge).toHaveClass("x");
  });

  it("names its owner with the count, by the language's plural rules", () => {
    expect(waitingLabel("Your account", 3)).toBe("Your account, 3 waiting");
    expect(waitingLabel("Your account", 1)).toBe("Your account, 1 waiting");
    expect(waitingLabel("Your account", 0)).toBe("Your account");
    setStrings("uk", {
      admin: {
        namedWaiting: {
          one: "{name}, {n} чекає",
          few: "{name}, {n} чекають",
          many: "{name}, {n} чекають",
          other: "{name}, {n} чекають",
        },
      },
    });
    expect(waitingLabel("Ваш акаунт", 1)).toBe("Ваш акаунт, 1 чекає");
    expect(waitingLabel("Ваш акаунт", 3)).toBe("Ваш акаунт, 3 чекають");
  });
});
