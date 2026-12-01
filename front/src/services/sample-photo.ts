const SAMPLE_LONG_SIDE_PX = 1600;
const SAMPLE_SHORT_SIDE_PX = 1200;
const SAMPLE_GRID_STEP_PX = 100;

let sampleCount = 0;

/**
 * Development aid: a test image whose grid, arrow and label make rotation
 * and crop easy to judge, so the editor can be tried without a file chooser.
 * Landscape and portrait images alternate.
 */
export function createSamplePhoto(): Promise<Blob> {
  const landscape = sampleCount++ % 2 === 0;
  const width = landscape ? SAMPLE_LONG_SIDE_PX : SAMPLE_SHORT_SIDE_PX;
  const height = landscape ? SAMPLE_SHORT_SIDE_PX : SAMPLE_LONG_SIDE_PX;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return Promise.reject(new Error("2D canvas is unavailable"));

  const hue = Math.floor(Math.random() * 360);
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, `hsl(${hue}, 85%, 60%)`);
  gradient.addColorStop(1, `hsl(${(hue + 120) % 360}, 85%, 45%)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);

  context.strokeStyle = "rgba(255, 255, 255, 0.7)";
  context.lineWidth = 3;
  context.beginPath();
  for (let x = 0; x <= width; x += SAMPLE_GRID_STEP_PX) {
    context.moveTo(x, 0);
    context.lineTo(x, height);
  }
  for (let y = 0; y <= height; y += SAMPLE_GRID_STEP_PX) {
    context.moveTo(0, y);
    context.lineTo(width, y);
  }
  context.stroke();

  const centre = width / 2;
  context.fillStyle = "#ffffff";
  context.beginPath();
  context.moveTo(centre, 250);
  context.lineTo(centre + 150, 450);
  context.lineTo(centre + 50, 450);
  context.lineTo(centre + 50, height - 250);
  context.lineTo(centre - 50, height - 250);
  context.lineTo(centre - 50, 450);
  context.lineTo(centre - 150, 450);
  context.closePath();
  context.fill();
  context.font = "bold 160px sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("TOP", centre, 130);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => {
        if (blob) resolve(blob);
        else reject(new Error("the sample image could not be encoded"));
      },
      "image/jpeg",
      0.9
    );
  });
}
