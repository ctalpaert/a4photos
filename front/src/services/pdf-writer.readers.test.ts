import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { JPEG_COLOUR } from "./pdf-writer.fixtures";
import { writePdf, type PdfPage } from "./pdf-writer";

/**
 * The writer against readers it shares no code with: poppler (pdfinfo,
 * pdfimages) and pdftk, on pages of the real size, 2480 x 3508 pixels.
 * Skipped where those tools are not installed (they are not part of the
 * project: `brew install poppler pdftk-java` on a Mac).
 */

function available(tool: string, ...args: string[]): boolean {
  return spawnSync(tool, args, { stdio: "ignore" }).error === undefined;
}

const HAS_POPPLER = available("pdfinfo", "-v") && available("pdfimages", "-v");
// sips (macOS) stretches the small fixture to the size of a page.
const HAS_SIPS = available("sips", "--version");
const HAS_PDFTK = available("pdftk", "--version");

/** Output of a tool; its standard error must be empty: readers warn there about what they repaired. */
function run(tool: string, args: string[]): string {
  const result = spawnSync(tool, args, { encoding: "utf8" });
  expect(result.stderr).toBe("");
  expect(result.status).toBe(0);
  return result.stdout;
}

describe.skipIf(!HAS_POPPLER || !HAS_SIPS)(
  "writePdf, read by other programs",
  () => {
    let directory = "";
    let pdf = "";
    let portraitJpeg = "";
    let landscapeJpeg = "";

    beforeAll(async () => {
      directory = mkdtempSync(join(tmpdir(), "a4photos-pdf-"));
      const source = join(directory, "source.jpg");
      writeFileSync(source, JPEG_COLOUR);
      portraitJpeg = join(directory, "portrait.jpg");
      landscapeJpeg = join(directory, "landscape.jpg");
      // -z takes the height, then the width.
      for (const [file, height, width] of [
        [portraitJpeg, "3508", "2480"],
        [landscapeJpeg, "2480", "3508"]
      ] as const) {
        execFileSync(
          "sips",
          [
            "-s",
            "format",
            "jpeg",
            "-s",
            "formatOptions",
            "92",
            "-z",
            height,
            width,
            source,
            "--out",
            file
          ],
          { stdio: "ignore" }
        );
      }
      const portrait: PdfPage = {
        jpeg: readFileSync(portraitJpeg),
        widthMm: 210,
        heightMm: 297
      };
      const landscape: PdfPage = {
        jpeg: readFileSync(landscapeJpeg),
        widthMm: 297,
        heightMm: 210
      };
      const chunks: Uint8Array[] = [];
      for await (const chunk of writePdf([portrait, landscape, portrait], {
        title: "Readers"
      })) {
        chunks.push(chunk);
      }
      pdf = join(directory, "mixed.pdf");
      writeFileSync(pdf, Buffer.concat(chunks));
    }, 60_000);

    afterAll(() => {
      if (directory) rmSync(directory, { recursive: true, force: true });
    });

    it("pdfinfo: three pages of A4, the second landscape, nothing to repair", () => {
      const info = run("pdfinfo", ["-l", "999", pdf]);
      expect(info).toMatch(/^Title:\s+Readers$/m);
      expect(info).toMatch(/^Producer:\s+A4 Photos$/m);
      expect(info).toMatch(/^Pages:\s+3$/m);
      expect(info).toMatch(/^Page\s+1 size:\s+595\.28 x 841\.89 pts \(A4\)$/m);
      expect(info).toMatch(/^Page\s+2 size:\s+841\.89 x 595\.28 pts \(A4\)$/m);
      expect(info).toMatch(/^Page\s+3 size:\s+595\.28 x 841\.89 pts \(A4\)$/m);
      expect(info).toMatch(/^Page\s+2 rot:\s+0$/m);
      expect(info).toMatch(/^PDF version:\s+1\.4$/m);
    });

    it("pdfimages: one JPEG per page at 300 dpi", () => {
      const rows = run("pdfimages", ["-list", pdf])
        .trim()
        .split("\n")
        .slice(2)
        .map(row => row.trim().split(/\s+/));
      // page num type width height color comp bpc enc interp object ID x-ppi y-ppi size ratio
      expect(rows.map(row => row.slice(0, 9).join(" "))).toEqual([
        "1 0 image 2480 3508 rgb 3 8 jpeg",
        "2 1 image 3508 2480 rgb 3 8 jpeg",
        "3 2 image 2480 3508 rgb 3 8 jpeg"
      ]);
      expect(rows.map(row => row.slice(12, 14).join(" "))).toEqual([
        "300 300",
        "300 300",
        "300 300"
      ]);
    });

    it("pdfimages -j: gives back the very bytes of each JPEG", () => {
      const prefix = join(directory, "out");
      run("pdfimages", ["-j", pdf, prefix]);
      for (const [index, input] of [
        portraitJpeg,
        landscapeJpeg,
        portraitJpeg
      ].entries()) {
        const output = readFileSync(`${prefix}-00${index}.jpg`);
        expect(output.equals(readFileSync(input))).toBe(true);
      }
    });

    it.skipIf(!HAS_PDFTK)(
      "pdftk: the same pages, through another parser",
      () => {
        const data = run("pdftk", [pdf, "dump_data"]);
        expect(data).toMatch(/^NumberOfPages: 3$/m);
        expect(data.match(/^PageMediaDimensions: .*$/gm)).toEqual([
          "PageMediaDimensions: 595.28 841.89",
          "PageMediaDimensions: 841.89 595.28",
          "PageMediaDimensions: 595.28 841.89"
        ]);
        expect(data).toMatch(/^InfoValue: Readers$/m);
      }
    );
  }
);
