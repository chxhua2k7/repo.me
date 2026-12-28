// 深淺主題：平常跟系統，按 class="theme" 的按鈕換成另一種並記住；換回跟系統一樣時就不記，繼續跟系統。
// 要放在 <head> 的樣式後面，記住的主題才會在畫面出現前套好，不會閃一下
const DARK = "(prefers-color-scheme: dark)";
let chosenTheme = ""; // "dark"、"light"，空的就是跟系統
const systemTheme = () => matchMedia(DARK).matches ? "dark" : "light";
function currentTheme() { return chosenTheme || systemTheme(); } // 用 function，預覽頁才叫得到
function setTheme(name) {
  chosenTheme = name;
  document.documentElement.style.colorScheme = name;
  // ui.css 的深色都寫在 @media 裡，這裡改寫它的條件，顏色就不用寫兩份
  for (const sheet of document.styleSheets) {
    let rules = [];
    try { rules = sheet.cssRules; } catch {} // 別的網站的樣式讀不到
    for (const { media } of rules) {
      if (media?.mediaText.includes("prefers-color-scheme: dark")) media.mediaText = DARK + ({ dark: ", all", light: " and (max-width: 0px)" }[name] ?? "");
    }
  }
}
try { if (localStorage.theme) setTheme(localStorage.theme); } catch {} // 有些無痕模式不能存

// 換主題的動畫：新主題底色的方塊從按鈕一格一格長滿畫面，換好後再從同一點消失。方塊對齊背景的格子
const WIPE = 420; // 蓋滿、消失各花多少毫秒
function wipe(button, color, swap) {
  const cover = document.createElement("canvas"), paint = cover.getContext("2d");
  cover.className = "wipe";
  document.body.append(cover);
  const wide = cover.width = cover.clientWidth, tall = cover.height = cover.clientHeight, style = getComputedStyle(cover), cell = parseFloat(style.textIndent), drift = style.getPropertyValue("--drift");
  const r = button.getBoundingClientRect(), x0 = r.left + r.width / 2, y0 = r.top + r.height / 2;
  const far = Math.hypot(Math.max(x0, wide - x0), Math.max(y0, tall - y0)), cells = [];
  for (let x = wide / 2 % cell - cell; x < wide; x += cell) for (let y = -(scrollY * drift % cell); y < tall; y += cell) {
    const away = Math.hypot(x + cell / 2 - x0, y + cell / 2 - y0) / far;
    cells.push([x, y, away * 0.6 + Math.random() * 0.2]); // 隨機早一點晚一點，邊緣才會碎碎的
  }
  // 舊的 canvas 看不懂 color()，換成 rgb()
  paint.fillStyle = `rgb(${color.match(/[\d.]+/g).slice(0, 3).map((n) => color.startsWith("color(") ? Math.round(n * 255) : n)})`;
  let start, swapped = false;
  requestAnimationFrame(function step(now) {
    start ??= now;
    const t = (now - start) / WIPE;
    for (const [x, y, at] of cells) {
      const size = Math.min((t - at) / 0.2, 1); // 每一塊從中間長到滿格
      if (size <= 0) continue;
      const left = Math.round(x + cell * (1 - size) / 2), top = Math.round(y + cell * (1 - size) / 2);
      const box = [left, top, Math.round(x + cell * (1 + size) / 2) - left, Math.round(y + cell * (1 + size) / 2) - top];
      swapped ? paint.clearRect(...box) : paint.fillRect(...box);
    }
    if (t >= 1) {
      if (swapped) return cover.remove();
      swapped = true;
      start = undefined; // 換主題可能花一點時間，下一格再開始算
      swap();
    }
    requestAnimationFrame(step);
  });
}

document.addEventListener("click", (event) => {
  const button = event.target.closest(".theme");
  if (!button || document.querySelector(".wipe")) return; // 動畫還沒跑完就不理
  const old = chosenTheme, next = currentTheme() === "dark" ? "light" : "dark", name = next === systemTheme() ? "" : next;
  const swap = () => {
    setTheme(name);
    try { name ? localStorage.theme = name : localStorage.removeItem("theme"); } catch {}
    document.dispatchEvent(new Event("themechange"));
  };
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return swap();
  setTheme(next); // 先換過去問底色是什麼，馬上換回來，畫面上看不到
  const color = getComputedStyle(document.documentElement).backgroundColor;
  setTheme(old);
  wipe(button, color, swap);
});
