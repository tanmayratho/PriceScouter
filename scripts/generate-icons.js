// generate-icons.js
// Run with Node.js to generate PNG icons: node generate-icons.js
// Requires: npm install canvas

const { createCanvas } = require("canvas");
const fs = require("fs");
const path = require("path");

const sizes = [16, 48, 128];

sizes.forEach((size) => {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");

  // Background circle
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  ctx.fillStyle = "#0f0f10";
  ctx.fill();

  // Amber ring
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
  ctx.strokeStyle = "#f59e0b";
  ctx.lineWidth = Math.max(1, size / 16);
  ctx.stroke();

  // Magnifying glass
  const cx = size * 0.42;
  const cy = size * 0.42;
  const r  = size * 0.22;
  const lw = Math.max(1.5, size / 12);

  // Glass circle
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = "#f59e0b";
  ctx.lineWidth = lw;
  ctx.stroke();

  // Handle
  const angle = Math.PI / 4;
  const hx1 = cx + Math.cos(angle) * r;
  const hy1 = cy + Math.sin(angle) * r;
  const hx2 = cx + Math.cos(angle) * (r + size * 0.22);
  const hy2 = cy + Math.sin(angle) * (r + size * 0.22);

  ctx.beginPath();
  ctx.moveTo(hx1, hy1);
  ctx.lineTo(hx2, hy2);
  ctx.strokeStyle = "#f59e0b";
  ctx.lineWidth = lw;
  ctx.lineCap = "round";
  ctx.stroke();

  const buffer = canvas.toBuffer("image/png");
  const outPath = path.join(__dirname, "icons", `icon${size}.png`);
  fs.writeFileSync(outPath, buffer);
  console.log(`Generated: ${outPath}`);
});

console.log("Done!");
