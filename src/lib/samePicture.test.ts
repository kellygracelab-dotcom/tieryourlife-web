import { describe, expect, it } from "vitest";
import { apiPicture, pagePicture } from "../test/addresses";
import { pictureKey, samePictureAddress } from "./samePicture";

const FILE = "w-cb0cfccae1f25bddf189c667e540fbc2_p_8a0c3861-52af-470b-9ded-871cab9bf046";

describe("one picture under the addresses it comes by", () => {
  it("is one, on any of the site's hosts and with a version after it", () => {
    const page = pagePicture("abc", FILE);
    for (const other of [
      apiPicture("abc", FILE),
      `${apiPicture("abc", FILE)}?v=3`,
      apiPicture("abc", FILE).replace("tieryourlife.com", "www.tieryourlife.com"),
      apiPicture("abc", FILE).replace("tieryourlife.com", "tieryourlife.web.app"),
    ]) {
      expect(samePictureAddress(page, other)).toBe(true);
      expect(samePictureAddress(other, page)).toBe(true);
    }
  });

  it("is another in another list, under another name, or with none", () => {
    expect(samePictureAddress(pagePicture("abc", "a"), apiPicture("abc", "b"))).toBe(false);
    expect(samePictureAddress(pagePicture("abc", "a"), apiPicture("xyz", "a"))).toBe(false);
    expect(samePictureAddress(pagePicture("abc", "a"), null)).toBe(false);
    expect(samePictureAddress(null, null)).toBe(true);
  });

  it("leaves every other address as it is", () => {
    const poster = "https://image.tmdb.org/t/p/w500/a.jpg";
    expect(pictureKey(poster)).toBe(poster);
    expect(samePictureAddress(poster, "https://image.tmdb.org/t/p/w780/a.jpg")).toBe(false);
    const own =
      "https://firebasestorage.googleapis.com/v0/b/tieryourlife.firebasestorage.app/o/users%2Fu%2Fpictures%2Fp?alt=media";
    expect(pictureKey(own)).toBe(own);
  });
});
