/* Original two-colour woodcut landscape, drawn at the device's display density. */
(() => {
  function paint(canvas) {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const d = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(box.width * d);
    canvas.height = Math.round(box.height * d);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = 650,
      h = 390;
    ctx.scale(canvas.width / w, canvas.height / h);
    let seed = 12673;
    function rand() {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    function path(points, colour) {
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fillStyle = colour;
      ctx.fill();
    }
    function line(x, y, x2, y2, colour, width = 1) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    function disc(x, y, r, colour) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = colour;
      ctx.fill();
    }
    function pine(x, y, size, colour) {
      const points = [[x, y - size]];
      for (let i = 1; i <= 5; i++) {
        const end = y - size + size * (i / 6 + 0.06),
          width = size * (0.03 + i * 0.024);
        points.push([x + width, end], [x + width * 0.53, end - 2.5]);
      }
      points.push([x + 2, y - 3], [x + 2, y], [x - 2, y], [x - 2, y - 3]);
      for (let i = 5; i >= 1; i--) {
        const end = y - size + size * (i / 6 + 0.06),
          width = size * (0.03 + i * 0.024);
        points.push([x - width * 0.53, end - 2.5], [x - width, end]);
      }
      path(points, colour);
    }
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#183d35');
    sky.addColorStop(1, '#476253');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 110; i++) {
      const x = rand() * w,
        y = rand() * h * 0.76;
      disc(x, y, rand() * 0.85 + 0.3, 'rgba(243,226,185,.60)');
    }
    // Thin orbital marks and a stippled amber moon echo old illustrated almanacs.
    ctx.strokeStyle = 'rgba(239,196,131,.23)';
    ctx.lineWidth = 0.8;
    [117, 124].forEach((r) => {
      ctx.beginPath();
      ctx.arc(381, 154, r, 3.28, 6.17);
      ctx.stroke();
    });
    disc(381, 154, 104, '#eab27e');
    ctx.save();
    ctx.beginPath();
    ctx.arc(381, 154, 103.6, 0, Math.PI * 2);
    ctx.clip();
    for (let i = 0; i < 17500; i++) {
      const x = 272 + rand() * 218,
        y = 46 + rand() * 216;
      ctx.fillStyle =
        rand() > 0.44 ? 'rgba(105,77,48,.17)' : 'rgba(253,226,170,.40)';
      ctx.fillRect(x, y, rand() * 1.35 + 0.3, rand() * 1.6 + 0.45);
    }
    for (let i = 0; i < 18; i++) {
      let y = 74 + rand() * 151,
        x = 278 + rand() * 175;
      line(
        x,
        y,
        x + rand() * 39,
        y + rand() * 0.6,
        'rgba(239,211,158,.48)',
        0.7,
      );
    }
    ctx.restore();
    path(
      [
        [-20, 281],
        [30, 246],
        [85, 250],
        [156, 208],
        [195, 221],
        [245, 178],
        [264, 190],
        [294, 180],
        [331, 201],
        [397, 158],
        [434, 177],
        [479, 144],
        [493, 148],
        [541, 122],
        [594, 160],
        [649, 144],
        [670, 199],
        [670, 395],
        [-20, 395],
      ],
      '#748573',
    );
    path(
      [
        [-10, 298],
        [56, 264],
        [96, 254],
        [165, 266],
        [239, 229],
        [284, 242],
        [336, 207],
        [359, 214],
        [415, 188],
        [441, 198],
        [483, 182],
        [547, 204],
        [598, 176],
        [655, 183],
        [655, 391],
        [-10, 391],
      ],
      '#526f61',
    );
    path(
      [
        [-10, 309],
        [48, 290],
        [99, 293],
        [164, 270],
        [226, 274],
        [281, 251],
        [321, 258],
        [385, 230],
        [448, 239],
        [504, 208],
        [560, 218],
        [651, 174],
        [660, 393],
        [-10, 393],
      ],
      '#365c50',
    );
    for (let i = 0; i < 110; i++) {
      const x = rand() * w;
      pine(
        x,
        316 - x * 0.125 + Math.sin(x / 27) * 11,
        rand() * 25 + 8,
        '#355c50',
      );
    }
    path(
      [
        [-10, 335],
        [62, 317],
        [136, 321],
        [216, 300],
        [269, 302],
        [359, 278],
        [431, 290],
        [533, 262],
        [650, 223],
        [655, 391],
        [-10, 391],
      ],
      '#294e43',
    );
    for (let i = 0; i < 60; i++) {
      const x = rand() * w;
      pine(
        x,
        343 - x * 0.12 + Math.sin(x / 37) * 9,
        rand() * 40 + 15,
        '#294e43',
      );
    }
    // A howling wolf, positioned on the exposed edge of the foreground ridge.
    path(
      [
        [289, 288],
        [307, 281],
        [333, 280],
        [348, 271],
        [378, 266],
        [396, 259],
        [424, 259],
        [449, 231],
        [468, 230],
        [502, 246],
        [540, 255],
        [601, 263],
        [653, 246],
        [653, 391],
        [0, 391],
        [0, 330],
        [115, 339],
        [211, 313],
      ],
      '#183e34',
    );
    ctx.save();
    ctx.translate(376, 139);
    ctx.scale(0.79, 0.79);
    path(
      [
        [152, 60],
        [135, 68],
        [127, 80],
        [124, 94],
        [114, 108],
        [104, 119],
        [102, 138],
        [96, 150],
        [90, 150],
        [92, 135],
        [92, 120],
        [86, 111],
        [78, 113],
        [73, 125],
        [61, 135],
        [60, 145],
        [54, 148],
        [49, 147],
        [50, 132],
        [63, 118],
        [65, 105],
        [61, 98],
        [51, 100],
        [40, 108],
        [26, 110],
        [36, 104],
        [29, 105],
        [43, 94],
        [49, 87],
        [56, 74],
        [64, 66],
        [76, 61],
        [92, 59],
        [104, 54],
        [116, 43],
        [123, 32],
        [126, 17],
        [132, 26],
        [140, 19],
        [144, 21],
        [154, 14],
        [162, 8],
        [166, 7],
        [166, 13],
        [159, 23],
        [151, 30],
        [162, 22],
        [161, 29],
        [152, 38],
        [141, 44],
        [138, 52],
        [139, 57],
        [135, 62],
      ],
      '#153a30',
    );
    // Short cuts in the ink mark the cheek, shoulder, haunch and fur.
    [
      [143, 31, 134, 40],
      [136, 36, 129, 48],
      [135, 42, 128, 53],
      [131, 47, 125, 55],
      [121, 49, 115, 60],
      [117, 54, 110, 61],
      [76, 69, 69, 77],
      [73, 72, 66, 81],
      [102, 63, 96, 68],
      [47, 99, 39, 104],
    ].forEach((p) => line(...p, '#a3a58b', 1));
    ctx.restore();
    for (let i = 0; i < 32; i++) {
      let x = rand() * w;
      if (x > 300 && x < 509) continue;
      pine(x, 374 - Math.sin(x / 45) * 12, rand() * 68 + 40, '#183e34');
    }
    path(
      [
        [0, 354],
        [102, 362],
        [185, 342],
        [244, 349],
        [290, 325],
        [338, 329],
        [382, 313],
        [438, 323],
        [515, 300],
        [565, 307],
        [651, 276],
        [651, 391],
        [0, 391],
      ],
      '#112f28',
    );
    [9, 31, 63, 527, 560, 587, 615, 638, 654].forEach((x, i) =>
      pine(x, 392 - (i % 3) * 8, 61 + ((i * 31) % 89), '#112f28'),
    );
    for (let i = 0; i < 210; i++) {
      const x = rand() * w,
        y = 341 + rand() * 50;
      line(
        x,
        y,
        x + rand() * 9 + 1,
        y - rand() * 2.2,
        'rgba(148,169,138,.16)',
        0.7,
      );
    }
    for (let i = 0; i < 3900; i++) {
      ctx.fillStyle =
        rand() > 0.5 ? 'rgba(246,228,192,.045)' : 'rgba(0,17,11,.055)';
      ctx.fillRect(rand() * w, rand() * h, 1.15, 1.15);
    }
  }
  const observer =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver((entries) => entries.forEach((e) => paint(e.target)))
      : null;
  window.drawLandscape = (canvas) => {
    observer?.disconnect();
    if (canvas) {
      paint(canvas);
      observer?.observe(canvas);
    }
  };
})();
