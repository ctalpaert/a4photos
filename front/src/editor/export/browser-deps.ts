import { loadFontsFor } from "../fonts";
import type { Asset } from "../types";
import type { PageRenderDeps } from "./page-render";
import type { PhotoDecodePlan } from "./photo-decode";

/** What the renderer of the exported pages works with in the app. */
export function browserPageRenderDeps(assets: {
  get(id: string): Asset | undefined;
  exportBitmap(id: string, plan: PhotoDecodePlan): Promise<ImageBitmap>;
}): PageRenderDeps {
  return {
    getAsset: id => assets.get(id),
    decodePhoto: (asset, plan) => assets.exportBitmap(asset.id, plan),
    loadFonts: loadFontsFor,
    // The canvas is Konva's, an element: it has no convertToBlob, and
    // giving Konva another kind of canvas would change the editor's too.
    encodeJpeg: (canvas, quality) =>
      new Promise<Uint8Array>((resolve, reject) => {
        canvas.toBlob(
          blob => {
            if (!blob) {
              reject(new Error("the page could not be encoded"));
              return;
            }
            blob.arrayBuffer().then(
              buffer => resolve(new Uint8Array(buffer)),
              (error: unknown) =>
                reject(
                  error instanceof Error ? error : new Error(String(error))
                )
            );
          },
          "image/jpeg",
          quality
        );
      }),
    createContainer: () => document.createElement("div")
  };
}
