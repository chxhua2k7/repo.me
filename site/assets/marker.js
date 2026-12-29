// 標題和連結底下的螢光筆：每次打開網頁都隨機畫，每一筆也不一樣。只畫形狀，顏色由 ui.css 的 --mark 給。
// 沒有這個檔時，標題和連結就沒有底色。
// 用函式包住，不能只用 { }：舊版 Safari（iOS 17.0 試過會壞）在 { } 裡的函式會讀不到外面的 const
(() => {
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const between = (a, b) => a + Math.random() * (b - a);
  const shuffle = (list) => list.map((item) => [Math.random(), item]).sort((a, b) => a[0] - b[0]).map((pair) => pair[1]);

  // 起筆、收筆的形狀：上、中、下各往內縮多少。連續六筆不重複
  const ENDS = [[14, 7, 0], [0, 4, 11], [10, 0, 7], [2, 0, 3], [5, 1, 14], [16, 3, 2]];

  // 上緣或下緣：段數、起伏、歪的方向每筆都不同
  function edge(from, to, y) {
    const count = Math.ceil(between(1, 5)), tilt = between(-4, 4), wobble = between(1, 4);
    return Array.from({ length: count + 1 }, (_, i) => {
      const t = i / count, shift = i && i < count ? between(-0.3, 0.3) / count : 0;
      return [from + (to - from) * (t + shift), y + tilt * (t - 0.5) * 2 + between(-wobble, wobble)];
    });
  }
  // 用曲線把點順順接起來，頭尾兩點一定會經過
  const smooth = (p) => p.slice(1, -1).map(([x, y], i) => {
    const [nx, ny] = p[i + 2], last = i === p.length - 3;
    return `Q${x} ${y} ${last ? nx : (x + nx) / 2} ${last ? ny : (y + ny) / 2}`;
  }).join("") || `L${p[1]}`;

  // 一行高 100。平塗，收筆的地方筆停過、墨水比較多，所以比較深。傳回 [整筆, 停筆的地方]
  function stroke(width, i, start, end) {
    const y = i * 100, thick = between(8, 16), left = between(9, 15), right = width - between(9, 15);
    const top = edge(left + start[0], right - end[0], y + 16), bottom = edge(right - end[2], left + start[2], y + 84);
    const [tx, ty] = top[top.length - 1], [bx, by] = bottom[0], tip = between(16, 36);
    const stop = `Q${right - end[1] + 3} ${y + between(35, 65)} ${bx} ${by}`; // 收筆的邊，兩塊共用才會貼齊
    const shape = (d) => `<path stroke="#000" stroke-width="${thick}" stroke-linejoin="round" d="${d}Z"/>`;
    const body = `M${top[0]}${smooth(top)}${stop}${smooth(bottom)}Q${left + start[1] - 3} ${y + between(35, 65)} ${top[0]}`;
    const nib = `M${tx - tip} ${ty}L${tx} ${ty}${stop}L${bx - tip} ${by}Q${right - end[1] + 3 - tip} ${y + 50} ${tx - tip} ${ty}`;
    return [`<g opacity=".75">${shape(body)}</g>`, `<g opacity=".9">${shape(nib)}</g>`];
  }

  const starts = shuffle(ENDS), ends = shuffle(ENDS);
  let count = 0;
  const picture = (paths, width, top, height) => `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 ${top} ${width} ${height}" preserveAspectRatio="none">${paths}</svg>`)}")`;
  // widths 是每一行的長度，以行高 100 來算
  const strokesFor = (widths) => widths.map((w, i) => stroke(w, i, starts[count % starts.length], ends[count++ % ends.length]));

  // 標題：整筆畫在 ::before，每行停筆的地方各放一個 <i>，才能一個一個出現
  function paintTitle(title, widths) {
    const strokes = strokesFor(widths), width = Math.max(...widths), n = widths.length;
    title.style.setProperty("--marker", picture(strokes.map((s) => s[0]).join(""), width, 0, n * 100));
    for (const old of title.querySelectorAll("i.stop")) old.remove();
    return strokes.map((s, line) => {
      const stop = document.createElement("i");
      stop.className = "stop";
      stop.style.cssText = `top: ${100 * line / n}%; height: ${100 / n}%`;
      stop.style.setProperty("--marker", picture(s[1], width, line * 100, 100));
      title.append(stop);
      return stop;
    });
  }

  // 打開網頁時畫出來（毫秒）：每行從左刷到右，快到底時慢下來，一到底就留下深色那塊，再換下一行
  function sweep(title, widths, stops) {
    const GO = 1100, LIFT = 770, FADE = 160, NEXT = 920, STEPS = 90, DELAY = 150, n = widths.length;
    const style = getComputedStyle(title), em = parseFloat(style.lineHeight) / parseFloat(style.fontSize) / 100; // widths 換成 em；不能用 %，標題的框比字寬
    const duration = NEXT * (n - 1) + GO;
    const spring = p => 1 - (1 + 7 * p) * Math.exp(-7 * p); // 跟動態島一樣的彈簧：一下就出去，快到底時慢慢貼上去
    const frames = Array.from({ length: STEPS + 1 }, (_, step) => {
      const edge = widths.flatMap((w, line) => {
        const p = spring(Math.min(Math.max((step / STEPS * duration - NEXT * line) / GO, 0), 1)) / spring(1);
        return [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1].map(y => { // 筆頭的邊：微斜、有弧度。終點剛好蓋到行尾，再遠的話減速會看不到
          const nib = 0.18 * (1 - (2 * y - 1) ** 4) - 0.16 * y;
          return `${((w * em + 0.31) * p - 0.15 + nib).toFixed(3)}em ${(100 * (line + y) / n).toFixed(2)}%`;
        });
      });
      return { clipPath: `polygon(-1em 0%, ${edge.join(", ")}, -1em 100%)` };
    });
    title.animate(frames, { duration, delay: DELAY, fill: "backwards", pseudoElement: "::before" });
    stops.forEach((stop, line) => stop.animate({ opacity: [0, 1] }, { duration: FADE, delay: DELAY + NEXT * line + LIFT, easing: "ease-out", fill: "backwards" }));
  }

  const title = document.querySelector(".hero h1");
  if (title) {
    let drawn = "";
    // 標題換行或字變大時重畫；每行只畫到那一行的字尾
    new ResizeObserver(() => {
      const box = title.getBoundingClientRect(), unit = parseFloat(getComputedStyle(title).lineHeight) / 100;
      const text = document.createRange(), widths = [];
      text.selectNodeContents(title);
      const stop = title.querySelector("i.stop");
      if (stop) text.setEndBefore(stop); // 只量字，不量下面加進去的 <i>
      for (const r of text.getClientRects()) {
        const line = Math.floor(((r.top + r.bottom) / 2 - box.top) / unit / 100);
        widths[line] = Math.max(widths[line] || 0, Math.round((r.right - box.left) / unit) + 23); // 23 = 右邊也留 0.3em
      }
      if (!widths.length || drawn === widths.join()) return; // 斷行沒變就留著原本的筆跡
      const first = !drawn, stops = paintTitle(title, widths);
      drawn = widths.join();
      if (first && !still.matches) sweep(title, widths, stops);
    }).observe(title);
  }
  for (const link of document.querySelectorAll(".links b")) {
    const em = parseFloat(getComputedStyle(link).fontSize);
    // 收在漢堡選單裡時量不到寬度，用字數估
    const width = 100 * ((link.offsetWidth || link.textContent.length * em) + 0.4 * em) / (0.5 * em);
    link.style.setProperty("--marker", picture(strokesFor([width])[0].join(""), width, 0, 100));
  }

  // 點連結時塗滿，等彈簧跑完再收回去
  addEventListener("click", (event) => {
    const link = event.target.closest(".links a");
    if (!link) return;
    link.classList.add("hit");
    setTimeout(() => link.classList.remove("hit"), 600);
  });

  // 導覽列：筆跡跟著目前那一段；大標題滑出畫面後加上 away
  const nav = document.querySelector(".nav");
  if (nav) {
    const stops = [...nav.querySelectorAll('.links a[href^="#"]')].map((link) => [link, document.getElementById(link.hash.slice(1))]).filter((pair) => pair[1]);
    let picked = stops.find(([link]) => link.hash === location.hash)?.[0]; // 剛點的那一段，自己動手滑之前都算它
    const follow = () => {
      nav.classList.toggle("away", !(title?.getBoundingClientRect().bottom > nav.offsetHeight));
      const end = document.documentElement.scrollHeight - innerHeight;
      // 那一段的開頭到畫面上面四分之一時就算到了
      const starts = stops.map(([, part]) => part.getBoundingClientRect().top + scrollY - innerHeight / 4);
      const far = starts.filter((y) => y > end).length, near = starts.length - far, from = Math.max(starts[near - 1] ?? 0, 0);
      let now = [], at; // 左右並排的兩段一樣高，就兩個都算
      stops.forEach(([link], i) => {
        // 太靠近頁尾、滑不到的那幾段，平均分配剩下的距離，滑到底一定是最後一段
        const start = i < near ? starts[i] : from + (end - from) * (i - near + 1) / far;
        if (scrollY > 0 && scrollY >= start - 1) { now = start === at ? [...now, link] : [link]; at = start; }
      });
      if (picked) now = [picked];
      for (const [link] of stops) now.includes(link) ? link.setAttribute("aria-current", "location") : link.removeAttribute("aria-current");
    };
    for (const type of ["wheel", "touchmove", "keydown", "pointerdown"]) addEventListener(type, () => { picked = null; }, { passive: true });
    nav.addEventListener("click", (event) => { picked = stops.find(([link]) => link.contains(event.target))?.[0]; follow(); });
    addEventListener("scroll", follow, { passive: true });
    addEventListener("resize", follow);
    follow();

    const burger = nav.querySelector(".burger");
    if (burger) {
      const menu = nav.querySelector(".links");
      const open = (yes) => {
        nav.classList.toggle("shown", yes || (!still.matches && nav.matches(".shown"))); // 關閉時先留著，動畫跑完才拿掉
        nav.classList.toggle("open", yes);
        burger.setAttribute("aria-expanded", yes);
        document.querySelector("main").inert = yes; // 被蓋住的內容不要用 Tab 跑進去
        menu.style.touchAction = yes && menu.scrollHeight <= menu.clientHeight ? "none" : ""; // 選單自己不用滑時，也不要滑到後面的網頁
        if (!yes) return;
        [...menu.children].forEach((link, i) => link.style.animationDelay = Math.min(i, 9) * 40 + "ms");
      };
      // 一排擺不下就收進漢堡；手機一定收
      const phone = matchMedia("(max-width: 480px)");
      let fitted;
      const fit = () => {
        const now = document.documentElement.clientWidth + "/" + menu.children.length;
        if (fitted === now) return; // 手機的網址列收起來也算 resize，寬度沒變就不用管
        fitted = now;
        open(false);
        nav.classList.remove("small", "shown"); // 先攤開來量
        const need = [...nav.querySelectorAll(":scope > :is(.home, .links, .boom, .theme)")].reduce((sum, el) => sum + el.offsetWidth, 32 + 24 + 12); // 兩邊留白、名稱和連結的間隔、按鈕的間隔
        nav.classList.toggle("small", phone.matches || need > nav.clientWidth);
      };
      nav.addEventListener("animationend", (event) => { if (event.target === menu && !nav.matches(".open")) nav.classList.remove("shown"); });
      nav.addEventListener("wheel", (event) => { // 滑鼠滾輪也不要捲到後面的網頁
        if (nav.matches(".open") && !(menu.contains(event.target) && menu.scrollHeight > menu.clientHeight)) event.preventDefault();
      }, { passive: false });
      addEventListener("resize", fit);
      fit();
      nav.addEventListener("click", (event) => {
        if (burger.contains(event.target)) open(!nav.classList.contains("open"));
        else if (event.target.closest("a")) open(false);
      });
      addEventListener("pointerdown", (event) => { if (!nav.contains(event.target)) open(false); }); // 點旁邊、開始滑動都會收起來
      addEventListener("keydown", (event) => { if (event.key === "Escape" && nav.classList.contains("open")) { open(false); burger.focus(); } });
    }
  }
})();

