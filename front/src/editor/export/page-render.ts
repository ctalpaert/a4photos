import Konva from "konva";

import { abortError } from "../../services/abort";
import { PAGE_COLOR } from "../canvas/constants";
import {
  contentClipConfig,
  photoNodeConfig,
  settledTextFrame,
  textNodeConfig
} from "../canvas/item-nodes";
import { renderRegion } from "../canvas/render-page";
import { EXPORT_JPEG_QUALITY, EXPORT_PIXELS_PER_MM } from "../constants";
import { pageSize } from "../geometry";
import type { Asset, Page, PhotoItem, TextItem } from "../types";
import {
  cropInDecoded,
  photoDecodePlan,
  PhotoSizeMismatch
} from "./photo-decode";
import type { PhotoDecodePlan } from "./photo-decode";

// A page of the document as an image, for the PDF and for printing. It is
// drawn off screen from the data of the page alone: not from the stage of
// the editor, its zoom or the bitmaps it shows. The nodes are Konva's, built
// from the configurations the editor builds its own from, so that a text
// wraps and sits exactly as on the screen.
//
// Memory is what decides how: a page at 300 dpi is 35 MB and a decoded
// original can be more, on a phone. So there is one canvas, which keeps what
// is drawn on it, and the items are put on it one after the other: each
// photo is decoded, drawn and closed before the next one is touched.

export type PageRenderErrorKind =
  /** The item names an asset that is not registered. */
  | "photo-missing"
  /** Its original could not be decoded, or is not the size recorded. */
  | "photo-unreadable"
  /** No canvas that can be drawn on (not enough memory, mostly). */
  | "canvas"
  /** The JPEG could not be made. */
  | "encode";

export class PageRenderError extends Error {
  readonly kind: PageRenderErrorKind;
  readonly itemId?: string;
  readonly assetId?: string;

  constructor(
    kind: PageRenderErrorKind,
    detail: { itemId?: string; assetId?: string; cause?: unknown } = {}
  ) {
    super(
      `the page could not be rendered: ${kind}`,
      detail.cause === undefined ? undefined : { cause: detail.cause }
    );
    this.name = "PageRenderError";
    this.kind = kind;
    if (detail.itemId !== undefined) this.itemId = detail.itemId;
    if (detail.assetId !== undefined) this.assetId = detail.assetId;
  }
}

export interface PageRenderDeps {
  getAsset(id: string): Asset | undefined;
  /**
   * What the plan says of the original of an asset. The renderer closes the
   * bitmap right after it is drawn.
   */
  decodePhoto(asset: Asset, plan: PhotoDecodePlan): Promise<ImageBitmap>;
  /** Resolves when the faces of this text are usable; never rejects. */
  loadFonts(item: TextItem): Promise<void>;
  /** JPEG bytes of the canvas; rejects when the encoder gives nothing. */
  encodeJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array>;
  /**
   * The detached element a Konva stage needs in a browser; left out where
   * there is no DOM (tests).
   */
  createContainer?(): HTMLDivElement | undefined;
}

export interface PageRenderOptions {
  /** Pixels per millimetre of the page: EXPORT_PIXELS_PER_MM by default. */
  pixelsPerMm?: number;
  /** JPEG quality: EXPORT_JPEG_QUALITY by default. */
  quality?: number;
  signal?: AbortSignal;
}

export interface DrawnPage {
  canvas: HTMLCanvasElement;
  /** In pixels: the millimetres of the page times the resolution, rounded. */
  width: number;
  height: number;
  widthMm: number;
  heightMm: number;
  /** Frees the canvas. Must be called, also after an error downstream. */
  release(): void;
}

export interface RenderedPage {
  jpeg: Uint8Array;
  width: number;
  height: number;
  widthMm: number;
  heightMm: number;
}

/** How many times the original of a photo is asked for before giving up. */
const DECODE_ATTEMPTS = 2;

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError();
}

function isOpaqueWhite(pixel: ArrayLike<number> | undefined): boolean {
  return (
    pixel?.[0] === 255 &&
    pixel[1] === 255 &&
    pixel[2] === 255 &&
    pixel[3] === 255
  );
}

/**
 * The bitmap a photo item is drawn from. A decode mostly fails for want of
 * memory, which passes: it is tried a second time. An original that is not
 * the size recorded would fail again the same way.
 */
async function decodeItem(
  item: PhotoItem,
  asset: Asset,
  plan: PhotoDecodePlan,
  deps: PageRenderDeps,
  signal: AbortSignal | undefined
): Promise<ImageBitmap> {
  const where = { itemId: item.id, assetId: asset.id };
  let failure: unknown;
  for (let attempt = 0; attempt < DECODE_ATTEMPTS; attempt++) {
    throwIfAborted(signal);
    try {
      const bitmap = await deps.decodePhoto(asset, plan);
      // A bitmap without a size is a closed one: drawing it throws.
      if (bitmap.width > 0 && bitmap.height > 0) return bitmap;
      failure = new Error("the decoded bitmap is empty");
    } catch (error) {
      failure = error;
      if (error instanceof PhotoSizeMismatch) break;
    }
  }
  throwIfAborted(signal);
  throw new PageRenderError("photo-unreadable", { ...where, cause: failure });
}

/**
 * Draws a page: a white ground, then every item in the order of the array,
 * clipped to the page. Never anything else: no grid, no guide, no handle,
 * no placeholder. Rejects with a PageRenderError, or with an AbortError
 * when the signal aborts; nothing is left allocated after a rejection.
 */
