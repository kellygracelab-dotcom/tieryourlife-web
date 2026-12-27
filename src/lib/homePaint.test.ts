import { afterEach, beforeEach, expect, it } from "vitest";
import { homePaint, readHomePaint } from "./homePaint";

const root = document.documentElement;

beforeEach(() => {
  document.body.innerHTML = `<div data-first-paint="home"><div class="home" lang="uk">
    <a class="section-tile" href="/s/anime?hl=uk" style="--tint-light: #111111; --tint-dark: #222222"><span class="ms"></span><span>Аніме</span></a>
    <a class="list-card__main" href="/l/abc12345?hl=uk"><span class="art"></span><span><bdi>Фільми</bdi></span></a>
  </div></div>`;
});

afterEach(() => {
  delete root.dataset.signedIn;
  delete root.dataset.otherLanguage;
  document.body.innerHTML = "";
  readHomePaint("en");
});

it("reads the sections and the lists the page came with", () => {
  readHomePaint("uk");
  expect(homePaint()).toEqual({
    sections: [{ id: "anime", name: "Аніме", tint: { light: "#111111", dark: "#222222" } }],
    lists: [{ id: "abc12345", name: "Фільми" }],
  });
});

it("takes nothing that was not shown: another language, somebody signed in, another page", () => {
  readHomePaint("de");
  expect(homePaint()).toBeNull();
  root.dataset.signedIn = "";
  readHomePaint("uk");
  expect(homePaint()).toBeNull();
  delete root.dataset.signedIn;
  root.dataset.otherLanguage = "";
  readHomePaint("uk");
  expect(homePaint()).toBeNull();
  delete root.dataset.otherLanguage;
  document.body.innerHTML = "";
  readHomePaint("uk");
  expect(homePaint()).toBeNull();
});
