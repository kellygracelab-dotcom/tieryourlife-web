import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { localeInAddress } from "../../lib/locale";
import { type KeyValueStore, memoryStore } from "../../lib/storage";
import { keepAndReload, LanguageCard } from "./LanguageCard";

describe("LanguageCard", () => {
  it("is not there while the site speaks one language", () => {
    const { container } = render(<LanguageCard locales={["en"]} current="en" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("offers each language under its own name and marks the one in use", () => {
    render(<LanguageCard locales={["en", "uk", "ar"]} current="uk" />);
    const group = screen.getByRole("radiogroup", { name: "Language" });
    const names = within(group)
      .getAllByRole("radio")
      .map((radio) => radio.textContent);
    expect(names).toEqual(["English", "Українськаcheck", "العربية"]);
    expect(within(group).getByRole("radio", { name: /Українська/ })).toBeChecked();
    expect(within(group).getByRole("radio", { name: "English" })).not.toBeChecked();
    // A name is read out in its own language, not spelled in English.
    expect(within(group).getByRole("radio", { name: "العربية" })).toHaveAttribute("lang", "ar");
  });

  it("hands over the language pressed, and leaves the one in use alone", async () => {
    const choose = vi.fn();
    render(<LanguageCard locales={["en", "uk"]} current="en" choose={choose} />);
    await userEvent.click(screen.getByRole("radio", { name: /English/ }));
    expect(choose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("radio", { name: "Українська" }));
    expect(choose).toHaveBeenCalledExactlyOnceWith("uk");
  });

  it("is one Tab stop whose arrows move without reloading, and whose Enter takes the language", async () => {
    const choose = vi.fn();
    render(<LanguageCard locales={["en", "uk", "ar"]} current="uk" choose={choose} />);
    // Radios straight in the group: no list items cut off from their list.
    expect(screen.queryByRole("listitem")).toBeNull();
    await userEvent.tab();
    expect(screen.getByRole("radio", { name: /Українська/ })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("radio", { name: "العربية" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("radio", { name: "English" })).toHaveFocus();
    expect(choose).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    expect(choose).toHaveBeenCalledExactlyOnceWith("en");
    await userEvent.tab();
    expect(document.body).toHaveFocus();
  });

  it("reloads into a language kept on the device, and asks for it in the address when nothing is kept", () => {
    const go = vi.fn();
    keepAndReload("de", memoryStore(), go);
    expect(go).toHaveBeenCalledExactlyOnceWith(null);

    go.mockClear();
    const blocked: KeyValueStore = { read: () => null, write: () => false, remove: () => {} };
    keepAndReload("de", blocked, go);
    const address = new URL(go.mock.calls[0]![0] as string);
    expect(address.pathname).toBe(window.location.pathname);
    expect(localeInAddress(address.search)).toBe("de");
  });

  // Audit WB29: a link's ?hl= wins over the kept language, so a new choice takes it off the address.
  it("takes a link's language off the address, so the one just chosen opens", () => {
    const before = window.location.href;
    window.history.replaceState(null, "", "/l/abc12345?hl=uk&x=1");
    try {
      const go = vi.fn();
      const store = memoryStore();
      keepAndReload("de", store, go);
      expect(go).toHaveBeenCalledExactlyOnceWith(`${window.location.origin}/l/abc12345?x=1`);
      expect(store.read("tyl:locale")).toBe("de");

      go.mockClear();
      const blocked: KeyValueStore = { read: () => null, write: () => false, remove: () => {} };
      keepAndReload("de", blocked, go);
      const address = new URL(go.mock.calls[0]![0] as string);
      expect(address.searchParams.has("hl")).toBe(false);
      expect(localeInAddress(address.search)).toBe("de");
    } finally {
      window.history.replaceState(null, "", before);
    }
  });

  it("leaves the home page of another language for the plain one", () => {
    const before = window.location.href;
    window.history.replaceState(null, "", "/uk?x=1");
    try {
      const go = vi.fn();
      keepAndReload("de", memoryStore(), go);
      expect(go).toHaveBeenCalledExactlyOnceWith(`${window.location.origin}/?x=1`);
      const blocked: KeyValueStore = { read: () => null, write: () => false, remove: () => {} };
      keepAndReload("de", blocked, go);
      expect(go).toHaveBeenLastCalledWith(`${window.location.origin}/?x=1&lang=de`);
    } finally {
      window.history.replaceState(null, "", before);
    }
  });
});
