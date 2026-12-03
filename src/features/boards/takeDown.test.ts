import { describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../../api/errors";
import { memoryStore } from "../../lib/storage";
import { newBoard } from "./model";
import { changeRun, runKey } from "./publicationRuns";
import { boardsRepository } from "./repository";
import { takenDown, unpublished } from "./takeDown";

vi.mock("../../lib/api", async () => (await import("../../test/apiMock")).apiStubs());

const uids = () => {
  let n = 0;
  return () => `u${n++}`;
};

describe("a board's public copy on its way to the trash", () => {
  it("takes a ranking down from the list it ranks, never that list", async () => {
    const board = { ...newBoard("b", "Films", 1, uids()), rankingOf: "SRC" };
    const unpublish = vi.fn(() => Promise.resolve());
    const withdraw = vi.fn(() => Promise.resolve());
    expect(await takenDown(board, unpublish, withdraw)).toBe(true);
    expect(withdraw).toHaveBeenCalledExactlyOnceWith("SRC");
    expect(unpublish).not.toHaveBeenCalled();
    expect(unpublished(board, 9)).toMatchObject({ rankingOf: null, publishedId: null });
  });

  it("keeps the board when the ranking could not be taken down", async () => {
    const board = { ...newBoard("b", "Films", 1, uids()), rankingOf: "SRC" };
    const offline = () => Promise.reject(new ApiFailure({ kind: "offline" }));
    expect(await takenDown(board, vi.fn(), offline)).toBe(false);
  });

  it("waits for a first publish on its way and takes down the list it brought (audit WB07)", async () => {
    const board = newBoard("b", "Films", 1, uids());
    const repository = boardsRepository(memoryStore());
    repository.save(board);
    changeRun(runKey("b", "me"), { busy: "publishing" });
    const unpublish = vi.fn(() => Promise.resolve());
    const down = takenDown(board, unpublish, undefined, repository);
    // The answer lands: the board knows its list before the run is over.
    repository.save({ ...board, publishedId: "L1" });
    changeRun(runKey("b", "me"), { busy: "idle" });
    expect(await down).toBe(true);
    expect(unpublish).toHaveBeenCalledExactlyOnceWith("L1");
  });

  it("keeps the board at once while a send of it waits for a connection (audit WB07)", async () => {
    const board = newBoard("b", "Films", 1, uids());
    changeRun(runKey("b", "me"), { busy: "publishing", waiting: true });
    const unpublish = vi.fn(() => Promise.resolve());
    expect(await takenDown(board, unpublish)).toBe(false);
    expect(unpublish).not.toHaveBeenCalled();
  });
});
