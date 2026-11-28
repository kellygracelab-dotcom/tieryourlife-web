import assert from "node:assert/strict";
import { describe, it } from "node:test";
import sharp from "sharp";

/*
 * The site's mark on its pages is public/mark.png, a picture of public/favicon.svg:
 * Samsung Internet's dark mode turns an SVG inside out (its dark square pale,
 * its S gone) and leaves a picture's colours nearly as they are (Danylo's
 * Galaxy Z Flip6, 28.11.2026). The two must stay one mark: after changing the
 * SVG, draw the PNG again the way this test does. Run from functions/, as
 * `npm --prefix functions run check` does.
 */
const SIZE = 120;
const drawn = () =>
  sharp("../public/favicon.svg", { density: 1200 })
    .resize(SIZE, SIZE)
    .ensureAlpha()
    .raw()
    .toBuffer();

describe("public/mark.png", () => {
  it("is favicon.svg drawn at 120 pixels, three times the largest it is shown", async () => {
    const meta = await sharp("../public/mark.png").metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ["png", SIZE, SIZE]);
    const [svg, png] = await Promise.all([
      drawn(),
      sharp("../public/mark.png").ensureAlpha().raw().toBuffer(),
    ]);
    let difference = 0;
    for (let i = 0; i < svg.length; i++) difference += Math.abs(svg[i]! - png[i]!);
    assert.ok(difference / svg.length < 1, `differs by ${difference / svg.length} a channel`);
  });
});
