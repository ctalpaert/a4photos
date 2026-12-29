// Store screenshots: drives headless Chrome over the DevTools protocol.
// Usage: node shots.mjs <jszip path> <out dir> <width> <height> <dpr> <prefix>
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";

const [jszipPath, outDir, W, H, DPR, prefix] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const JSZip = require(jszipPath);
const width = Number(W), height = Number(H), dpr = Number(DPR);
const PORT = 9333;
const profile = `${outDir}/.chrome-profile`;
rmSync(profile, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
  "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  "--hide-scrollbars", "--no-first-run", "--lang=en-GB", "about:blank",
], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function target() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error("Chrome did not start");
}

const ws = new WebSocket(await target());
await new Promise((r) => (ws.onopen = r));
let seq = 0;
const waiting = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) {
    const { resolve, reject } = waiting.get(m.id);
    waiting.delete(m.id);
    m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
  }
};
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
const js = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? "eval failed");
  return r.result.value;
};
const shot = async (name) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(`${outDir}/${prefix}-${name}.png`, Buffer.from(r.data, "base64"));
  console.log("saved", `${prefix}-${name}.png`);
};

// ---- 1. sample pictures, drawn on a canvas (no real photo, nothing personal)
const DRAW = `
(() => {
  const W = 1600, H = 1200;
  const scenes = {
    lake(c) {
      let g = c.createLinearGradient(0,0,0,H); g.addColorStop(0,'#5b9bd9'); g.addColorStop(.55,'#cfe6f7'); c.fillStyle=g; c.fillRect(0,0,W,H);
      c.fillStyle='#fff'; c.globalAlpha=.85; for (const [x,y,r] of [[300,220,70],[380,200,90],[470,230,65],[1150,300,60],[1230,280,80]]) { c.beginPath(); c.arc(x,y,r,0,7); c.fill(); } c.globalAlpha=1;
      const ridge=(pts,col)=>{c.fillStyle=col;c.beginPath();c.moveTo(0,H);for(const [x,y] of pts)c.lineTo(x,y);c.lineTo(W,H);c.fill();};
      ridge([[0,620],[250,380],[430,520],[700,260],[900,470],[1150,330],[1400,520],[1600,430]],'#6f86a8');
      c.fillStyle='#f4f8fc'; c.beginPath(); c.moveTo(700,260); c.lineTo(610,360); c.lineTo(680,340); c.lineTo(720,380); c.lineTo(790,350); c.fill();
      ridge([[0,700],[300,560],[620,680],[980,540],[1300,660],[1600,580]],'#3f6b5c');
      g=c.createLinearGradient(0,740,0,H); g.addColorStop(0,'#7fb6d6'); g.addColorStop(1,'#2f6f96'); c.fillStyle=g; c.fillRect(0,740,W,H-740);
      c.strokeStyle='rgba(255,255,255,.35)'; c.lineWidth=4; for(let i=0;i<9;i++){c.beginPath();c.moveTo(150+i*160,820+i%3*90);c.lineTo(330+i*160,820+i%3*90);c.stroke();}
    },
    beach(c) {
      let g=c.createLinearGradient(0,0,0,H); g.addColorStop(0,'#2b3a67'); g.addColorStop(.4,'#e9727e'); g.addColorStop(.62,'#ffc15e'); c.fillStyle=g; c.fillRect(0,0,W,H);
      c.fillStyle='#fff3c4'; c.beginPath(); c.arc(800,690,130,0,7); c.fill();
      g=c.createLinearGradient(0,720,0,960); g.addColorStop(0,'#d9627a'); g.addColorStop(1,'#35477d'); c.fillStyle=g; c.fillRect(0,720,W,260);
      c.fillStyle='rgba(255,220,150,.6)'; for(let i=0;i<7;i++) c.fillRect(700-i*18,740+i*30,200+i*36,10);
      c.fillStyle='#e8c79a'; c.beginPath(); c.moveTo(0,960); c.quadraticCurveTo(800,900,W,990); c.lineTo(W,H); c.lineTo(0,H); c.fill();
      c.fillStyle='#1d2440'; c.fillRect(1240,520,26,470); for(const a of [-2.6,-2.1,-1.6,-1.0,-.5]){c.save();c.translate(1253,520);c.rotate(a);c.beginPath();c.ellipse(150,0,170,34,0,0,7);c.fill();c.restore();}
    },
    forest(c) {
      let g=c.createLinearGradient(0,0,0,H); g.addColorStop(0,'#dff3d0'); g.addColorStop(1,'#8fc79a'); c.fillStyle=g; c.fillRect(0,0,W,H);
      const tree=(x,b,s,col)=>{c.fillStyle='#5a4632';c.fillRect(x-s*.06,b-s*.3,s*.12,s*.3);c.fillStyle=col;for(let i=0;i<3;i++){c.beginPath();c.moveTo(x,b-s*(1.25-i*.05));c.lineTo(x-s*(.28+i*.1),b-s*(.75-i*.25));c.lineTo(x+s*(.28+i*.1),b-s*(.75-i*.25));c.fill();}};
      for(let i=0;i<11;i++) tree(60+i*150,760,420,'#7fb58a');
      for(let i=0;i<9;i++) tree(140+i*180,920,560,'#3f8a5d');
      c.fillStyle='#2f6b46'; c.fillRect(0,920,W,H-920);
      for(let i=0;i<6;i++) tree(40+i*300,1180,760,'#1f5a3a');
      c.fillStyle='rgba(255,255,220,.35)'; c.beginPath(); c.moveTo(900,0); c.lineTo(1100,0); c.lineTo(700,H); c.lineTo(350,H); c.fill();
    },
    city(c) {
      let g=c.createLinearGradient(0,0,0,H); g.addColorStop(0,'#1b1f4b'); g.addColorStop(.7,'#7a4d9a'); g.addColorStop(1,'#f08a6b'); c.fillStyle=g; c.fillRect(0,0,W,H);
      c.fillStyle='#fdf6d8'; c.beginPath(); c.arc(1250,230,80,0,7); c.fill();
      let s=7; const rnd=()=>(s=(s*16807)%2147483647)/2147483647;
      for(let x=0;x<W;){const w=90+rnd()*120,h=300+rnd()*520;c.fillStyle='#151a38';c.fillRect(x,H-h,w,h);c.fillStyle='#ffd98a';for(let yy=H-h+30;yy<H-40;yy+=46)for(let xx=x+16;xx<x+w-20;xx+=34)if(rnd()>.45)c.fillRect(xx,yy,16,22);x+=w+8;}
    },
    dunes(c) {
      let g=c.createLinearGradient(0,0,0,H); g.addColorStop(0,'#f7c98b'); g.addColorStop(.5,'#fde8c4'); c.fillStyle=g; c.fillRect(0,0,W,H);
      c.fillStyle='#fff8e1'; c.beginPath(); c.arc(420,300,90,0,7); c.fill();
      const dune=(y,a,col)=>{c.fillStyle=col;c.beginPath();c.moveTo(0,H);c.lineTo(0,y);c.bezierCurveTo(400,y-a,700,y+a,1000,y-a*.4);c.bezierCurveTo(1250,y-a*1.2,1450,y,W,y+a*.3);c.lineTo(W,H);c.fill();};
      dune(620,170,'#e9a45c'); dune(780,130,'#d9843f'); dune(950,110,'#b9632c');
    },
    flowers(c) {
      let g=c.createLinearGradient(0,0,0,H); g.addColorStop(0,'#9fd3f5'); g.addColorStop(.45,'#e8f6ff'); c.fillStyle=g; c.fillRect(0,0,W,H);
      c.fillStyle='#8cc56a'; c.beginPath(); c.moveTo(0,560); c.quadraticCurveTo(800,440,W,600); c.lineTo(W,H); c.lineTo(0,H); c.fill();
      c.fillStyle='#5fa64b'; c.fillRect(0,820,W,H-820);
      let s=11; const rnd=()=>(s=(s*16807)%2147483647)/2147483647; const cols=['#ff5d73','#ffd23f','#ffffff','#b66dff','#ff9f1c'];
      for(let i=0;i<260;i++){const y=600+rnd()*580,x=rnd()*W,r=6+(y-600)/26;c.strokeStyle='#3d7d33';c.lineWidth=r/3;c.beginPath();c.moveTo(x,y);c.lineTo(x,y+r*3);c.stroke();c.fillStyle=cols[i%5];for(let k=0;k<5;k++){c.beginPath();c.arc(x+Math.cos(k*1.257)*r,y+Math.sin(k*1.257)*r,r*.75,0,7);c.fill();}c.fillStyle='#7a4a12';c.beginPath();c.arc(x,y,r*.5,0,7);c.fill();}
    },
  };
  const out = {};
  for (const [name, draw] of Object.entries(scenes)) {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    draw(cv.getContext('2d'));
    out[name] = cv.toDataURL('image/jpeg', 0.9).split(',')[1];
  }
  return out;
})()`;
const pictures = await js(DRAW);

