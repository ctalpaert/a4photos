import type { AssetSource } from "@/editor/types";

import { pickDevicePhotos } from "./device-photos";
import { createSamplePhoto } from "./sample-photo";

/** A photo the user chose at a source, not fetched yet. */
export interface PhotoCandidate {
  /** Name at the source, shown to the user and used to spot a photo picked twice. */
  name: string;
  /** Reads, downloads or converts the photo; called once, one candidate at a time. */
  load(): Promise<Blob>;
}

export interface PhotoSource {
  id: AssetSource;
  /** Lets the user choose photos; null when the user backs out. */
  pick(): Promise<PhotoCandidate[] | null>;
}

/** How a source is offered in the photo panel. */
export interface PhotoSourceEntry {
  source: PhotoSource;
  icon: string;
  labelKey: string;
  /** The main way to add photos: shown first, as the prominent button. */
  primary: boolean;
  /** Offered only where the development aids are on. */
  devOnly?: boolean;
}

export const devicePhotoSource: PhotoSource = {
  id: "device",
  async pick() {
    const picked = await pickDevicePhotos({ multiple: true });
    if (!picked) return null;
    return picked.map(photo => ({
      name: photo.name,
      load: async () => (await photo.load()).blob
    }));
  }
};

let sampleCount = 0;

export const samplePhotoSource: PhotoSource = {
  id: "sample",
  pick() {
    // Numbered: with one name, two samples of the same byte size would be
    // taken for the same photo.
    return Promise.resolve([
      { name: `sample-${++sampleCount}.jpg`, load: createSamplePhoto }
    ]);
  }
};

/** The sources of the photo panel, in the order they are shown. */
export const photoSources: PhotoSourceEntry[] = [
  {
    source: devicePhotoSource,
    icon: "add_photo_alternate",
    labelKey: "photos.sources.device",
    primary: true
  },
  {
    source: samplePhotoSource,
    icon: "image",
    labelKey: "photos.sources.sample",
    primary: false,
    devOnly: true
  }
];
