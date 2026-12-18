const zlib = require('zlib');
const { nativeImage } = require('electron');

// Pure-JS PNG generator for a crisp 32x32 AirPods-inspired system tray icon
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createTrayIcon(connected = false) {
  const w = 32;
  const h = 32;
  const rgba = Buffer.alloc(w * h * 4, 0);

  const setPixel = (x, y, r, g, b, a = 255) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const idx = (y * w + x) * 4;
    rgba[idx] = r;
    rgba[idx + 1] = g;
    rgba[idx + 2] = b;
    rgba[idx + 3] = a;
  };

  const fillCircle = (cx, cy, radius, r, g, b, a = 255) => {
    for (let y = Math.floor(cy - radius - 1); y <= Math.ceil(cy + radius + 1); y++) {
      for (let x = Math.floor(cx - radius - 1); x <= Math.ceil(cx + radius + 1); x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d <= radius) {
          setPixel(x, y, r, g, b, a);
        } else if (d <= radius + 0.8) {
          const alpha = Math.round(a * Math.max(0, 1 - (d - radius) / 0.8));
          setPixel(x, y, r, g, b, alpha);
        }
      }
    }
  };

  const fillRect = (x0, y0, x1, y1, r, g, b, a = 255) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        setPixel(x, y, r, g, b, a);
      }
    }
  };

  // White AirPods silhouette (left + right buds)
  const col = connected ? [255, 255, 255] : [220, 225, 235];
  // Left AirPod head + stem
  fillCircle(10, 11, 5.2, col[0], col[1], col[2], 255);
  fillRect(10, 13, 13, 25, col[0], col[1], col[2], 255);
  fillCircle(11.5, 25, 1.5, col[0], col[1], col[2], 255);
  // Speaker grill dot
  fillCircle(8.5, 11, 1.4, 40, 45, 55, 255);

  // Right AirPod head + stem
  fillCircle(22, 11, 5.2, col[0], col[1], col[2], 255);
  fillRect(19, 13, 22, 25, col[0], col[1], col[2], 255);
  fillCircle(20.5, 25, 1.5, col[0], col[1], col[2], 255);
  fillCircle(23.5, 11, 1.4, 40, 45, 55, 255);

  // Small green status dot when connected
  if (connected) {
    fillCircle(26, 26, 4.2, 48, 209, 88, 255);
  }

  // Encode RGBA to PNG
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0; // filter none
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw);
  const png = Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);

  return nativeImage.createFromBuffer(png);
}

module.exports = { createTrayIcon };
