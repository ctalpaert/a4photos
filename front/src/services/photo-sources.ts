import type { AssetSource } from "@/editor/types";

import type { DeviceKind } from "./device-kind";
import { pickDevicePhotos } from "./device-photos";
import { createSamplePhoto } from "./sample-photo";

/** A photo the user chose at a source, not fetched yet. */
export interface PhotoCandidate {
  /** Name at the source, shown to the user and used to spot a photo picked twice. */
  name: string;
  /**
   * Identifier of the photo at the source, when the source has one that
   * lasts: a photo picked twice is then known by it alone, before anything
   * is fetched.
   */
  sourceId?: string;
  /**
   * Reads, downloads or converts the photo; called once, one candidate at a
   * time. `signal` aborts when the user stops the import: a load that can
   * be given up then rejects, one that cannot may go on to its end.
   */
  load(signal: AbortSignal): Promise<Blob>;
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

/**
 * The place of Google Photos among the sources. It is not a PhotoSource the
 * library store can be handed: connecting, waiting for the selection and
 * cleaning up afterwards are the Google Photos store's, whose `start` runs
 * the whole import. It has no icon either: Google's rules allow its button
 * the full-colour Google Photos icon on white, or text alone.
 */
export interface GooglePhotosEntry {
  source: "google";
  primary: boolean;
}

export function isGooglePhotosEntry(
  entry: PhotoSourceEntry | GooglePhotosEntry
): entry is GooglePhotosEntry {
  return entry.source === "google";
}

export const devicePhotoSource: PhotoSource = {
  id: "device",
  async pick() {
    const picked = await pickDevicePhotos({ multiple: true });
    if (!picked) return null;
    return picked.map(photo => ({
      name: photo.name,
      load: async signal => (await photo.load(signal)).blob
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

/**
 * The sources the library store imports from by itself, in the order they
 * are shown, as a device with no better source offers them.
 */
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

/**
 * The sources of the photo panel on a device, in the order they are shown:
 * the main one first, as the prominent button, then the other way to add
 * photos, then the development aids.
 *
 * The system picker of a phone or a tablet shows the Google Photos library
 * too, with nothing to connect: it is the main source there. On ChromeOS it
 * only shows local files, and Google Photos takes its place.
 */
export function photoSourcesFor(
  device: DeviceKind
): (PhotoSourceEntry | GooglePhotosEntry)[] {
  const googleFirst = device === "chromeos";
  const google: GooglePhotosEntry = { source: "google", primary: googleFirst };
  const entries = photoSources.map(entry => ({
    ...entry,
    primary: entry.primary && !googleFirst
  }));
  const main = entries.filter(entry => !entry.devOnly);
  const aids = entries.filter(entry => entry.devOnly);
  return googleFirst ? [google, ...main, ...aids] : [...main, google, ...aids];
}
