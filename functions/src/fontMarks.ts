/**
 * Satori (0.62 to 0.64.3 at least) moves a glyph by HarfBuzz's vertical
 * offset the wrong way: it adds it to a y that grows downwards. A mark the
 * font lifts goes down and one it lowers goes up. Noto Sans Arabic writes ي
 * as a dotless yeh and two dots it lowers under it, and أ as an alef and a
 * hamza it lifts onto it, so the card drew ى for ي, its dots inside the bowl,
 * and the hamza through the alef; Hebrew's points move the same way.
 *
 * Every vertical placement in the font's GPOS turned round puts each mark
 * where the font means it once satori turns it round again. Only the copy
 * handed to satori changes; the file on disk is the font as published. The
 * share card's tests draw ي and ى and fail if satori ever fixes its sign, so
 * this can then go.
 */

/** A table's place in the font, by its tag; null when the font has none. */
function tableOf(font: Buffer, tag: string): number | null {
  const count = font.readUInt16BE(4);
  for (let i = 0; i < count; i++) {
    const record = 12 + 16 * i;
    if (font.toString("latin1", record, record + 4) === tag) return font.readUInt32BE(record + 8);
  }
  return null;
}

/** How many fields a ValueRecord of [format] has: one per bit set. */
const fieldsOf = (format: number): number => {
  let fields = 0;
  for (let bit = format & 0xff; bit !== 0; bit >>= 1) fields += bit & 1;
  return fields;
};

/**
 * A copy of [font] whose GPOS places every mark, cursive join and single or
 * pair adjustment at the opposite height. A font without GPOS, or one this
 * cannot read, comes back as it was: marks in the wrong place, as before, but
 * the card still drawn.
 */
export function turnMarkHeights(font: Buffer): Buffer {
  try {
    return turned(font);
  } catch {
    return font;
  }
}

function turned(font: Buffer): Buffer {
  const copy = Buffer.from(font);
  const gpos = tableOf(copy, "GPOS");
  if (gpos === null) return copy;
  const seen = new Set<number>();
  const once = (at: number): boolean => {
    if (at === 0 || seen.has(at)) return false;
    seen.add(at);
    return true;
  };
  const negate = (at: number) => copy.writeInt16BE(-copy.readInt16BE(at), at);
  /** An anchor's y follows its format and x in every format. */
  const anchor = (at: number) => {
    if (once(at)) negate(at + 4);
  };
  /** A ValueRecord at [at]: its YPlacement, when it has one, after XPlacement if that is there. */
  const value = (at: number, format: number) => {
    if (format & 0x0002) negate(at + (format & 0x0001 ? 2 : 0));
  };
  /** A list of anchor offsets from [base], [count] of them from [at]. */
  const anchors = (base: number, at: number, count: number) => {
    for (let i = 0; i < count; i++) {
      const offset = copy.readUInt16BE(at + 2 * i);
      if (offset !== 0) anchor(base + offset);
    }
  };
  const markArray = (at: number) => {
    const count = copy.readUInt16BE(at);
    for (let i = 0; i < count; i++) {
      const offset = copy.readUInt16BE(at + 2 + 4 * i + 2);
      if (offset !== 0) anchor(at + offset);
    }
  };
  /** Records of [classes] anchors each, as a base, mark-2 or ligature component array keeps them. */
  const anchorMatrix = (at: number, classes: number) => {
    const count = copy.readUInt16BE(at);
    anchors(at, at + 2, count * classes);
  };

  const subtable = (type: number, at: number): void => {
    if (!once(at)) return;
    const format = copy.readUInt16BE(at);
    switch (type) {
      case 1: {
        const valueFormat = copy.readUInt16BE(at + 4);
        if (format === 1) value(at + 6, valueFormat);
        else {
          const count = copy.readUInt16BE(at + 6);
          const size = 2 * fieldsOf(valueFormat);
          for (let i = 0; i < count; i++) value(at + 8 + i * size, valueFormat);
        }
        return;
      }
      case 2: {
        const format1 = copy.readUInt16BE(at + 4);
        const format2 = copy.readUInt16BE(at + 6);
        const size1 = 2 * fieldsOf(format1);
        const size2 = 2 * fieldsOf(format2);
        if (format === 1) {
          const sets = copy.readUInt16BE(at + 8);
          for (let s = 0; s < sets; s++) {
            const set = at + copy.readUInt16BE(at + 10 + 2 * s);
            if (!once(set)) continue;
            const pairs = copy.readUInt16BE(set);
            for (let p = 0; p < pairs; p++) {
              const record = set + 2 + p * (2 + size1 + size2);
              value(record + 2, format1);
              value(record + 2 + size1, format2);
            }
          }
        } else {
          const class1 = copy.readUInt16BE(at + 12);
          const class2 = copy.readUInt16BE(at + 14);
          for (let i = 0; i < class1 * class2; i++) {
            const record = at + 16 + i * (size1 + size2);
            value(record, format1);
            value(record + size1, format2);
          }
        }
        return;
      }
      case 3: {
        const count = copy.readUInt16BE(at + 4);
        anchors(at, at + 6, count * 2);
        return;
      }
      case 4:
      case 6: {
        const classes = copy.readUInt16BE(at + 6);
        markArray(at + copy.readUInt16BE(at + 8));
        anchorMatrix(at + copy.readUInt16BE(at + 10), classes);
        return;
      }
      case 5: {
        const classes = copy.readUInt16BE(at + 6);
        markArray(at + copy.readUInt16BE(at + 8));
        const ligatures = at + copy.readUInt16BE(at + 10);
        const count = copy.readUInt16BE(ligatures);
        for (let i = 0; i < count; i++) {
          const attach = ligatures + copy.readUInt16BE(ligatures + 2 + 2 * i);
          if (once(attach)) anchorMatrix(attach, classes);
        }
        return;
      }
      case 9:
        subtable(copy.readUInt16BE(at + 2), at + copy.readUInt32BE(at + 4));
        return;
      // 7 and 8 only call other lookups, which are turned on their own.
      default:
        return;
    }
  };

  const lookups = gpos + copy.readUInt16BE(gpos + 8);
  const count = copy.readUInt16BE(lookups);
  for (let l = 0; l < count; l++) {
    const lookup = lookups + copy.readUInt16BE(lookups + 2 + 2 * l);
    const type = copy.readUInt16BE(lookup);
    const subtables = copy.readUInt16BE(lookup + 4);
    for (let s = 0; s < subtables; s++) {
      subtable(type, lookup + copy.readUInt16BE(lookup + 6 + 2 * s));
    }
  }
  return copy;
}
