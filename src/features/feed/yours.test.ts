import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ListSummary } from "../../api/types";

const session = vi.hoisted(() => ({ account: null as unknown }));
const boards = vi.hoisted(() => ({ all: [] as { publishedId: string; deletedAt: null }[] }));
vi.mock("../../app/session", () => ({ useSession: () => session }));
vi.mock("../boards/owners", () => ({ boards: { all: () => boards.all } }));

const { useYours } = await import("./yours");

const list = {
  id: "L1",
  authorUid: "me",
  authorName: "Danylo",
  authorPhotoUrl: "https://example.com/face.jpg",
} as ListSummary;

describe("useYours", () => {
  beforeEach(() => {
    session.account = null;
    boards.all = [];
  });

  // Danylo, 29.11: the card said the author's name, then "Your list".
  it("takes a list published from this browser's board for one's own before the account is known", () => {
    boards.all = [{ publishedId: "L1", deletedAt: null }];
    const { result } = renderHook(() => useYours());
    expect(result.current(list)).toEqual({
      uid: "me",
      name: "Danylo",
      photoUrl: "https://example.com/face.jpg",
    });
    expect(result.current({ ...list, id: "L2" })).toBeNull();
  });

  it("goes by the account once it is known", () => {
    boards.all = [{ publishedId: "L1", deletedAt: null }];
    session.account = { kind: "guest" };
    expect(renderHook(() => useYours()).result.current(list)).toBeNull();
    session.account = { kind: "signedIn", uid: "me", displayName: "D", photoUrl: null };
    expect(renderHook(() => useYours()).result.current({ ...list, id: "L9" })).toEqual({
      uid: "me",
      name: "D",
      photoUrl: null,
    });
  });
});
