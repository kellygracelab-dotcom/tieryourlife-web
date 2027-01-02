import { describe, expect, it, vi } from "vitest";
import {
  approveSectionAsTopic,
  approveUpdate,
  heldWhyOf,
  loadHeldUpdate,
  loadHeldUpdates,
  refuseUpdate,
  createTopic,
  editTopic,
  finishDecision,
  loadAdminLists,
  loadFeedTop,
  loadHouseLists,
  loadSearchMisses,
  mergeSectionIntoTopic,
  moveList,
  publishAsHouse,
  replaceHouseList,
  saveFeedTop,
  takeDownHouseList,
} from "./admin";
import type { ApiClient } from "./client";
import type { PublishRequest } from "./lists";

function recordingClient(result: unknown) {
  const request = vi.fn(async () => result);
  const client: ApiClient = { request: request as ApiClient["request"] };
  return { client, request };
}

describe("admin", () => {
  it("makes a topic with a picture, and replaces, removes or keeps it in an edit", async () => {
    const { client, request } = recordingClient({ id: "t1" });
    await createTopic(client, { name: "Indies", section: "games", pictureId: "p1" });
    expect(request).toHaveBeenCalledWith("POST", "/lists/topics", {
      body: { name: "Indies", section: "games", pictureId: "p1" },
    });
    await editTopic(client, "t 1", { pictureId: null });
    expect(request).toHaveBeenLastCalledWith("PATCH", "/lists/topics/t%201", {
      body: { pictureId: null },
    });
    await editTopic(client, "t1", { name: "Indie games" });
    expect(request).toHaveBeenLastCalledWith("PATCH", "/lists/topics/t1", {
      body: { name: "Indie games" },
    });
  });

  it("sends a topic's translations and its picture's credit as they are", async () => {
    const { client, request } = recordingClient({ id: "t1" });
    const credit = {
      author: "Ann",
      license: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
      link: "https://commons.wikimedia.org/wiki/File:Indies.jpg",
    };
    await createTopic(client, {
      name: "Indies",
      section: "games",
      names: { uk: "Інді", de: "Indie-Spiele" },
      pictureId: "p1",
      pictureAttribution: credit,
    });
    expect(request).toHaveBeenCalledWith("POST", "/lists/topics", {
      body: {
        name: "Indies",
        section: "games",
        names: { uk: "Інді", de: "Indie-Spiele" },
        pictureId: "p1",
        pictureAttribution: credit,
      },
    });
    // "" takes a translation away, null takes the credit away.
    await editTopic(client, "t1", { names: { uk: "", ru: "Инди" }, pictureAttribution: null });
    expect(request).toHaveBeenLastCalledWith("PATCH", "/lists/topics/t1", {
      body: { names: { uk: "", ru: "Инди" }, pictureAttribution: null },
    });
  });

  it("reads one section's lists by topic, none, or all, a page after another", async () => {
    const { client, request } = recordingClient({ lists: [], nextCursor: null });
    await expect(loadAdminLists(client, { section: "games", topic: "none" })).resolves.toEqual({
      lists: [],
      nextCursor: null,
    });
    expect(request).toHaveBeenCalledWith("GET", "/lists/admin/lists", {
      query: { section: "games", topic: "none", sort: undefined, after: undefined },
    });
    await loadAdminLists(client, { section: "games", topic: "t1", sort: "popular", after: "x" });
    expect(request).toHaveBeenLastCalledWith("GET", "/lists/admin/lists", {
      query: { section: "games", topic: "t1", sort: "popular", after: "x" },
    });
  });

  it("moves a list into a topic, or into a section without one", async () => {
    const { client, request } = recordingClient(undefined);
    await moveList(client, "a b", { topicId: "t1" });
    expect(request).toHaveBeenCalledWith("POST", "/lists/a%20b/move", { body: { topicId: "t1" } });
    await moveList(client, "a", { category: "food", topicId: null });
    expect(request).toHaveBeenLastCalledWith("POST", "/lists/a/move", {
      body: { category: "food", topicId: null },
    });
  });

  it("approves a proposed section as a topic of another", async () => {
    const answer = { topic: { id: "t7" }, proposal: { id: "street-food" } };
    const { client, request } = recordingClient(answer);
    await expect(
      approveSectionAsTopic(client, "street-food", { section: "food", name: "Street eats" }),
    ).resolves.toEqual(answer);
    expect(request).toHaveBeenCalledWith("POST", "/lists/sections/street-food/approve-as-topic", {
      body: { section: "food", name: "Street eats" },
    });
  });

  it("merges a proposed section into the topic that has its name", async () => {
    const answer = { topic: { id: "t1" }, proposal: { id: "street-food", status: "merged" } };
    const { client, request } = recordingClient(answer);
    await expect(mergeSectionIntoTopic(client, "street food", "t1")).resolves.toEqual(answer);
    expect(request).toHaveBeenCalledWith("POST", "/lists/sections/street%20food/merge-into-topic", {
      body: { topic: "t1" },
    });
  });

  it("finishes a decision with the call the backend handed back, and no other", async () => {
    const { client, request } = recordingClient({});
    await finishDecision(client, "night markets", {
      action: "merge-into-topic",
      body: { topic: "t1" },
    });
    expect(request).toHaveBeenCalledWith(
      "POST",
      "/lists/sections/night%20markets/merge-into-topic",
      { body: { topic: "t1" } },
    );
    await expect(
      finishDecision(client, "p", { action: "../delete" as never, body: {} }),
    ).rejects.toThrow("Not a decision");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("publishes, replaces and takes down a house list at the editorial address", async () => {
    const body: PublishRequest = {
      title: "Best ramen",
      category: "food",
      coverImageUrl: null,
      coverPictureId: null,
      tiers: [],
      items: [],
    };
    const { client, request } = recordingClient({ id: "l1", topicId: null });
    await expect(publishAsHouse(client, body)).resolves.toEqual({ id: "l1", topicId: null });
    expect(request).toHaveBeenCalledWith("POST", "/lists/editorial", { body });
    await replaceHouseList(client, "l 1", body);
    expect(request).toHaveBeenLastCalledWith("PUT", "/lists/editorial/l%201", { body });
    await takeDownHouseList(client, "l1");
    expect(request).toHaveBeenLastCalledWith("DELETE", "/lists/editorial/l1");
  });

  it("hands on the revision a house publish or replace answered with", async () => {
    const body: PublishRequest = {
      title: "Best ramen",
      category: "food",
      coverImageUrl: null,
      coverPictureId: null,
      baseRevision: 2,
      tiers: [],
      items: [],
    };
    const { client, request } = recordingClient({ id: "l1", topicId: null, revision: 3 });
    await expect(replaceHouseList(client, "l1", body)).resolves.toEqual({
      id: "l1",
      topicId: null,
      revision: 3,
    });
    expect(request).toHaveBeenLastCalledWith("PUT", "/lists/editorial/l1", { body });
    const odd = recordingClient({ id: "l2", topicId: null, revision: -3 });
    await expect(publishAsHouse(odd.client, body)).resolves.toEqual({ id: "l2", topicId: null });
  });

  it("reads the house's lists a page after another, their covers only real pictures", async () => {
    const list = {
      id: "l1",
      title: "Best ramen",
      anonymous: true,
      authorUid: "",
      authorName: "",
      authorPhotoUrl: null,
      category: "food",
      itemCount: 3,
      coverImageUrl: "null",
      previewImages: [],
      tierColors: [],
      updatedAt: 0,
      takeCount: 0,
    };
    const { client, request } = recordingClient({ lists: [list], nextCursor: "c1" });
    const page = await loadHouseLists(client);
    expect(page.nextCursor).toBe("c1");
    expect(page.lists[0]?.coverImageUrl).toBeNull();
    expect(request).toHaveBeenCalledWith("GET", "/lists/editorial", {
      query: { after: undefined },
    });
    await loadHouseLists(client, "c1");
    expect(request).toHaveBeenLastCalledWith("GET", "/lists/editorial", { query: { after: "c1" } });
    // An answer without its fields reads as an empty last page.
    const empty = recordingClient({});
    await expect(loadHouseLists(empty.client)).resolves.toEqual({ lists: [], nextCursor: null });
  });

  it("reads the searches that found nothing, none when the answer has no field", async () => {
    const miss = { q: "sumo", count: 2, lastAt: 1 };
    const { client, request } = recordingClient({ misses: [miss] });
    await expect(loadSearchMisses(client)).resolves.toEqual([miss]);
    expect(request).toHaveBeenCalledWith("GET", "/lists/search-misses");
    await expect(loadSearchMisses(recordingClient({}).client)).resolves.toEqual([]);
  });

  // Updates held for staff (CONTRACT, Updates held for staff; 29.11.2026).
  it("reads the held Updates, each with the list as it is and as it would be", async () => {
    const before = { id: "L 1", title: "Pizza styles", itemCount: 3, previewImages: ["a"] };
    const after = { id: "L 1", title: "Pizza styles!", itemCount: 4, previewImages: ["a", "b"] };
    const { client, request } = recordingClient({
      updates: [
        {
          id: "L 1",
          revision: 7,
          submittedAt: 1000,
          why: { words: { sexual: 0.7 }, pictures: [{ name: "p.webp", adult: "POSSIBLE" }] },
          before,
          after,
          publishedBy: { uid: "u1", name: "Ann" },
        },
      ],
    });
    const { updates } = await loadHeldUpdates(client);
    expect(request).toHaveBeenCalledWith("GET", "/lists/admin/updates");
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({
      id: "L 1",
      revision: 7,
      submittedAt: 1000,
      why: {
        words: { sexual: 0.7 },
        pictures: [{ name: "p.webp", adult: "POSSIBLE", racy: "UNKNOWN", violence: "UNKNOWN" }],
      },
      before: { title: "Pizza styles" },
      after: { title: "Pizza styles!" },
      publishedBy: { uid: "u1", name: "Ann" },
    });
    await expect(loadHeldUpdates(recordingClient({}).client)).resolves.toEqual({ updates: [] });
  });

  it("reads one held Update whole by its address", async () => {
    const list = { id: "L 1", title: "Pizza", tiers: [], items: [] };
    const { client, request } = recordingClient({
      id: "L 1",
      revision: 2,
      submittedAt: 5,
      why: null,
      before: list,
      after: { ...list, title: "Pizza 2" },
    });
    const held = await loadHeldUpdate(client, "L 1");
    expect(request).toHaveBeenCalledWith("GET", "/lists/admin/updates/L%201");
    expect(held.after.title).toBe("Pizza 2");
    expect(held.why).toEqual({ words: null, texts: null, pictures: [] });
    expect(held.publishedBy).toBeNull();
    // A server from before the words on the cards.
    expect(held.texts).toEqual([]);
  });

  it("reads the words on the cards of a held Update, and that they are why it waits", async () => {
    const list = { id: "L1", title: "Pizza", tiers: [], items: [] };
    const { client } = recordingClient({
      id: "L1",
      revision: 2,
      why: { words: null, pictures: [], texts: { sexual: 0.71, unchecked: false } },
      before: list,
      after: list,
      notes: {
        before: [{ at: 0, text: "Cold" }],
        after: [
          { at: 0, text: "Warm", was: "Cold" },
          { at: 2, text: "New", was: null },
          { at: -1, text: "Nowhere" },
          { at: 3, text: 7 },
        ],
      },
    });
    const held = await loadHeldUpdate(client, "L1");
    expect(held.why.texts).toEqual({ sexual: 0.71, unchecked: false });
    expect(held.texts).toEqual([
      { at: 0, text: "Warm", was: "Cold" },
      { at: 2, text: "New", was: null },
    ]);
    expect(heldWhyOf({ texts: { sexual: null, unchecked: true } }).texts).toEqual({
      sexual: null,
      unchecked: true,
    });
  });

  it("approves or refuses a held Update with the revision looked at, and the reason", async () => {
    const { client, request } = recordingClient(undefined);
    await approveUpdate(client, "L 1", 7);
    expect(request).toHaveBeenLastCalledWith("POST", "/lists/admin/updates/L%201/approve", {
      body: { revision: 7 },
    });
    await refuseUpdate(client, "L 1", "Nudity on card 3", 7);
    expect(request).toHaveBeenLastCalledWith("POST", "/lists/admin/updates/L%201/refuse", {
      body: { reason: "Nudity on card 3", revision: 7 },
    });
  });

  it("lets nothing odd of the reasons reach the page", () => {
    expect(heldWhyOf(undefined)).toEqual({ words: null, texts: null, pictures: [] });
    expect(
      heldWhyOf({
        words: { sexual: Number.NaN },
        pictures: [null, { name: "" }, { name: "x", adult: "SURE", racy: "LIKELY", violence: 3 }],
      }),
    ).toEqual({
      words: null,
      texts: null,
      pictures: [{ name: "x", adult: "UNKNOWN", racy: "LIKELY", violence: "UNKNOWN" }],
    });
  });
});

describe("the feed's top (CONTRACT, Feed top, 11.12.2026)", () => {
  const summary = {
    id: "L1",
    title: "Pizza",
    authorUid: "u1",
    authorName: "Ann",
    authorPhotoUrl: null,
    category: "food",
    itemCount: 3,
    coverImageUrl: null,
    previewImages: ["not a picture"],
    tierColors: [],
    updatedAt: 1,
    takeCount: 0,
  };

  it("reads the owner's choice, each list as a card would show it", async () => {
    const { client, request } = recordingClient({
      max: 3,
      lists: [
        { id: "L1", untilMs: 5, active: true, shown: true, list: summary },
        { id: "L2", untilMs: null, active: false, shown: false, list: null },
        { untilMs: 1 },
      ],
      updatedAtMs: 9,
    });
    const top = await loadFeedTop(client);
    expect(request).toHaveBeenCalledWith("GET", "/lists/admin/feed-top");
    expect(top.max).toBe(3);
    expect(top.updatedAtMs).toBe(9);
    expect(
      top.lists.map(({ id, untilMs, active, shown }) => ({ id, untilMs, active, shown })),
    ).toEqual([
      { id: "L1", untilMs: 5, active: true, shown: true },
      { id: "L2", untilMs: null, active: false, shown: false },
    ]);
    // Tidied as the feed's cards are: a preview that is no picture goes.
    expect(top.lists[0]?.list?.previewImages).toEqual([]);
    expect(top.lists[1]?.list).toBeNull();
  });

  it("saves the whole choice in its order, each end as it was chosen, and nothing else", async () => {
    const { client, request } = recordingClient({ lists: [] });
    const top = await saveFeedTop(client, [
      { id: "L2", untilMs: null },
      { id: "L1", untilMs: 1_800_000_000_000 },
    ]);
    expect(request).toHaveBeenCalledWith("PUT", "/lists/admin/feed-top", {
      body: {
        lists: [
          { id: "L2", untilMs: null },
          { id: "L1", untilMs: 1_800_000_000_000 },
        ],
      },
    });
    expect(top).toEqual({ max: 3, lists: [], updatedAtMs: null });
  });
});
