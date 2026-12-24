// Draws the explanatory diagrams in docs/img.
//   node scripts/docs/diagrams.cjs
const {mkdirSync, writeFileSync} = require("node:fs");
const path = require("node:path");
const out = path.join(__dirname, "..", "..", "docs", "img");
const ink = "#183736", soft = "#506862", deep = "#103637", mint = "#e6f3eb", edge = "#b9d6c8", green = "#14866a", gold = "#d98a1f", sand = "#fff4e3";
const font = "font-family=\"system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif\"";
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const text = (x, y, value, {size = 13, fill = soft, weight = 400, anchor = "start"} = {}) =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="${weight}" text-anchor="${anchor}">${esc(value)}</text>`;
const box = (x, y, w, h, {fill = "#fff", stroke = edge, r = 12} = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}"/>`;
const lines = (x, y, list, more = {}) => list.map((v, i) => text(x, y + i * 19, v, more)).join("");
// Dashes drift along the arrow, unless the reader prefers reduced motion.
const style = `<style>.f{stroke-dasharray:7 5;animation:f 1.6s linear infinite}@keyframes f{to{stroke-dashoffset:-24}}@media(prefers-reduced-motion:reduce){.f{animation:none}}</style>`;
const defs = `<defs><marker id="a" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${green}"/></marker></defs>`;
const arrow = (d, moving = false) => `<path d="${d}" fill="none" stroke="${green}" stroke-width="2" marker-end="url(#a)"${moving ? ' class="f"' : ""}/>`;
const page = (w, h, title, subtitle, body, label) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label).replace(/"/g, "&quot;")}" ${font}>${style}${defs}
<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="14" fill="#fafbf8" stroke="#dde4da"/>
${text(32, 44, title, {size: 21, fill: ink, weight: 700})}${text(32, 68, subtitle, {size: 14})}
${body}</svg>
`;
const save = (name, svg) => { mkdirSync(out, {recursive: true}); writeFileSync(path.join(out, name), svg); };

// How a number becomes an action.
{
  const steps = [
    ["1", "Demand", ["Forecast and", "confirmed orders,", "week by week"]],
    ["2", "Parts", ["Each product is", "broken into every", "part it needs"]],
    ["3", "Supply", ["Stock and orders", "already placed are", "taken off"]],
    ["4", "Time", ["Lead times, shifts", "and capacity decide", "when work can start"]],
    ["5", "Actions", ["What to order, what", "to build and what", "will be late"]]
  ];
  let s = "";
  steps.forEach(([k, name, about], i) => {
    const x = 32 + i * 181, last = i === 4;
    s += box(x, 98, 156, 150, last ? {fill: deep, stroke: deep} : {});
    s += `<circle cx="${x + 28}" cy="126" r="13" fill="${last ? "#bcf0d6" : green}"/>` + text(x + 28, 131, k, {anchor: "middle", fill: last ? deep : "#fff", weight: 700, size: 14});
    s += text(x + 50, 131, name, {size: 16, weight: 700, fill: last ? "#fff" : ink}) + lines(x + 16, 172, about, {fill: last ? "#d6ede2" : soft});
    if (!last) s += arrow(`M${x + 159} 173H${x + 177}`);
  });
  s += `<path d="M834 256v28H112v-22" fill="none" stroke="${gold}" stroke-width="2" class="f"/><path d="M107 266l5-10 5 10z" fill="${gold}"/>`;
  s += `<rect x="300" y="270" width="346" height="28" rx="14" fill="${sand}" stroke="${gold}"/>` + text(473, 289, "Every sale, receipt or delay runs the plan again", {anchor: "middle", fill: ink, weight: 600});
  save("how-it-works.svg", page(960, 322, "How the desk turns demand into a to-do list", "The whole plan is recalculated after every saved change", s,
    "Five steps. Demand, parts, supply, time, actions. Every sale, receipt or delay runs the plan again."));
}

