import { describe, expect, it } from "vitest";
import { parseCsv, serializeCsv } from "./csv";

describe("parseCsv", () => {
  it("keeps commas, quotes and line breaks that sit inside quoted cells", () => {
    expect(parseCsv('name,note\n"Smith, Jo","said ""hi""\nthen left"\n')).toEqual([
      ["name", "note"],
      ["Smith, Jo", 'said "hi"\nthen left'],
    ]);
  });

  it("reads Windows line endings and does not invent a last empty row", () => {
    expect(parseCsv("a,b\r\n1,2\r\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("keeps empty cells and blank rows between data", () => {
    expect(parseCsv("a,,c\n\n,,\nx")).toEqual([["a", "", "c"], [""], ["", "", ""], ["x"]]);
  });

  it("splits tab-separated files on tabs, leaving commas alone", () => {
    expect(parseCsv("a\tb,c\n1\t2", "\t")).toEqual([
      ["a", "b,c"],
      ["1", "2"],
    ]);
  });

  it("drops a byte-order mark instead of gluing it to the first cell", () => {
    expect(parseCsv("﻿a,b")).toEqual([["a", "b"]]);
  });

  it("reads an empty file as no rows", () => {
    expect(parseCsv("")).toEqual([]);
  });
});

describe("serializeCsv", () => {
  it("quotes only the cells that need it and ends with a line break", () => {
    expect(serializeCsv([["a", "b c"], ["x,y", 'say "hi"'], ["two\nlines", " padded "]])).toBe(
      'a,b c\n"x,y","say ""hi"""\n"two\nlines"," padded "\n',
    );
  });

  it("gives back what parseCsv read", () => {
    const rows = [["name", "note"], ["Smith, Jo", 'said "hi"\nthen left'], ["", ""]];
    expect(parseCsv(serializeCsv(rows))).toEqual(rows);
    expect(parseCsv(serializeCsv(rows, "\t"), "\t")).toEqual(rows);
  });

  it("writes no rows as an empty file", () => {
    expect(serializeCsv([])).toBe("");
  });
});
