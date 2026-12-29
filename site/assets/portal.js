// 終界傳送門背景：同一張星點圖疊 15 層，每層的角度、大小不同，各自往星星「頭」的方向前進。
// 顏色取自 ui.css 的 --accent，淺色模式由 ui.css 壓暗。不支援 WebGL 時就只剩格子。
const SIZE = 256, LAYERS = 15;
const canvas = document.createElement("canvas");
canvas.className = "portal";
canvas.setAttribute("aria-hidden", "true");
document.body.prepend(canvas);
const gl = canvas.getContext("webgl", { antialias: false });
const still = matchMedia("(prefers-reduced-motion: reduce)");
const drift = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--drift")); // 滑動時背景跟著跑多少，在 ui.css 改
let uniforms;

// 每顆星一個亮的頭、兩格漸淡的尾巴；固定亂數種子，每次打開都一樣
function stars() {
  const data = new Uint8Array(SIZE * SIZE);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 64; i++) { // 星星數量，用 2 的次方調：32 更空、128 更密
    const x = Math.floor(random() * SIZE), y = Math.floor(random() * SIZE), light = 255 * random() ** 1.5;
    [1, 0.4, 0.15].forEach((fade, tail) => {
      const at = ((y + tail) % SIZE) * SIZE + x;
      data[at] = Math.max(data[at], light * fade);
    });
  }
  return data;
}

function setup() {
  const program = gl.createProgram();
  const add = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  };
  add(gl.VERTEX_SHADER, "attribute vec2 p; void main() { gl_Position = vec4(p, 0, 1); }");
  add(gl.FRAGMENT_SHADER, `
    precision highp float;
    uniform sampler2D stars;
    uniform vec2 pan;                // 往右、往上滑多少，單位跟 p 一樣
    uniform vec2 screen;             // 1280x720 的畫面佔多少像素；固定比例，手機上星星才不會變形
    uniform vec4 layer[${LAYERS}];   // cos, sin, 大小, 前進距離
    uniform vec3 color[${LAYERS}];
    void main() {
      vec2 p = gl_FragCoord.xy / screen - pan;
      vec3 sum = vec3(0);
      for (int i = 0; i < ${LAYERS}; i++) {
        vec4 l = layer[i];
        vec2 uv = mat2(l.x, l.y, -l.y, l.x) * p * l.z + vec2(8.5 / float(i + 1), l.w);
        sum += texture2D(stars, uv).r * color[i];
      }
      gl_FragColor = vec4(sum, max(sum.r, max(sum.g, sum.b)));
    }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, SIZE, SIZE, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, stars());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  uniforms = Object.fromEntries(["screen", "layer", "color", "pan"].map((name) => [name, gl.getUniformLocation(program, name)]));
}

// 左右滑的網站：格子先畫成一張圖再移動。Safari 每移動一次 CSS 畫的格子就會整張重畫，手機會卡
const grid = document.createElement("canvas");
grid.className = "grid";
grid.setAttribute("aria-hidden", "true");
let drawnGrid = "";

// 導覽列後面的星星和格子：把背景最上面那一條複製過去，位置才會跟後面的一樣，也比讓 Safari 重畫格子快
const [sky, lines] = document.querySelector(".nav") ? ["sky", "sky lines"].map((name) => {
  const strip = document.querySelector(".nav").appendChild(document.createElement("canvas"));
  strip.className = name;
  strip.setAttribute("aria-hidden", "true");
  return strip;
}) : [];
function copyStrip(strip, from, x, y, scale) { // x、y：from 的左上角在畫面上的位置
  const { top, height } = strip.getBoundingClientRect(), wide = Math.round(canvas.clientWidth * scale), tall = Math.round(height * scale), paint = strip.getContext("2d");
  if (strip.width !== wide || strip.height !== tall) {
    strip.width = wide;
    strip.height = tall;
    strip.style.width = canvas.clientWidth + "px";
  }
  paint.clearRect(0, 0, wide, tall);
  paint.drawImage(from, Math.round(x * scale), Math.round((y - top) * scale));
}
function moveGrid(pan, down) {
  if (!grid.isConnected) document.body.prepend(grid);
  document.body.classList.add("panning"); // 預覽頁換背景時會把 class 清掉，所以每次都加
  const { color, borderTopColor, textIndent } = getComputedStyle(grid); // 主線、細線的顏色和一格的大小，由 ui.css 給
  const cell = parseFloat(textIndent), big = cell * 5, dpr = devicePixelRatio;
  const width = canvas.clientWidth + big, height = canvas.clientHeight + big, key = [color, borderTopColor, cell, width, height, dpr].join();
  if (key !== drawnGrid) {
    drawnGrid = key;
    grid.width = Math.ceil(width * dpr);
    grid.height = Math.ceil(height * dpr);
    grid.style.cssText = `left: ${-big}px; width: ${grid.width / dpr}px; height: ${grid.height / dpr}px`;
    const paint = grid.getContext("2d"), middle = big + canvas.clientWidth / 2; // 主線通過畫面正中間，跟 ui.css 一樣
    for (const [step, ink] of [[cell, borderTopColor], [big, color]]) {
      paint.fillStyle = ink;
      for (let x = middle % step; x < width; x += step) paint.fillRect(Math.round(x * dpr), 0, dpr, grid.height);
      for (let y = 0; y < height; y += step) paint.fillRect(0, Math.round(y * dpr), grid.width, dpr);
    }
  }
  const x = ((pan % big) + big) % big, y = (down % big - big) % big;
  grid.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  if (lines) copyStrip(lines, grid, x - big, y, dpr);
}

// 流星：一次一顆，有些直接飛過去，有些撞到東西炸成方塊，大顆的會在內容上砸出一個坑。位置、大小、快慢都隨機，不用重畫星空
const space = document.createElement("i"); // 流星和碎片都放這裡，超出網頁就切掉，不然手機會被撐寬、整頁能左右拖
space.className = "space";
space.setAttribute("aria-hidden", "true");
canvas.after(space);
const meteor = document.createElement("i");
meteor.className = "meteor";
meteor.style.setProperty("--trail", `url("data:image/svg+xml,${encodeURIComponent( // 樓梯狀的方塊，左下是頭，往右上越來越淡
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12" shape-rendering="crispEdges">${Array.from({ length: 12 }, (_, i) =>
    `<path opacity="${((1 - i / 12) ** 1.5).toFixed(2)}" d="M${i * 2} ${11 - i}h2v1h-2z"/>`).join("")}</svg>`)}")`);