export async function drawPage(
  page: Page,
  deps: PageRenderDeps,
  options: PageRenderOptions = {}
): Promise<DrawnPage> {
  const { signal } = options;
  const pixelsPerMm = options.pixelsPerMm ?? EXPORT_PIXELS_PER_MM;
  const size = pageSize(page.orientation);
  // Konva floors the size of its bitmap: see renderRegion for the half pixel
  // that makes it come out at the size wanted.
  const region = renderRegion(size, { scale: 1, x: 0, y: 0 }, pixelsPerMm);
  throwIfAborted(signal);

  let stage: Konva.Stage | undefined;
  let bitmap: ImageBitmap | undefined;
  try {
    let layer: Konva.Layer;
    let group: Konva.Group;
    let canvas: HTMLCanvasElement;
    try {
      const container = deps.createContainer?.();
      stage = new Konva.Stage({
        width: region.width,
        height: region.height,
        ...(container && { container })
      } as Konva.StageConfig);
      // The one canvas of the page: it is not cleared between two draws, so
      // that an item drawn stays on it once its node is gone. Nothing is
      // ever picked on it, which spares the canvas Konva would pick from.
      layer = new Konva.Layer({ clearBeforeDraw: false, listening: false });
      // Before the layer gets its size: the canvas is then allocated once.
      layer.getCanvas().setPixelRatio(pixelsPerMm);
      stage.add(layer);
      canvas = layer.getNativeCanvasElement();
      const context = canvas.getContext("2d");
      if (
        !context ||
        canvas.width !== region.outputWidth ||
        canvas.height !== region.outputHeight
      ) {
        throw new Error("the canvas of the page could not be made");
      }
      // A photo is drawn reduced whenever its frame is smaller than what
      // was decoded for it.
      context.imageSmoothingQuality = "high";

      // The ground covers the whole bitmap and not only the page: a page is
      // not a whole number of pixels, and the fraction of a pixel left
      // clear along an edge would come out dark in a JPEG, which has no
      // transparency.
      const ground = new Konva.Rect({
        width: region.width,
        height: region.height,
        fill: PAGE_COLOR
      });
      layer.add(ground);
      layer.draw();
      ground.destroy();
      // A canvas the web view could not allocate takes every drawing call
      // and shows nothing: the page would be blank, without an error.
      if (!isOpaqueWhite(context.getImageData(0, 0, 1, 1).data)) {
        throw new Error("nothing can be drawn on the canvas of the page");
      }
      group = new Konva.Group(contentClipConfig(size));
      layer.add(group);
    } catch (error) {
      throw new PageRenderError("canvas", { cause: error });
    }

    for (const item of page.items) {
      throwIfAborted(signal);
      let node: Konva.Shape;
      if (item.type === "photo") {
        const asset = deps.getAsset(item.assetId);
        if (!asset) {
          throw new PageRenderError("photo-missing", {
            itemId: item.id,
            assetId: item.assetId
          });
        }
        const plan = photoDecodePlan(item, asset, pixelsPerMm);
        bitmap = await decodeItem(item, asset, plan, deps, signal);
        throwIfAborted(signal);
        node = new Konva.Image(
          photoNodeConfig(item, {
            image: bitmap,
            crop: cropInDecoded(item.crop, plan, bitmap)
          })
        );
      } else {
        // Before the node is made: Konva lays a text out when it creates
        // it, with the fonts there are at that time.
        await deps.loadFonts(item);
        throwIfAborted(signal);
        // The height an item records is only brought up to date for the
        // page the editor shows: it is worked out again, the same way.
        node = new Konva.Text(
          textNodeConfig({ ...item, ...settledTextFrame(item) })
        );
      }
      // Nothing is awaited from here to the end of the turn. Adding a node
      // makes Konva ask for a draw at the next frame: a node still there by
      // then would be drawn a second time over itself, on a canvas that is
      // not cleared.
      try {
        group.add(node);
        layer.draw();
      } catch (error) {
        throw new PageRenderError("canvas", { itemId: item.id, cause: error });
      } finally {
        node.destroy();
        bitmap?.close();
        bitmap = undefined;
      }
    }

    let drawn: Konva.Stage | undefined = stage;
    return {
      canvas,
      width: region.outputWidth,
      height: region.outputHeight,
      widthMm: size.width,
      heightMm: size.height,
      release: () => {
        // Gives the memory of the canvas back at once, without waiting for
        // the garbage collector.
        drawn?.destroy();
        drawn = undefined;
      }
    };
  } catch (error) {
    bitmap?.close();
    stage?.destroy();
    throw error;
  }
}

/** The JPEG of a page: drawn, encoded, and its canvas freed. */
export async function renderPageJpeg(
  page: Page,
  deps: PageRenderDeps,
  options: PageRenderOptions = {}
): Promise<RenderedPage> {
  const drawn = await drawPage(page, deps, options);
  try {
    let jpeg: Uint8Array;
    try {
      jpeg = await deps.encodeJpeg(
        drawn.canvas,
        options.quality ?? EXPORT_JPEG_QUALITY
      );
    } catch (error) {
      throw new PageRenderError("encode", { cause: error });
    }
    throwIfAborted(options.signal);
    if (jpeg.byteLength === 0) throw new PageRenderError("encode");
    return {
      jpeg,
      width: drawn.width,
      height: drawn.height,
      widthMm: drawn.widthMm,
      heightMm: drawn.heightMm
    };
  } finally {
    drawn.release();
  }
}