// ---- 2. the document (.a4p): two pages, in millimetres
const PX_W = 1600, PX_H = 1200;
let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const assets = Object.keys(pictures).map((name) => ({ key: name, id: id() }));
const assetOf = (key) => assets.find((a) => a.key === key).id;
const photo = (key, x, y, w, h, rotation = 0) => {
  const ratio = w / h;
  let cw = PX_W, ch = PX_W / ratio;
  if (ch > PX_H) { ch = PX_H; cw = PX_H * ratio; }
  return { id: id(), type: "photo", x: x + w / 2, y: y + h / 2, width: w, height: h, rotation, assetId: assetOf(key),
    crop: { x: (PX_W - cw) / 2, y: (PX_H - ch) / 2, width: cw, height: ch } };
};
const text = (t, x, y, w, pt, fontFamily, o = {}, h = Math.ceil(t.split("\n").length * pt * 0.3528 * 1.3)) => ({
  id: id(), type: "text", x: x + w / 2, y: y + h / 2, width: w, height: h, rotation: o.rotation ?? 0,
  text: t, fontFamily, fontSize: pt, color: o.color ?? "#222222", align: o.align ?? "center", bold: o.bold ?? false, italic: o.italic ?? false,
});
const project = {
  format: "a4photos", version: 1, currentPageIndex: 0,
  pages: [
    { id: id(), orientation: "portrait", items: [
      text("Summer by the lake", 15, 16, 180, 34, "Noto Serif", { bold: true }),
      photo("lake", 15, 40, 180, 112),
      photo("forest", 15, 158, 87, 65),
      photo("flowers", 108, 158, 87, 65),
      text("Three days, two lakes,\none very long walk.", 14, 236, 100, 26, "Caveat", { align: "left", color: "#1f5a3a" }),
      photo("beach", 116, 216, 76, 57, 6),
    ] },
    { id: id(), orientation: "landscape", items: [
      text("Places we loved", 20, 12, 257, 30, "Roboto", { bold: true, align: "left" }),
      photo("beach", 20, 34, 82, 76), photo("city", 107.5, 34, 82, 76), photo("dunes", 195, 34, 82, 76),
      photo("flowers", 20, 115, 82, 76), photo("lake", 107.5, 115, 82, 76), photo("forest", 195, 115, 82, 76),
    ] },
  ],
  assets: assets.map((a) => ({ id: a.id, file: `assets/${a.id}.jpg`, type: "image/jpeg", width: PX_W, height: PX_H, name: `${a.key}.jpg`, source: "device" })),
};
const zip = new JSZip();
zip.file("project.json", JSON.stringify(project));
for (const a of assets) zip.file(`assets/${a.id}.jpg`, Buffer.from(pictures[a.key], "base64"));
const a4p = (await zip.generateAsync({ type: "nodebuffer" })).toString("base64");
writeFileSync(`${outDir}/sample.a4p`, Buffer.from(a4p, "base64"));