// 程式碼（class="paper code"）：右上角的複製按鈕，和簡單的語法上色，顏色由 ui.css 給
// shortcut: 不分語言、只認常見的寫法，遇到特別的語法可能上錯色；真的需要再換 highlight.js
(() => {
  const WORDS = new Set(`abstract as async await bool break case catch char class const continue def default del delete do done double echo elif else enum except export extends false fi final finally float fn for foreach from func function global if impl implements import in int interface is lambda let long match mut namespace new nil None not null or and override package pass private protected public pub raise readonly record return self static string struct super switch template then this throw True False true try type typeof undefined use using val var virtual void while with yield`.split(" "));
  // 照順序：網址（裡面的 // 不是註解）、註解、字串、數字、單字
  const TOKEN = /(\w+:\/\/[^\s"'`<>]+)|(\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|\/\/.*|(?:^|\s)#(?=[\s!]).*)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`)|(\b\d[\w.]*)|([A-Za-z_$][\w$]*)/gm;
  for (const block of document.querySelectorAll(".code")) {
    const code = block.querySelector("pre code");
    if (!code) continue;
    const text = code.textContent;
    if (!code.children.length) { // 自己標過顏色的就不動
      const parts = [];
      let at = 0;
      for (const match of text.matchAll(TOKEN)) {
        const [all, , comment, string, number, word] = match;
        const kind = comment ? "note" : string ? "string" : number ? "number" : WORDS.has(word) ? "word" : "";
        if (!kind) continue;
        const span = document.createElement("span");
        span.className = kind;
        span.textContent = all;
        parts.push(text.slice(at, match.index), span);
        at = match.index + all.length;
      }
      code.replaceChildren(...parts, text.slice(at));
    }
    if (!navigator.clipboard) continue; // 不是 https 的網頁不能複製
    const button = document.createElement("button");
    let timer;
    button.type = "button";
    button.textContent = "複製";
    button.setAttribute("aria-live", "polite");
    button.addEventListener("click", async () => {
      button.textContent = await navigator.clipboard.writeText(text).then(() => "已複製", () => "複製失敗");
      clearTimeout(timer);
      timer = setTimeout(() => { button.textContent = "複製"; }, 1500);
    });
    code.parentElement.before(button);
  }
})();
