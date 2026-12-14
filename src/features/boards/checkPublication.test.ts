import { describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../../api/errors";
import type { PublishRequest } from "../../api/lists";
import type { PublishedList } from "../../api/types";
import { firebaseConfig } from "../../lib/firebaseConfig";
import { captureBase, matchesPublication } from "./publicationBase";
import { checkedUpdate, type UpdateReview } from "./checkPublication";

const listId = "test-films";
const boardUid = "private-board";
const original = "https://image.tmdb.org/t/p/w342/test-film.jpg";
const suffix = "_p_50d28d1b-c42f-43f7-886a-bc98dbcb7722";
const storage = (path: string, bucket = firebaseConfig.storageBucket as string) =>
  `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media`;
const attribution = {
  source: "tmdb",
  id: "tmdb:movie:12",
  link: "https://www.themoviedb.org/movie/12",
  originalUrl: original,
};
const action = { uid: "owner", isCurrent: () => true, idToken: async () => "test" };
async function fixture() {
  const hash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(original))).slice(
      0,
      16,
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  const imageUrl = storage("published/catalogue/w-" + hash);
  const picture = storage("published/" + listId + "/catalogue-w-" + hash + suffix);
  const request: PublishRequest = {
    boardUid,
    title: "Films",
    category: "film_tv",
    topicId: "cinema",
    coverImageUrl: null,
    coverPictureId: null,
    tiers: [{ label: "S", caption: null, colorLight: "#ffeeaa", colorDark: "#aaeeff" }],
    items: [
      { title: "Dune", imageUrl, pictureId: null, attribution, tierIndex: 0 },
      { title: "Photo", imageUrl: null, pictureId: "photo-1", tierIndex: null },
    ],
  };
  const privateCopy = storage("published/" + listId + "/photo-1" + suffix);
  const list: PublishedList = {
    id: listId,
    mine: true,
    authorUid: "owner",
    authorName: "Test",
    authorPhotoUrl: null,
    updatedAt: 1,
    takeCount: 0,
    tierColors: [],
    itemCount: 2,
    revision: 7,
    title: request.title,
    category: request.category,
    topicId: "cinema",
    tiers: request.tiers,
    coverImageUrl: null,
    items: [
      { title: "Dune", imageUrl: picture, attribution, tierIndex: 0 },
      { title: "Photo", imageUrl: privateCopy, tierIndex: null },
    ],
    previewImages: [picture, privateCopy],
  };
  const captured = captureBase(request, action.uid, boardUid, listId);
  const base = { ...captured.base, digest: await captured.done };
  return { request, list, base, picture, privateCopy, imageUrl, hash };
}