space.append(meteor);
const between = (a, b) => a + Math.random() * (b - a);
function fall() {
  setTimeout(fall, between(6000, 14000)); // 隔多久一顆
  if (still.matches || document.hidden || getComputedStyle(canvas).display === "none") return;
  const kind = Math.random(); // 一半直接飛過去，四分之一撞到爆炸，四分之一是會砸出坑的大顆
  drop(kind < 0.5 || calm ? "pass" : kind < 0.75 ? "hit" : "big");
}
let broken = false, lastHit; // 正在修復、上次撞到的東西
function drop(kind) {
  if (broken) return;
  if (document.querySelector(".nav.shown")) kind = "pass"; // 選單打開時只飛過去，不砸東西
  // class="target" 的東西（例如 3D 模型）自己決定要被砸哪裡：el.aim() 傳回一個函式，隨時問得到那一點在畫面上的位置
  const big = kind === "big", visible = kind === "pass" ? [] : [...document.querySelectorAll(".paper, .btn:not(form *), .hero .icon, .hero h1, .hero p, .links a, .target")]
    .map((el) => {
      if (!el.matches(".target")) return [el, el.getBoundingClientRect()];
      const at = el.aim?.(), [x, y] = at?.() ?? [-99, -99];
      return [el, { left: x - 13, right: x + 13, top: y - 1, bottom: y + 1 }, at];
    })
    .filter(([, r]) => r.left < innerWidth - 40 && r.right > 40 && r.top < innerHeight * 0.9 && (big ? r.bottom : r.top) > 40);
  const others = visible.filter(([el]) => el !== lastHit), pick = others.length ? others : visible; // 不連續撞同一個，除非畫面上只剩它
  const [el, hit, at] = pick[Math.floor(Math.random() * pick.length)] ?? []; // 沒東西可以撞就飛過去
  if (hit) lastHit = el;
  const moved = hit && follow(el, at);
  const block = big ? 10 : Math.round(between(2, 5)), far = innerHeight * between(0.25, 0.45);
  // 終點：大顆落在內容裡任何一點，小顆撞在上緣。用整頁的座標，飛到一半滑動也撞得準
  const x = scrollX + (hit ? between(Math.max(hit.left, 0) + 12, Math.min(hit.right, innerWidth) - 12) : innerWidth * between(0.4, 1.1) - 2 * far);
  const y = scrollY + (hit ? (big ? between(Math.max(hit.top, 20), Math.min(hit.bottom, innerHeight - 20)) : hit.top) : innerHeight * between(0, 0.5) + far);
  meteor.style.cssText += `width: ${block * 24}px; left: ${x}px; top: ${y - block * 12}px; translate: none`;
  const flight = meteor.animate({ transform: [`translate(${2 * far}px, ${-far}px)`, "none"], opacity: hit ? [0, 1, 1] : [0, 1, 1, 0] }, between(800, 1400));
  if (!hit) return;
  flight.onfinish = () => {
    const [dx, dy] = moved();
    meteor.animate({ opacity: [1, 0] }, 160);
    explode(x + dx, y + dy, big ? 6 : block);
    if (big) smash(x + dx, y + dy, el, at);
  };
  requestAnimationFrame(function chase() {
    if (flight.playState !== "running") return;
    meteor.style.translate = moved().map((d) => d + "px").join(" ");
    requestAnimationFrame(chase);
  });
}
// 目標在整頁裡移動了多少：釘在畫面上的卡片、左右滑的清單，滑動時流星和坑要跟著它
function follow(el, at = () => { const r = el.getBoundingClientRect(); return [r.left, r.top]; }) {
  const page = () => { const [x, y] = at(); return [x + scrollX, y + scrollY]; };
  const [left, top] = page();
  return () => { const [x, y] = page(); return [x - left, y - top]; };
}
// 放一個方塊，x、y 是整頁的座標
function cube(x, y, size, name, ink = "") {
  const cube = document.createElement("i");
  cube.className = name;
  cube.style.cssText = `width: ${size}px; left: ${x}px; top: ${y}px; ${ink}`;
  space.append(cube);
  return cube;
}
// 一塊碎片：往上半圈隨便一個方向噴，再被重力拉下來
function toss(x, y, size, name, ink, force = 1) {
  const spark = cube(x - size / 2, y - size, size, name, ink);
  const angle = Math.PI * between(0.05, 0.95), speed = between(90, 330) * force, life = between(0.5, 0.9);
  const side = Math.cos(angle) * speed, up = Math.sin(angle) * speed;
  const path = Array.from({ length: 11 }, (_, n) => {
    const t = life * n / 10;
    return `translate(${side * t}px, ${-up * t + 350 * t * t}px)`;
  });
  spark.animate({ transform: path, opacity: [1, 1, 0] }, life * 1000).onfinish = () => spark.remove();
}
function explode(x, y, block) {
  for (let i = 0; i < 24; i++) toss(x, y, block * between(0.8, 2.2), "spark");
}
// 砸坑：撞到的地方附近的內容切成 8px 的方塊碎掉，再從外圍一塊一塊補回來。只挖洞，網頁本身沒有動到
function smash(x, y, target, at) {
  broken = true;
  const moved = follow(target, at), style = getComputedStyle(target);
  const ink = `--tint: ${style.getPropertyValue("--tint")}; --card: ${style.getPropertyValue("--card")}`; // 碎塊跟被砸的東西同色
  const size = 8, deep = between(55, 100), cols = Math.ceil(innerWidth / size), rows = Math.ceil(innerHeight / size), grid = [];
  const parts = [...document.body.children].filter((el) => !el.matches("canvas, i, script, style, form, dialog") && (el === target || !el.matches(".target"))).map((el) => ({ el, last: "" }));
  // 有內容的格子：紙、按鈕、圖片，還有直接包著文字的元素
  for (const part of parts) for (const el of [part.el, ...part.el.querySelectorAll("*")]) {
    if (!el.matches(".paper, .btn, img, .target") && ![...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) continue;
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    part.breaks = true;
    for (let row = Math.max(0, Math.floor((r.top - 8) / size)); row < Math.min(rows, (r.bottom + 8) / size); row++)
      for (let col = Math.max(0, Math.floor((r.left - 8) / size)); col < Math.min(cols, (r.right + 8) / size); col++) grid[row * cols + col] ??= {};
  }
  const left = scrollX, top = scrollY, cells = [];
  grid.forEach((cell, i) => {
    cell.x = left + i % cols * size;
    cell.y = top + Math.floor(i / cols) * size;
    cell.far = Math.hypot(cell.x + size / 2 - x, cell.y + size / 2 - y) / deep + between(-0.1, 0.1); // 加一點亂數，邊緣才不會太圓
    if (cell.far < 1) cells.push(cell);
  });
  const wait = between(700, 4000), mend = between(700, 3000); // 破多久才開始修、修多久，每個坑都不一樣（毫秒）
  for (const cell of cells) {
    cell.gone = 100 * cell.far;
    cell.back = wait + mend * (1 - cell.far) + between(0, 250);
    cell.flies = Math.random() < 140 / cells.length; // 只有一部分真的飛出來，太多手機會卡
  }
  const start = performance.now(), FLY = 380;
  requestAnimationFrame(function frame() {
    const t = performance.now() - start, [dx, dy] = moved();
    for (const cell of cells) if (cell.flies) {
      if (!cell.tossed && t >= cell.gone) { cell.tossed = true; toss(cell.x + dx + size / 2, cell.y + dy + size, size, "spark piece", ink); }
      if (!cell.returned && t >= cell.back - FLY) {
        cell.returned = true;
        const piece = cube(cell.x + dx, cell.y + dy, size, "spark piece", ink);
        piece.animate({ transform: [`translate(${between(-90, 90)}px, ${between(-160, -40)}px)`, "none"], opacity: [0, 1, 1] }, { duration: FLY, easing: "ease-in" }).onfinish = () =>
          piece.animate({ opacity: [1, 0] }, 250).onfinish = () => piece.remove();
      }
    }
    const open = (cell) => cell && t >= cell.gone && t < cell.back, runs = []; // 同一排連在一起的洞合成一條，比較省
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      if (!open(grid[row * cols + col])) continue;
      const from = col;
      while (col + 1 < cols && open(grid[row * cols + col + 1])) col++;
      runs.push([from * size, row * size, (col - from + 1) * size]);
    }
    for (const part of parts) if (part.breaks) {
      const box = part.el.getBoundingClientRect(), left0 = left + dx - box.left - scrollX, top0 = top + dy - box.top - scrollY;
      const path = runs.length && !part.el.matches(".shown") && `path(evenodd, "M-9999 -9999H99999V999999H-9999Z${
        runs.map(([l, t, w]) => `M${l + left0} ${t + top0}h${w}v${size}h${-w}z`).join("")}")` || "";
      if (path !== part.last) part.el.style.clipPath = part.last = path;
    }
    if (t < wait + mend * 1.1 + 300) requestAnimationFrame(frame); // 1.1：far 有加亂數，最小是 -0.1
    else broken = false;
  });
}
// class="boom" 的按鈕：關掉後流星只會飛過去，不炸東西。平常是關的，打開過會記住；打開時馬上來一顆大的
const boom = document.querySelector(".boom");
let calm = !!boom; // 沒有按鈕的網站一直是開的
try { if (localStorage.boom === "on") calm = false; } catch {} // 有些無痕模式不能存
boom?.setAttribute("aria-pressed", !calm);
boom?.addEventListener("click", () => {
  calm = !calm;
  boom.setAttribute("aria-pressed", !calm);
  try { calm ? localStorage.removeItem("boom") : localStorage.boom = "on"; } catch {}
  if (!calm) drop("big");
});
setTimeout(fall, 3000);

