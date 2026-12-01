import { describe, expect, it } from "vitest";

import {
  COMPACT_TOOLBAR_BELOW_PX,
  editorLayout,
  PAGE_NAV_IN_HEADER_MIN_PX,
  PANEL_DOCK_MIN_PX
} from "./layout";

describe("editorLayout", () => {
  const phone = {
    panelDocked: false,
    pageNavInHeader: false,
    compactToolbar: true
  };
  const smallTablet = {
    panelDocked: false,
    pageNavInHeader: false,
    compactToolbar: false
  };
  const tabletPortrait = {
    panelDocked: false,
    pageNavInHeader: true,
    compactToolbar: false
  };
  const wide = {
    panelDocked: true,
    pageNavInHeader: true,
    compactToolbar: false
  };

  it.each([
    [320, phone],
    [599, phone],
    [600, smallTablet],
    [759, smallTablet],
    [760, tabletPortrait],
    [1023, tabletPortrait],
    [1024, wide],
    [1536, wide]
  ])("gives the layout of a %i px wide window", (width, expected) => {
    expect(editorLayout(width)).toEqual(expected);
  });

  it("switches exactly at its three thresholds", () => {
    expect(editorLayout(COMPACT_TOOLBAR_BELOW_PX - 1).compactToolbar).toBe(
      true
    );
    expect(editorLayout(COMPACT_TOOLBAR_BELOW_PX).compactToolbar).toBe(false);
    expect(editorLayout(PAGE_NAV_IN_HEADER_MIN_PX - 1).pageNavInHeader).toBe(
      false
    );
    expect(editorLayout(PAGE_NAV_IN_HEADER_MIN_PX).pageNavInHeader).toBe(true);
    expect(editorLayout(PANEL_DOCK_MIN_PX - 1).panelDocked).toBe(false);
    expect(editorLayout(PANEL_DOCK_MIN_PX).panelDocked).toBe(true);
  });

  it("never docks the panel without the page navigation in the header, nor has that with a compact toolbar", () => {
    for (let width = 280; width <= 2000; width++) {
      const layout = editorLayout(width);
      if (layout.panelDocked) expect(layout.pageNavInHeader).toBe(true);
      if (layout.pageNavInHeader) expect(layout.compactToolbar).toBe(false);
    }
  });
});
