import React, { useRef, useState, useEffect } from "react";

// Redstone Shuffler Designer
// Single-file React component ready to paste into a Create React App / Vite React project.
// Uses Tailwind CSS for styling (no imports required in this file).
// Default export is the component.

// Features:
// - Choose shape: Circle, Rectangle, Triangle, Heart
// - Configure size, thickness, rotation and grid resolution
// - Preview on an HTML canvas (top-down plan view)
// - Export coordinates (JSON / CSV) for the block placements
// - Copy to clipboard
// - Basic visual keys for redstone blocks / repeaters / comparators

// Notes:
// - This is a 2D designer that outputs integer grid coordinates (x,z) relative to shape center.
// - You can then translate those coordinates into a Minecraft schematic tool of your choice.
// - "Shuffler" in Redstone terms usually refers to a shifting layout of pistons/blocks/repeaters.
//   This tool focuses on laying out blocks in shapes that you can use as the basis for a shuffler.

// ---------------------------- Utility functions ----------------------------

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

function range(n) {
  return Array.from({ length: n }, (_, i) => i);
}

// Bresenham circle algorithm (fills if fill=true)
function generateCircle(radius, thickness = 1, fill = false) {
  const coords = new Set();
  const rOuter = radius + thickness - 1;
  const rInner = radius - (fill ? radius : thickness - 1);
  const rOuterSq = rOuter * rOuter;
  const rInnerSq = Math.max(0, rInner * rInner);

  const max = Math.ceil(rOuter);
  for (let x = -max; x <= max; x++) {
    for (let z = -max; z <= max; z++) {
      const d2 = x * x + z * z;
      if (fill) {
        if (d2 <= rOuterSq) coords.add(`${x},${z}`);
      } else {
        if (d2 <= rOuterSq && d2 >= rInnerSq) coords.add(`${x},${z}`);
      }
    }
  }
  return Array.from(coords).map((s) => s.split(",").map(Number));
}

// Rectangle ring (centered)
function generateRectangle(width, height, thickness = 1, fill = false) {
  const coords = new Set();
  const hw = Math.floor(width / 2);
  const hh = Math.floor(height / 2);
  for (let x = -hw; x <= hw; x++) {
    for (let z = -hh; z <= hh; z++) {
      if (fill) {
        coords.add(`${x},${z}`);
      } else {
        // on border
        if (
            x >= hw - (thickness - 1) ||
            x <= -hw + (thickness - 1) ||
            z >= hh - (thickness - 1) ||
            z <= -hh + (thickness - 1)
        ) {
          coords.add(`${x},${z}`);
        }
      }
    }
  }
  return Array.from(coords).map((s) => s.split(",").map(Number));
}

// Triangle (equilateral, pointing up) - filled or outline
function generateTriangle(size, thickness = 1, fill = false) {
  // size is number of rows from top to base
  const coords = new Set();
  const height = size;
  for (let row = 0; row < height; row++) {
    const rowWidth = Math.floor((row / (height - 1)) * (height * 2 - 1));
    const start = -Math.floor(rowWidth / 2);
    const end = Math.floor(rowWidth / 2);
    for (let x = start; x <= end; x++) {
      const z = -height + 1 + row; // z grows downward
      if (fill) {
        coords.add(`${x},${z}`);
      } else {
        // outline: keep if on edges of triangle
        if (x === start || x === end || row === height - 1) coords.add(`${x},${z}`);
      }
    }
  }
  return Array.from(coords).map((s) => s.split(",").map(Number));
}