const TINTS = [[0.4, 1, 0.85], [0.25, 0.7, 1], [0.65, 0.45, 1]]; // 主色混一點青、藍、紫
// 左右滑的清單：滑多少，背景就跟著移 20%
for (const list of document.querySelectorAll(".photos:not(.cover)")) {
  const side = Math.random() < 0.5 ? 1 : -1; // 一張往左歪、一張往右歪，角度和高低隨機
  [...list.children].forEach((photo, i) => {
    photo.style.setProperty("--lean", `${(i % 2 ? side : -side) * (1 + Math.random() * 3)}deg`);
    photo.style.setProperty("--drop", `${Math.random() * 12 - 6}px`);
  });
}
// 頁首的主圖：看到時才從小方塊拼起來，由下往上，跟砸壞後的修復一樣一格一格補
const cover = document.querySelector(".cover"), picture = cover?.querySelector("img");
for (const n of cover ? [1, 2] : []) { // 兩段膠帶：長度、歪的角度、鋸齒的大小和深淺每次都不一樣
  const tear = (side) => {
    const edge = [];
    for (let y = 0, out = Math.random() < 0.5; y < 24; y += between(2, 5), out = !out) edge.push([out ? between(0, 1.5) : between(2.5, 7), y]);
    edge.push([between(0, 5), 24]);
    return edge.map(([x, y]) => `${side ? `calc(100% - ${x}px)` : `${x}px`} ${y}px`);
  };
  cover.style.setProperty(`--long-${n}`, `${between(52, 108)}px`);
  cover.style.setProperty(`--tilt-${n}`, `${between(-7, 7)}deg`);
  cover.style.setProperty(`--torn-${n}`, `polygon(${[...tear(1), ...tear(0).reverse()].join()})`);
}
if (picture && !still.matches) {
  const N = 15, GROW = 180, cells = Array.from({ length: N * N }, (_, i) => ({ col: i % N, row: Math.floor(i / N), at: (1 - Math.floor(i / N) / N) * 700 + between(0, 350) }));
  cover.classList.add("building");
  picture.style.clipPath = "inset(50%)";
  new IntersectionObserver(async (entries, observer) => {
    if (!entries.at(-1).isIntersecting) return;
    observer.disconnect();
    await picture.decode().catch(() => {}); // 圖還沒載完就先等；壞掉的圖也要放出來
    const start = performance.now();
    requestAnimationFrame(function frame(now) {
      const t = now - start, w = picture.offsetWidth / N, h = picture.offsetHeight / N;
      const path = cells.filter((cell) => t > cell.at).map(({ col, row, at }) => {
        const grown = Math.min((t - at) / GROW, 1), k = 1 - (1 - grown) ** 2, more = grown === 1 ? 0.5 : 0; // 長滿的多半像素，格子之間才沒有縫
        return `M${(col + (1 - k) / 2) * w} ${(row + (1 - k) / 2) * h}h${w * k + more}v${h * k + more}h${-w * k - more}z`;
      }).join("");
      const done = t > 700 + 350 + GROW;
      picture.style.clipPath = done ? "" : path ? `path("${path}")` : "inset(50%)";
      if (done) cover.classList.remove("building");
      else requestAnimationFrame(frame);
    });
  }, { threshold: 0.25 }).observe(cover);
}
// 點照片看整張，再點一下或按 Esc 關掉
const photos = document.querySelectorAll(".photos img");
if (photos.length) {
  const zoom = document.body.appendChild(document.createElement("dialog")), big = zoom.appendChild(new Image());
  zoom.className = "zoom";
  zoom.setAttribute("aria-label", "放大的照片");
  zoom.addEventListener("click", () => { zoom.close(); document.activeElement.blur(); }); // 用點的關掉就不留外框，按 Esc 才留
  zoom.addEventListener("wheel", (event) => event.preventDefault(), { passive: false }); // 後面的網頁不要跟著滑
  for (const photo of photos) {
    photo.tabIndex = 0;
    photo.setAttribute("role", "button");
    photo.setAttribute("aria-label", ["放大照片", photo.alt].filter(Boolean).join("："));
    const open = () => {
      big.src = photo.currentSrc || photo.src;
      big.alt = photo.alt;
      big.style.setProperty("--ratio", photo.naturalWidth / photo.naturalHeight || 1);
      zoom.showModal();
      if (still.matches) return;
      const from = photo.getBoundingClientRect(), to = big.getBoundingClientRect(); // 從原本的位置長大
      const x = from.left + from.width / 2 - to.left - to.width / 2, y = from.top + from.height / 2 - to.top - to.height / 2;
      big.animate({ transform: [`translate(${x}px, ${y}px) scale(${photo.offsetWidth / to.width}) rotate(${photo.style.getPropertyValue("--lean") || "0deg"})`, "none"] }, { duration: 250, easing: "ease-out" });
      zoom.animate({ opacity: [0, 1] }, { duration: 150 });
    };
    photo.addEventListener("click", open);
    photo.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); } });
  }
}
// 電腦：按住就能左右拖，放開時停在最近的那張；手機本來就能滑
function drag(list) {
  let from = null, moved = false, speed = 0, settle;
  list.addEventListener("dragstart", (event) => event.preventDefault()); // 不要變成拖曳圖片或連結
  list.addEventListener("click", (event) => { if (moved) { event.preventDefault(); event.stopPropagation(); } }, true); // 拖完放開不算點
  list.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" || event.button || list.scrollWidth <= list.clientWidth) return;
    from = { x: event.clientX, left: list.scrollLeft, lastX: event.clientX, time: event.timeStamp };
    moved = false;
    speed = 0;
  });
  list.addEventListener("pointermove", (event) => {
    if (!event.buttons) from = null; // 還沒開始拖就在外面放開
    if (!from || (!moved && Math.abs(event.clientX - from.x) < 5)) return;
    if (!moved) {
      moved = true;
      clearTimeout(settle);
      list.setPointerCapture(event.pointerId);
      list.classList.add("dragging");
    }
    speed = (event.clientX - from.lastX) / Math.max(event.timeStamp - from.time, 1); // 每毫秒幾像素
    from.lastX = event.clientX;
    from.time = event.timeStamp;
    list.scrollLeft = from.left + from.x - event.clientX;
  });
  const drop = (event) => {
    if (!from) return;
    const flick = event.timeStamp - from.time < 80 ? speed * 200 : 0; // 甩一下會多滑一點
    from = null;
    if (!moved) return;
    setTimeout(() => { moved = false; });
    const edge = list.getBoundingClientRect().left + parseFloat(getComputedStyle(list).scrollPaddingLeft);
    const gaps = [...list.children].map((item) => item.getBoundingClientRect().left - edge);
    const gap = gaps.reduce((best, now) => Math.abs(now + flick) < Math.abs(best + flick) ? now : best);
    list.scrollBy({ left: gap, behavior: still.matches ? "auto" : "smooth" });
    settle = setTimeout(() => list.classList.remove("dragging"), 600); // 等滑完再讓瀏覽器自己對齊，不然會跳一下
  };
  list.addEventListener("pointerup", drop);
  list.addEventListener("pointercancel", drop);
}
const slides = [...document.querySelectorAll(".slides, .photos")];
let panned; // 清單左右滑了多少。不寫進 <body> 的 --pan：每寫一次整頁樣式都要重算，手機會卡
const slide = () => { panned = -drift * slides.reduce((sum, list) => sum + list.scrollLeft, 0); };
if (slides.length) slide();
// 清單邊緣的咬痕：一格 8px，回傳每種深度（0 = 沒咬）每一排留下來的 [第幾格, 幾格]。
// 用 clip-path 只換形狀；以前用遮罩圖，每換一次深度整排照片都要重畫，Safari 會卡
const ROWS = 32, DEEP = 12;
function bites() {
  const teeth = Array.from({ length: ROWS / 4 }, (_, i) => i % 2 ? between(0, 0.45) : between(0.55, 1)); // 每 4 排一個深淺，中間順順接起來，才會是一塊一塊的缺口
  const crumbs = Array.from({ length: ROWS }, (_, row) => {
    const i = row >> 2, t = row % 4 / 4;
    return { reach: Math.min(0.1 + 0.8 * (teeth[i] * (1 - t) + teeth[(i + 1) % teeth.length] * t) + between(0, 0.2), 1), cells: Array.from({ length: DEEP }, Math.random) };
  });
  return Array.from({ length: DEEP + 1 }, (_, deep) => crumbs.map(({ reach, cells }) => {
    const runs = [], front = deep * reach;
    cells.forEach((crumb, col) => { // 咬痕前面先蛀幾個洞，後面留幾塊還沒吞掉的
      if (col < front ? !(col > front * 0.4 && crumb < 0.08) : col < deep && crumb > 0.8) return;
      if (runs.length && runs.at(-1)[0] + runs.at(-1)[1] === col) runs.at(-1)[1]++;
      else runs.push([col, 1]);
    });
    return runs;
  }));
}
for (const list of document.querySelectorAll(".slides, .photos:not(.cover)")) {
  if (list.matches(".photos")) list.classList.add("pixel"); // 照片預設就有吞吃，網頁裡不用標
  const count = list.previousElementSibling?.querySelector(".count");
  let gap = 0, last = list.scrollLeft, hunger = 0, way = 1, eating = false, spat = 0, gulped = 0, bitten = "", wide = 0, tall = 0; // hunger：因為在滑而多咬幾格；way：1 是卡片往左走
  const teeth = [bites(), bites()], SEAM = 0.5; // 多蓋半像素，格子之間才沒有縫
  // 停下來時咬痕要留著：空隙太窄會看不到，所以至少咬左邊 3 格、右邊 4 格；手機照片小，咬少一點
  const stay = () => innerWidth > 480 ? [Math.max(gap, 3), Math.max(gap, 4)] : [gap, 2];
  const bite = () => {
    const chew = Math.sin(list.scrollLeft / 18) * Math.min(hunger, 1), rest = [list.scrollLeft, list.scrollWidth - list.clientWidth - list.scrollLeft];
    const deeps = stay().map((least, right) => {
      const more = (right ? way < 0 : way > 0) ? hunger + chew : hunger * 0.3; // 卡片往哪邊走，就被哪邊吞
      return Math.round(Math.min(Math.max(gap + more, least), DEEP - 1, Math.max(rest[right], 0) / 8)); // 滑到底的那一邊不咬
    });
    const now = [...deeps, wide, tall].join();
    if (now === bitten) return deeps; // 沒變就別寫
    bitten = now;
    const side = DEEP * 8;
    let path = `M${side - SEAM} 0H${wide - side + SEAM}V${tall}H${side - SEAM}z`;
    for (let y = 0, row = 0; y < tall; y += 8, row = (row + 1) % ROWS) deeps.forEach((deep, right) => {
      for (const [col, many] of teeth[right][deep][row]) path += `M${right ? wide - (col + many) * 8 : col * 8} ${y}h${many * 8}v${8 + SEAM}h${-many * 8}z`;
    });
    list.style.setProperty("--bite", `path("${path}")`);
    return deeps;
  };
  // 咬一口：噴出碎屑，偶爾有一塊被吸進邊緣
  const swallow = (deep) => {
    const box = list.getBoundingClientRect(), x = way > 0 ? box.left + deep * 8 : box.right - deep * 8 - 8, y = between(box.top, box.bottom - 12);
    if (!document.elementFromPoint(x, y)?.closest(".slides > li, .photos > img")) return; // 那裡剛好沒有卡片，或被導覽列蓋住
    for (let i = 0; i < 2; i++) toss(x + scrollX, y + scrollY, between(4, 8), "spark piece", "", 0.6);
    if (performance.now() - gulped < (innerWidth > 480 ? 160 : 320)) return;
    gulped = performance.now();
    const piece = cube(x + scrollX, y + scrollY, between(5, 10), "spark piece");
    piece.animate({ transform: ["none", `translate(${-way * (deep * 8 + 20)}px, ${between(-24, 24)}px) rotate(${-way * 90}deg) scale(0.4)`] }, { duration: between(250, 450), easing: "ease-in" }).onfinish = () => piece.remove();
  };
  const eat = () => {
    const deep = bite()[way > 0 ? 0 : 1], now = performance.now();
    if (hunger > 1.5 && deep > 1 && now - spat > (innerWidth > 480 ? 60 : 90)) { spat = now; swallow(deep); }
    hunger *= 0.92; // 沒再滑就慢慢吐回去
    if (hunger < 0.3) { hunger = 0; eating = false; bite(); } else requestAnimationFrame(eat);
  };
  const edges = () => {
    if (list.matches(".pixel")) {
      const step = list.scrollLeft - last;
      last = list.scrollLeft;
      if (step && !still.matches) { way = Math.sign(step); hunger = Math.max(hunger, Math.min(Math.abs(step) / 4, innerWidth > 480 ? 3.5 : 2)); }
      if (!eating) { if (hunger) { eating = true; requestAnimationFrame(eat); } else bite(); }
    }
    if (count && list.matches(".fit")) {
      const box = list.getBoundingClientRect(), seen = [...list.children].flatMap((item, i) => {
        const r = item.getBoundingClientRect(), middle = r.left + r.width / 2;
        return middle > box.left && middle < box.right ? [i + 1] : [];
      });
      count.textContent = `${[...new Set([seen[0], seen.at(-1)])].join("–")} / ${list.children.length}`;
    }
  };
  const size = () => {
    gap = Math.min(Math.floor(parseFloat(getComputedStyle(list).scrollPaddingLeft) / 8), 8) - list.matches(".photos"); // 照片是歪的，角會凸出去一點，少咬一格
    wide = list.offsetWidth;
    tall = list.offsetHeight;
    edges();
  };
  list.addEventListener("scroll", edges, { passive: true });
  new ResizeObserver(size).observe(list); // 一開始也會跑一次
}
for (const list of slides) {
  list.addEventListener("scroll", slide, { passive: true });
  drag(list);
}