// ---- 3. the app, at a phone's size, opening that document
await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: dpr, mobile: width < 700 });
if (width < 700) await send("Emulation.setTouchEmulationEnabled", { enabled: true });
await send("Page.enable");
await send("Page.addScriptToEvaluateOnNewDocument", { source: `
  window.showOpenFilePicker = async () => {
    const bytes = Uint8Array.from(atob(${JSON.stringify(a4p)}), (ch) => ch.charCodeAt(0));
    const file = new File([bytes], "Summer by the lake.a4p", { type: "application/zip" });
    return [{ kind: "file", name: file.name, getFile: async () => file, queryPermission: async () => "granted", requestPermission: async () => "granted", isSameEntry: async () => false }];
  };` });
await send("Page.navigate", { url: "http://localhost:9000/" });
await sleep(4000);

const clickLabel = (label) => js(`(() => {
  const all = [...document.querySelectorAll('button, [role=menuitem], .q-item')];
  const el = all.find((e) => (e.getAttribute('aria-label') || '').trim() === ${JSON.stringify(label)}) || all.find((e) => e.innerText && e.innerText.replace(/^\\S+\\n/, '').trim() === ${JSON.stringify(label)});
  if (!el) return 'missing: ' + ${JSON.stringify(label)};
  el.click(); return 'ok';
})()`);
const openMenu = async () => { console.log("more", await clickLabel("More actions")); await sleep(500); };
const tap = async (x, y) => {
  if (width < 700) {
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  }
};

let opened = await clickLabel("Open");
if (opened !== "ok") { await openMenu(); opened = await clickLabel("Open"); }
console.log("open", opened);
await sleep(5000);
console.log(await js(`JSON.stringify({pages: (document.body.innerText.match(/Page \\d+ of \\d+/)||[''])[0], notices: [...document.querySelectorAll('.q-notification')].map(n=>n.innerText)})`));
await js(`document.querySelectorAll('.q-notification').forEach(n => n.remove())`);
await sleep(300);
await shot("1-page");

// a photo selected: its handles and the tools
const box = JSON.parse(await js(`(() => { const c = document.querySelector('.konvajs-content, canvas'); const r = c.getBoundingClientRect(); return JSON.stringify({x:r.x,y:r.y,w:r.width,h:r.height}); })()`));
console.log("canvas", JSON.stringify(box));
await tap(box.x + box.w * 0.5, box.y + box.h * (process.env.TAP_Y ? Number(process.env.TAP_Y) : 0.33));
await sleep(900);
await shot("2-selected");
await tap(box.x + box.w * 0.5, box.y + box.h * 0.985);
await sleep(400);

// the landscape page with its title
console.log("next", await clickLabel("Next page"));
await sleep(1500);
await shot("3-landscape");

// the menu: save, PDF, print
await openMenu();
await sleep(500);
await shot("4-menu");

ws.close();
chrome.kill();
await sleep(300);
rmSync(profile, { recursive: true, force: true });