// The suite. The desk is in the middle.
{
  const app = (x, y, name, about, main) => box(x, y, 232, 82, main ? {fill: deep, stroke: deep} : {}) +
    text(x + 18, y + 32, name, {size: 16, weight: 700, fill: main ? "#fff" : ink}) + text(x + 18, y + 56, about, {fill: main ? "#d6ede2" : soft});
  const note = (x, y, value, anchor = "middle") => text(x, y, value, {anchor, size: 12, fill: ink, weight: 600});
  let s = app(40, 104, "Sales", "Quotes and customer orders") + app(364, 104, "Production Demand Desk", "Plans builds and parts", true) + app(688, 104, "Purchasing Manager", "Buys and stocks the parts");
  s += app(40, 292, "Ledger", "Customers, invoices, budgets") + app(364, 292, "Shipping & Receiving", "What leaves and arrives");
  s += app(688, 292, "Operations and Workflow", "Check records, assign tasks");
  s += arrow("M274 132H360", true) + note(317, 122, "Orders");
  s += arrow("M598 128H684", true) + note(641, 118, "Parts to buy") + arrow("M686 166H600", true) + note(641, 184, "Stock, costs");
  s += arrow("M430 188V288", true) + note(420, 244, "Sales to ship", "end") + arrow("M530 290V190", true) + note(540, 244, "Shipped, returned", "start");
  s += arrow("M364 176C300 200 260 240 216 288", true) + note(290, 262, "Prices", "start") + arrow("M150 290C190 238 260 184 360 160", true) + note(150, 262, "Customers, budget", "end");
  s += note(804, 278, "Read the files the other apps share");
  s += app(40, 396, "Compliance & Safety", "Safety records and activity");
  s += app(364, 396, "Training and Payroll", "Courses, hours and pay");
  s += app(688, 396, "Maintenance", "Equipment and work orders");
  s += box(40, 502, 880, 62, {fill: mint}) + text(60, 528, "Central Storage Backup", {size: 15, weight: 700, fill: ink}) +
    text(60, 549, "Eleven business apps. Scheduled update checks every 15 minutes and a daily backup at 9 AM.");
  save("suite.svg", page(960, 588, "One suite, each app with its own job", "The desk works alone. Connected, the apps share records instead of retyping them", s,
    "Sales sends orders to the desk. The desk sends parts to buy to Purchasing Manager and gets stock and costs. It sends sales to Shipping and Receiving and gets shipments and returns. It sends prices to Ledger and gets customers and a budget. Operations and Workflow read the files the other apps share. Central Storage Backup installs, updates and backs up every app."));
}

// What each step does to the PC.
{
  const card = (x, title, file, list, fill, stroke) => box(x, 98, 286, 216, {fill, stroke}) + text(x + 20, 130, title, {size: 17, weight: 700, fill: ink}) +
    text(x + 20, 153, file, {size: 13, weight: 600, fill: "#12634d"}) +
    list.map((v, i) => `<circle cx="${x + 25}" cy="${181 + i * 27}" r="3.5" fill="${green}"/>` + text(x + 38, 185 + i * 27, v)).join("");
  let s = card(32, "Install", "Double-click setup.cmd", ["Finds or downloads Node.js 24", "Creates an empty database", "Adds the Start menu shortcut", "Starts the tray icon and monitor", "Sets up the daily backup"], "#fff", edge);
  s += card(337, "Update", "Double-click setup.cmd again", ["Downloads the latest version*", "Restarts without signing out", "Backs up when it starts again", "Keeps every record", "Automatic with the suite"], "#fff", edge);
  s += card(642, "Uninstall", "Double-click uninstall.cmd", ["Asks first, then backs up", "Stops the desk and its monitor", "Removes the shortcuts", "Keeps records and backups", "setup.cmd brings it all back"], sand, "#ecd3a8");
  s += text(32, 342, "* When the folder is a Git checkout on main. Otherwise copy the new files in first.", {size: 12});
  save("lifecycle.svg", page(960, 364, "In, up to date and out again", "Three double-clicks. Your records survive all of them", s,
    "Install and update with setup.cmd, remove with uninstall.cmd. Records and backups are kept every time."));
}