// Heart shape using parametric form approximated on a grid
function generateHeart(scale = 8, thickness = 1, fill = false) {
  // We'll sample points over a bounding box and use the implicit heart curve
  // implicit function: (x^2 + y^2 - 1)^3 - x^2 * y^3 <= 0
  // We'll scale and discretize.
  const coords = new Set();
  const ext = Math.ceil(scale * 1.5);
  for (let i = -ext; i <= ext; i++) {
    for (let j = -ext; j <= ext; j++) {
      const x = (i / scale) * 1.0;
      const y = (j / scale) * 1.0;
      const val = Math.pow(x * x + y * y - 1, 3) - x * x * Math.pow(y, 3);
      if (val <= 0) {
        // inside heart
        coords.add(`${i},${-j}`); // flip vertical so heart points down like classic Minecraft heart
      }
    }
  }
  if (!fill && thickness > 0) {
    // remove inner points to leave a ring
    const all = Array.from(coords).map((s) => s.split(",").map(Number));
    const outerSet = new Set(coords);
    const inner = new Set();
    for (const [x, z] of all) {
      // check neighbors; if all 8 neighbors are in set -> interior
      let nAll = 0;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          if (dx === 0 && dz === 0) continue;
          if (outerSet.has(`${x + dx},${z + dz}`)) nAll++;
        }
      }
      if (nAll === 8) inner.add(`${x},${z}`);
    }
    // remove inner until thickness satisfied
    for (const s of inner) outerSet.delete(s);
    return Array.from(outerSet).map((s) => s.split(",").map(Number));
  }
  return Array.from(coords).map((s) => s.split(",").map(Number));
}

function rotateCoords(coords, angleDeg) {
  const a = (angleDeg * Math.PI) / 180;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  return coords.map(([x, z]) => {
    const rx = Math.round(x * ca - z * sa);
    const rz = Math.round(x * sa + z * ca);
    return [rx, rz];
  });
}

function uniqCoords(coords) {
  const s = new Set();
  const out = [];
  for (const [x, z] of coords) {
    const key = `${x},${z}`;
    if (!s.has(key)) {
      s.add(key);
      out.push([x, z]);
    }
  }
  return out;
}

// ---------------------------- React component ----------------------------

