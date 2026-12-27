import { defineBoot } from "#q-app";

import { useDeviceStore } from "@/stores/device";

/** How long the start of the app may wait for the device to say what it is. */
const DETECT_WAIT_MS = 300;

export default defineBoot(async ({ store }) => {
  // Known before the first render, the kind of device does not make the
  // photo panel swap its buttons under the user's eyes. A device that is
  // slow to answer must not keep the app from starting: the answer then
  // comes in later.
  await Promise.race([
    useDeviceStore(store).detect(),
    new Promise(resolve => setTimeout(resolve, DETECT_WAIT_MS))
  ]);
});
