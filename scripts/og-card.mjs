/**
 * Draws app/opengraph-image.png, the picture a pasted link shows.
 *
 * It signs in to the sample facility on a local copy and builds the card from
 * the app's own room drawing, dials, fonts and colours, so the picture is the
 * product and not a second drawing of it. The name, the line under it and the
 * room sit inside the middle 630px, because a phone may crop the card square.
 *
 * Run it with the app on port 4521 and no database attached:
 *   npm i --no-save puppeteer-core
 *   node scripts/og-card.mjs app/opengraph-image.png
 */
import puppeteer from "puppeteer-core";

const out = process.argv[2] ?? "app/opengraph-image.png";
const B = process.env.OG_FROM ?? "http://localhost:4521";
const chrome = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const b = await puppeteer.launch({ executablePath: chrome, headless: true });
const p = await b.newPage();
await p.setViewport({ width: 1280, height: 900 });
await p.goto(`${B}/login`, { waitUntil: "networkidle0" });
await p.$eval("#slug", (e) => (e.value = ""));
await p.type("#slug", "demo");
await p.type("input[name=passcode]", "grow-demo");
await Promise.all([p.waitForNavigation({ waitUntil: "networkidle0" }), p.keyboard.press("Enter")]);
await p.goto(`${B}/f/demo/rooms`, { waitUntil: "networkidle0" });
const room = await p.$$eval("a", (as) => as.find((a) => /Flower 02/.test(a.textContent) && /\/rooms\/[^/]+$/.test(a.pathname)).href);
await p.goto(room, { waitUntil: "networkidle0" });
await p.evaluate(() => document.fonts.ready);

const found = await p.evaluate(() => {
  const drawing = document.querySelector('main img[src*="room-drawing"]').cloneNode();
  drawing.loading = "eager";
  const dial = (label) => {
    const el = [...document.querySelectorAll("main *")].find((e) => e.children.length === 0 && e.textContent.trim().toUpperCase() === label);
    let box = el;
    while (box && !box.querySelector("svg")) box = box.parentElement;
    const ring = box.querySelector("svg");
    // A blank square keeps the dial's hit area on the page; it has no place here.
    for (const r of ring.querySelectorAll("rect")) r.remove();
    return { label, ring: ring.outerHTML };
  };
  const dials = ["TEMP", "RH", "VPD", "RUNOFF EC"].map(dial);
  document.body.innerHTML = `
    <style>
      html, body { margin: 0; background: #060403; }
      #og { position: relative; width: 1200px; height: 630px; overflow: hidden; background: #060403; color: #F7F3EC; }
      #og .glow { position: absolute; left: 50%; top: 300px; width: 1300px; height: 700px; transform: translateX(-50%); background: radial-gradient(closest-side, rgba(217,94,39,.55), rgba(142,44,17,.32) 45%, rgba(6,4,3,0)); }
      #og .name { position: absolute; left: 0; right: 0; top: 38px; text-align: center; font: 800 100px/1 var(--font-display); letter-spacing: -.035em; white-space: nowrap; }
      #og .name b { color: #F5A83C; font-weight: 800; }
      #og .line { position: absolute; left: 0; right: 0; top: 152px; text-align: center; font: 600 31px/1.2 var(--font-sans); color: #E4DACE; }
      #og .room { position: absolute; left: 50%; top: 196px; width: 600px; transform: translateX(-50%); }
      #og .room img { width: 100%; height: auto; display: block; }
      #og .dial { position: absolute; width: 168px; text-align: center; }
      #og .dial .dialface { position: relative; width: 138px; height: 138px; margin: 0 auto; }
      #og .dial .dialface svg { width: 100%; height: 100%; margin: 0; outline: 0; }
      #og .dial .k { margin-top: 10px; font: 700 18px/1 var(--font-sans); letter-spacing: .12em; color: #D9CFC3; }
    </style>
    <div id="og"><div class="glow"></div>
      <div class="name">MI-Gas <b>Mgmt</b></div>
      <div class="line">Your flower rooms, reviewed every week</div>
      <div class="room"></div>
      ${dials.map((d, i) => `<div class="dial" style="${i < 2 ? "left:62px" : "right:62px"};top:${i % 2 ? 418 : 222}px"><div class="dialface">${d.ring}</div><div class="k">${d.label}</div></div>`).join("")}
    </div>`;
  document.querySelector("#og .room").append(drawing);
  return { room: drawing.alt, dials: dials.map((d) => d.ring.slice(0, 900)) };
});
console.log(found.room);
await p.setViewport({ width: 1200, height: 630 });
await new Promise((r) => setTimeout(r, 400));
await (await p.$("#og")).screenshot({ path: out });
await b.close();