describe("owner snapshot and guarded Update", () => {
  it("proves the synced catalogue and private photos, including the ordered cover and copied filenames", async () => {
    const { request, list, picture, hash } = await fixture();
    expect(await matchesPublication(request, list)).toBe(true);
    const plain = storage("published/" + listId + "/w-" + hash + suffix);
    expect(
      await matchesPublication(request, {
        ...list,
        items: [{ ...list.items[0]!, imageUrl: plain }, list.items[1]!],
        previewImages: [plain, list.previewImages[1]!],
      }),
    ).toBe(true);
    for (const wrong of [
      picture.replace(hash, "0".repeat(32)),
      picture.replace(firebaseConfig.storageBucket, "unrelated.example"),
      picture.replace("catalogue-w-", "photo-catalogue-w-"),
    ]) {
      expect(
        await matchesPublication(request, {
          ...list,
          items: [{ ...list.items[0]!, imageUrl: wrong }, list.items[1]!],
        }),
      ).toBe(false);
    }
    for (const change of [
      { credit: "Someone else" },
      { attribution: { ...attribution, licenseUrl: "https://license.test/changed" } },
      { attribution: { ...attribution, originalUrl: original + "?other" } },
      { pictureFocus: { x: 0.4, y: 0.7, zoom: 2 } },
      { tierIndex: null },
    ]) {
      expect(
        await matchesPublication(request, {
          ...list,
          items: [{ ...list.items[0]!, ...change }, list.items[1]!],
        }),
      ).toBe(false);
    }
    expect(await matchesPublication(request, { ...list, topicId: "another-topic" })).toBe(false);
    expect(
      await matchesPublication(request, {
        ...list,
        previewImages: [...list.previewImages].reverse(),
      }),
    ).toBe(false);
    expect(
      await matchesPublication(
        { ...request, coverImageUrls: [original, "https://example.test/cover"] },
        list,
      ),
    ).toBe(false);
    expect(
      await matchesPublication(
        { ...request, coverImageUrls: [request.items[0]!.imageUrl!, original] },
        { ...list, previewImages: [picture, picture] },
      ),
    ).toBe(true);
  });
  it("compares the actual owner GET display URLs for both posters, automatic previews and a chosen collage", async () => {
    const { request, hash, picture, privateCopy } = await fixture();
    const otherOriginal = original.replace("test-film.jpg", "other.jpg");
    const otherHash = Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(otherOriginal)),
      ).slice(0, 16),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    const other = {
      ...request.items[0]!,
      title: "Another film",
      imageUrl: storage("published/catalogue/w-" + otherHash),
      attribution: { ...attribution, originalUrl: otherOriginal },
    };
    const local = { ...request, items: [request.items[0]!, other] };
    const wire = (id: string, h: string) =>
      `https://tieryourlife.com/img/original/published/${id}/catalogue-w-${h}${suffix}`;
    const urls = [wire(listId, hash), wire(listId, otherHash)];
    const { list: originalList } = await fixture();
    const list = {
      ...originalList,
      previewImages: urls,
      items: local.items.map((card, i) => ({
        ...card,
        imageUrl: urls[i]!,
        pictureFocus: undefined,
      })),
    };
    expect(await matchesPublication(local, list)).toBe(true);
    const chosen = { ...local, coverImageUrls: [other.imageUrl, local.items[0]!.imageUrl!] };
    expect(await matchesPublication(chosen, { ...list, previewImages: [...urls].reverse() })).toBe(
      true,
    );
    const cover = { ...local, coverImageUrl: other.imageUrl, coverImageUrls: [other.imageUrl] };
    expect(
      await matchesPublication(cover, {
        ...list,
        coverImageUrl: urls[1]!,
        previewImages: [urls[1]!],
      }),
    ).toBe(true);
    for (const changedUrl of [
      urls[1]!,
      urls[0]!.replace("tieryourlife.com", "not-the-site.example"),
      wire("other-list", hash),
    ]) {
      expect(
        await matchesPublication(local, {
          ...list,
          items: [{ ...list.items[0]!, imageUrl: changedUrl }, list.items[1]!],
        }),
      ).toBe(false);
    }
    expect(
      await matchesPublication(request, {
        ...originalList,
        items: [{ ...originalList.items[0]!, imageUrl: urls[0]! }, originalList.items[1]!],
        previewImages: [picture, privateCopy],
      }),
    ).toBe(true);
  });

  it("preserves a synced list's unknown topic only for a same-category update without a topic instruction", async () => {
    const { request, list } = await fixture();
    const { topicId: _privateSyncOmits, ...synced } = request;
    const captured = captureBase(synced, action.uid, boardUid, listId);
    const base = { ...captured.base, digest: await captured.done };
    const load = vi.fn(async () => list);
    const write = vi.fn(async () => ({ id: listId, revision: 8 }));
    const options = { id: listId, base, action, active: () => true, load, write };
    const moved = { ...synced, items: synced.items.map((c) => ({ ...c, tierIndex: null })) };
    await checkedUpdate({ ...options, outgoing: moved });
    expect(write).toHaveBeenCalledExactlyOnceWith({ ...moved, baseRevision: 7 });
    write.mockClear();
    for (const edit of [
      { category: "games" },
      { topicId: "new-topic" },
      { noTopic: true },
      { newTopic: "New" },
    ]) {
      await expect(
        checkedUpdate({ ...options, outgoing: { ...moved, ...edit } }),
      ).rejects.toMatchObject({ review: { reason: "unknown" } });
    }
    await expect(
      checkedUpdate({
        ...options,
        outgoing: moved,
        load: async () => ({ ...list, items: [...list.items].reverse() }),
      }),
    ).rejects.toMatchObject({ review: { reason: "unknown" } });
    expect(write).not.toHaveBeenCalled();
  });

  it("keeps a constant-size publication proof for 2,000 pictured cards", async () => {
    const { request } = await fixture();
    const large = {
      ...request,
      items: Array.from({ length: 2000 }, (_, i) => ({ ...request.items[0]!, title: "Film " + i })),
    };
    const { base, done } = captureBase(large, "owner", boardUid, listId, 7);
    const stored = JSON.stringify({ ...base, digest: await done });
    expect(stored.length).toBeLessThan(300);
    expect(stored).not.toContain("Film ");
  });
  it("rechecks a 409, retries once for identical content, and shows the second conflict", async () => {
    const { request, list, base } = await fixture();
    const write = vi.fn().mockRejectedValue(new ApiFailure({ kind: "sourceChanged", revision: 8 }));
    const load = vi
      .fn()
      .mockResolvedValueOnce(list)
      .mockResolvedValueOnce({ ...list, revision: 8 });
    await expect(
      checkedUpdate({
        id: listId,
        action,
        outgoing: { ...request, title: "New" },
        base: { ...base, revision: 6 },
        active: () => true,
        load,
        write,
      }),
    ).rejects.toMatchObject({ review: { reason: "changed", list: { revision: 8 } } });
    expect(write.mock.calls.map(([r]) => r.baseRevision)).toEqual([6, 7]);
  });
  it("keeps the review bound to both the outgoing edit and the exact owner revision", async () => {
    const { request, list } = await fixture();
    const approved: UpdateReview = {
      account: "owner",
      boardUid,
      list,
      outgoing: { ...request, title: "Reviewed edit" },
      reason: "unknown",
    };
    const write = vi.fn(),
      load = vi.fn(async () => list);
    await expect(
      checkedUpdate({
        id: listId,
        action,
        outgoing: { ...request, title: "Another edit" },
        approved,
        active: () => true,
        load,
        write,
      }),
    ).rejects.toMatchObject({ review: { reason: "changed", outgoing: { title: "Another edit" } } });
    expect(write).not.toHaveBeenCalled();
  });
  it("checks a current draft even with a known receipt and retains a moderator's decision without posting", async () => {
    const { request, list, base } = await fixture();
    const refusal = { reason: "Test decision", at: 3 };
    const load = vi.fn(async () => ({ ...list, updateRefused: refusal }));
    const write = vi.fn();
    const result = await checkedUpdate({
      id: listId,
      action,
      outgoing: request,
      base: { ...base, revision: 7 },
      active: () => true,
      load,
      write,
    });
    expect(result).toMatchObject({ alreadyCurrent: true, revision: 7, refusal });
    expect(write).not.toHaveBeenCalled();
  });
  it("accepts a fresh known receipt without a GET; owner mismatch or no revision can never authorise a write", async () => {
    const { request, list, base } = await fixture();
    const load = vi.fn(),
      write = vi.fn(async () => ({ id: listId, revision: 8 }));
    const options = {
      id: listId,
      action,
      outgoing: { ...request, title: "New" },
      active: () => true,
      load,
      write,
    };
    await checkedUpdate({ ...options, base: { ...base, revision: 7 } });
    expect(load).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledWith(expect.objectContaining({ baseRevision: 7 }));
    write.mockClear();
    for (const response of [
      { ...list, mine: false, authorUid: "another" },
      { ...list, id: "other" },
      { ...list, revision: undefined },
    ]) {
      load.mockResolvedValueOnce(response);
      await expect(checkedUpdate(options)).rejects.toMatchObject({
        review: { reason: "unavailable" },
      });
    }
    expect(write).not.toHaveBeenCalled();
  });
});
