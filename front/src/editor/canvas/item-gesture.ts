import type Konva from "konva";

/**
 * Stops whatever a pointer is doing to the items of a stage: the transform
 * in progress, every drag in progress, and every drag a press has readied
 * without moving yet (an item, a crop handle, a handle of the transformer).
 * After it, the pointers still down drag nothing.
 *
 * Konva reports the end of each of them (`transformend`, `dragend`) while
 * this runs, a readied drag included: a caller that does not want them
 * handled as the end of a real gesture must say so to its handlers first.
 * No node is moved: each stays where its last step left it.
 */
export function stopItemGestures(
  stage: Konva.Stage,
  transformer: Konva.Transformer | undefined
): void {
  transformer?.stopTransform();
  // Not a draggable node, and yet dragged: the transformer goes through the
  // drag of the node it holds with an entry of its own.
  transformer?.stopDrag();
  for (const node of stage.find((candidate: Konva.Node) =>
    candidate.draggable()
  )) {
    node.stopDrag();
  }
}