// 慣性：背景不直接跳到該在的位置，每一格只追一部分，所以起步慢一點，停手後會再滑一小段
const GLIDE = 350; // 毫秒，越大滑越久
let last = -1000, seen = "", at, before = 0; // at：背景現在的 [左右, 上下]
function draw(now) {
  requestAnimationFrame(draw);
  const goal = panned ?? parseFloat(document.body.style.getPropertyValue("--pan")), panning = !still.matches && !isNaN(goal);
  const tilt = parseFloat(document.body.style.getPropertyValue("--tilt")) || 0; // 往下滑幾像素，要跟 --pan 一起用
  const follow = 1 - Math.exp((before - now) / GLIDE), to = [goal, tilt - scrollY * drift];
  before = now;
  at = panning && at ? at.map((x, i) => Math.abs(to[i] - x) < 0.05 ? to[i] : x + (to[i] - x) * follow) : panning ? to : undefined;
  // 一秒約 30 張就夠順，手機比較省電；左右滑的時候要每一格都畫，不然會跟格子不同步、一頓一頓
  const place = panning ? [...at, tilt].join() : "";
  if ((place === seen && now - last < 30) || gl.isContextLost()) return;
  const style = getComputedStyle(canvas);
  if (style.display === "none") return;
  last = now;
  seen = place;

  if (panning) moveGrid(...at);

  const scale = panning && innerWidth <= 480 ? Math.max(1, devicePixelRatio / 2) : Math.min(devicePixelRatio, 2); // 手機每一格都畫的時候解析度減半；電腦不減，不然慢慢滑時星星會一格一格跳
  const width = Math.round(canvas.clientWidth * scale), height = Math.round(canvas.clientHeight * scale);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
    gl.viewport(0, 0, width, height);
  }

  const accent = style.color.match(/[\d.]+/g).slice(0, 3).map(Number);
  const peak = Math.max(...accent, 1);
  const time = still.matches ? 0 : now / 1000;
  const layers = [], colors = [];
  for (let n = 1; n <= LAYERS; n++) {
    const angle = (((n * n * 4321 + n * 9) * 2) % 360) * Math.PI / 180;
    const forward = ((2 + n / 1.5) * time * 0.000625) % 1; // 走完一張圖就回到 0，剛好接上
    layers.push(Math.cos(angle), Math.sin(angle), 4.5 - n / 4, forward);
    const light = 0.07 + 0.5 * (n / LAYERS) ** 2; // 越大越近的越亮
    accent.forEach((value, i) => colors.push((0.65 * (value + 1) / (peak + 1) + 0.35 * TINTS[n % 3][i]) * light));
  }
  gl.uniform2f(uniforms.screen, 1280 * scale, 720 * scale);
  gl.uniform2f(uniforms.pan, panning ? at[0] * 0.5 / 1280 : 0, panning ? -tilt * 0.5 / 720 : 0); // 星星比較遠，只滑格子的一半
  gl.uniform4fv(uniforms.layer, layers);
  gl.uniform3fv(uniforms.color, colors);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (sky) copyStrip(sky, canvas, 0, 0, scale);
}

if (gl) {
  setup();
  canvas.addEventListener("webglcontextlost", (event) => event.preventDefault());
  canvas.addEventListener("webglcontextrestored", setup);
  requestAnimationFrame(draw);
}
