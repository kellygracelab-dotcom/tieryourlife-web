import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublishedList } from "../../api/types";
import { usage } from "../../lib/usage";
import { downloadPicture, sharePicture } from "./share";

const mocks = vi.hoisted(() => ({
  draw: vi.fn(),
  keep: vi.fn(),
  send: vi.fn(),
  sends: vi.fn(() => true),
}));
vi.mock("./shareImage", () => ({ drawPicture: mocks.draw, pictureOf: (of: unknown) => of }));
vi.mock("./handing", () => ({
  keepPicture: mocks.keep,
  sendPicture: mocks.send,
  sendsPictures: mocks.sends,
}));

const jpeg = new Blob(["jpeg"]);
const ranking = {
  list: { id: "abc", title: "Films" } as PublishedList,
  rows: [[0], [1]],
  address: "https://tieryourlife.com/l/abc",
  mine: false,
};
const count = vi.spyOn(usage, "count");

beforeEach(() => {
  count.mockClear();
  mocks.draw.mockReset().mockResolvedValue({ jpeg });
  mocks.keep.mockReset().mockResolvedValue("saved");
  mocks.send.mockReset().mockResolvedValue("sent");
  mocks.sends.mockReturnValue(true);
});
afterEach(() => vi.useRealTimers());

describe("sharePicture", () => {
  it("draws the whole list and gives it to the phone's share sheet", async () => {
    expect(await sharePicture(ranking)).toBeUndefined();
    expect(mocks.draw.mock.calls[0]!.slice(1, 3)).toEqual([ranking, "whole"]);
    expect(mocks.send).toHaveBeenCalledWith(jpeg, "Films", ranking.address);
    expect(mocks.keep).not.toHaveBeenCalled();
    expect(count.mock.calls).toEqual([["share.image"]]);
  });

  it("does nothing more once the sheet is closed, and saves the file when it refuses", async () => {
    mocks.send.mockResolvedValueOnce("closed").mockResolvedValueOnce("late");
    expect(await sharePicture(ranking)).toBeUndefined();
    expect(count).not.toHaveBeenCalled();
    expect(await sharePicture(ranking)).toBe("saved");
    expect(mocks.keep).toHaveBeenCalledTimes(1);
  });

  it("counts a picture of a list that is not out as one", async () => {
    mocks.sends.mockReturnValue(false);
    expect(await sharePicture({ ...ranking, unpublished: true })).toBe("saved");
    expect(mocks.send).not.toHaveBeenCalled();
    expect(count.mock.calls).toEqual([["share.image"], ["share.image.unpublished"]]);
  });
});

describe("downloadPicture", () => {
  it("saves the picture on a phone too", async () => {
    expect(await downloadPicture(ranking)).toBe("saved");
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.keep).toHaveBeenCalledWith(jpeg, "Films");
  });
});