export default function RedstoneShufflerDesigner() {
  const [shape, setShape] = useState("circle");
  const [size, setSize] = useState(10);
  const [thickness, setThickness] = useState(1);
  const [fill, setFill] = useState(false);
  const [angle, setAngle] = useState(0);
  const [gridSize, setGridSize] = useState(51);
  const [coords, setCoords] = useState([]);
  const canvasRef = useRef(null);

  useEffect(() => {
    regenerate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape, size, thickness, fill, angle, gridSize]);

  function regenerate() {
    let raw = [];
    if (shape === "circle") raw = generateCircle(Number(size), Number(thickness), fill);
    else if (shape === "rectangle") raw = generateRectangle(Number(size), Number(size * 0.6), Number(thickness), fill);
    else if (shape === "triangle") raw = generateTriangle(Number(size), Number(thickness), fill);
    else if (shape === "heart") raw = generateHeart(Number(size), Number(thickness), fill);

    raw = rotateCoords(raw, Number(angle));
    raw = uniqCoords(raw);
    setCoords(raw);
    draw(raw);
  }

  function draw(coordList) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const sizePx = canvas.width;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // grid
    const g = Number(gridSize);
    const half = Math.floor(g / 2);
    const cell = Math.floor(sizePx / g);

    ctx.strokeStyle = "#e5e7eb"; // light gray (Tailwind gray-200 look)
    ctx.lineWidth = 1;
    for (let i = 0; i <= g; i++) {
      // vertical
      ctx.beginPath();
      ctx.moveTo(i * cell, 0);
      ctx.lineTo(i * cell, g * cell);
      ctx.stroke();
    }

    // draw axes
    ctx.strokeStyle = "#111827"; // dark
    ctx.beginPath();
    ctx.moveTo((half + 0.0) * cell, 0);
    ctx.lineTo((half + 0.0) * cell, g * cell);
    ctx.moveTo(0, (half + 0.0) * cell);
    ctx.lineTo(g * cell, (half + 0.0) * cell);
    ctx.stroke();

    // draw blocks
    for (const [x, z] of coordList) {
      const gx = half + x;
      const gz = half + z;
      if (gx < 0 || gx >= g || gz < 0 || gz >= g) continue; // out of view
      const px = gx * cell;
      const pz = gz * cell;
      // block background
      ctx.fillStyle = "#b91c1c"; // red block placeholder
      ctx.fillRect(px + 1, pz + 1, cell - 2, cell - 2);
      // outline
      ctx.strokeStyle = "#7f1d1d";
      ctx.strokeRect(px + 1, pz + 1, cell - 2, cell - 2);
    }

    // draw center marker
    ctx.fillStyle = "#111827";
    ctx.fillRect((half - 0.5) * cell + cell / 2 - 2, (half - 0.5) * cell + cell / 2 - 2, 4, 4);
  }

  function exportJSON() {
    const payload = coords.map(([x, z]) => ({ x, z, block: "redstone_block" }));
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `redstone_shape_${shape}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportCSV() {
    let csv = "x,z,block\n";
    for (const [x, z] of coords) csv += `${x},${z},redstone_block\n`;
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `redstone_shape_${shape}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function copyToClipboard() {
    const payload = coords.map(([x, z]) => ({ x, z, block: "redstone_block" }));
    navigator.clipboard
        .writeText(JSON.stringify(payload))
        .then(() => alert("Copied coordinates to clipboard"))
        .catch(() => alert("Could not copy to clipboard"));
  }

  return (
      <div className="p-6 max-w-6xl mx-auto">
        <h1 className="text-2xl font-bold mb-4">Redstone Shuffler Designer</h1>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="col-span-1 md:col-span-2">
            <canvas ref={canvasRef} width={700} height={700} className="rounded-lg shadow-sm bg-white" />
          </div>

          <div className="p-4 border rounded-lg shadow-sm">
            <label className="block font-medium">Shape</label>
            <select className="w-full mt-2 p-2 border rounded" value={shape} onChange={(e) => setShape(e.target.value)}>
              <option value="circle">Circle</option>
              <option value="rectangle">Rectangle</option>
              <option value="triangle">Triangle</option>
              <option value="heart">Heart</option>
            </select>

            <label className="block font-medium mt-3">Size</label>
            <input
                type="range"
                min={3}
                max={40}
                value={size}
                onChange={(e) => setSize(e.target.value)}
                className="w-full"
            />
            <div className="text-sm">{size}</div>

            <label className="block font-medium mt-3">Thickness</label>
            <input
                type="range"
                min={1}
                max={8}
                value={thickness}
                onChange={(e) => setThickness(e.target.value)}
                className="w-full"
            />
            <div className="text-sm">{thickness}</div>

            <label className="flex items-center gap-2 mt-3">
              <input type="checkbox" checked={fill} onChange={(e) => setFill(e.target.checked)} />
              <span className="text-sm">Fill</span>
            </label>

            <label className="block font-medium mt-3">Rotation</label>
            <input type="number" value={angle} onChange={(e) => setAngle(e.target.value)} className="w-full p-2 border rounded" />

            <label className="block font-medium mt-3">Grid Size (preview)</label>
            <input type="number" value={gridSize} min={21} max={101} onChange={(e) => setGridSize(Number(e.target.value))} className="w-full p-2 border rounded" />

            <div className="mt-4 flex gap-2">
              <button className="px-3 py-2 bg-sky-600 text-white rounded" onClick={regenerate}>
                Regenerate
              </button>
              <button className="px-3 py-2 bg-green-600 text-white rounded" onClick={exportJSON}>
                Export JSON
              </button>
              <button className="px-3 py-2 bg-amber-600 text-white rounded" onClick={exportCSV}>
                Export CSV
              </button>
            </div>

            <div className="mt-4">
              <button className="px-3 py-2 bg-gray-700 text-white rounded" onClick={copyToClipboard}>
                Copy JSON to clipboard
              </button>
            </div>

            <div className="mt-4 text-sm text-gray-600">
              <strong>Legend:</strong>
              <ul className="list-disc ml-5">
                <li>Red squares = redstone block (export uses "redstone_block")</li>
                <li>Center = world origin for this shape (0,0)</li>
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-6 border rounded p-4 bg-white shadow-sm">
          <h2 className="font-semibold">Coordinates</h2>
          <div className="mt-2 max-h-44 overflow-auto text-sm font-mono bg-gray-50 p-2 rounded">
            {coords.length === 0 ? (
                <div className="text-gray-500">No blocks</div>
            ) : (
                coords.map(([x, z], i) => (
                    <div key={`${x},${z}-${i}`}>
                      {x},{z}
                    </div>
                ))
            )}
          </div>
        </div>
      </div>
  );
}
