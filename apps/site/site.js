// The drawer in the hero: the same sum the app does at closing time.
const NOTES = [[50, 2], [20, 8], [10, 7], [5, 5], [1, 9]], EXPECTED = 384;
const $ = (s) => document.querySelector(s), form = $("#drawer"), box = $("#notes");
const tally = (n) => {
  let x = 0, out = "";
  for (let i = 1; i <= n; i++) {
    if (i % 5) { out += `<path d="M${x + 3} 2V28" stroke="currentColor" stroke-width="4"/>`; x += 8; }
    else { out += `<path d="M${x - 34} 24 ${x + 2} 7" stroke="#2438C9" stroke-width="4.5"/>`; x += 10; }
  }
  return `<svg viewBox="0 0 ${Math.max(x, 1)} 30" aria-hidden="true">${out}</svg>`;
};
const rows = NOTES.map(([value, count]) => {
  const el = document.createElement("div");
  el.className = "note";
  el.innerHTML = `<b>$${value}</b><span class="marks"></span><span class="step"><button type="button" aria-label="One $${value} less">\u2212</button><span></span><button type="button" aria-label="One $${value} more">+</button></span><output></output>`;
  const [less, more] = el.querySelectorAll("button"), row = { value, count, el };
  less.onclick = () => { row.count = Math.max(0, row.count - 1); draw(); };
  more.onclick = () => { row.count = Math.min(20, row.count + 1); draw(); };
  box.append(el);
  return row;
});
function draw() {
  form.classList.remove("closed");
  let sum = 0;
  for (const r of rows) {
    sum += r.value * r.count;
    r.el.querySelector(".marks").innerHTML = tally(r.count);
    r.el.querySelector(".step span").textContent = r.count;
    r.el.querySelector("output").textContent = "$" + r.value * r.count;
  }
  $("#d-sum").textContent = "$" + sum;
  const off = sum - EXPECTED;
  form.classList.toggle("even", off === 0);
  $("#d-say").textContent = off === 0 ? "It adds up." : off < 0 ? `Short $${-off}. Count again.` : `Over $${off}. Count again.`;
  $("#d-sign").disabled = off !== 0;
  $("#d-sign").textContent = "Sign and close";
}
form.onsubmit = (e) => {
  e.preventDefault();
  if (form.classList.contains("closed")) return draw();
  form.classList.add("closed");
  $("#d-say").textContent = "Closed. 13 visits, $992 taken.";
  $("#d-sign").textContent = "Count again";
};
draw();

// Ten looks, same values as the app.
const LOOKS = [
  ["Ledger", "#DBE7D3", "#14241B", "#2438C9", "#F3F8EF", 3], ["After hours", "#0F1A15", "#E6F0DF", "#9AAAFF", "#0F1A15", 3],
  ["Ink", "#0E0E0C", "#F2EFE6", "#FF5A30", "#0E0E0C", 3], ["Chalk", "#F4F4F1", "#111111", "#1D3FFF", "#FFFFFF", 3],
  ["Moss", "#10201A", "#EDE8DA", "#D6A94A", "#10201A", 3], ["Clay", "#EFE4DA", "#2A1A14", "#A0381A", "#FFF7F0", 3],
  ["Signal", "#F6C324", "#17130A", "#17130A", "#F6C324", 0], ["Rosewater", "#F6E1E3", "#3A0D1D", "#8A1238", "#FFF3F3", 22],
  ["Harbor", "#143A8C", "#F2F6FF", "#FFD23F", "#0C2459", 10], ["Receipt", "#FFFFFF", "#111111", "#111111", "#FFFFFF", 0],
];
const group = $(".swatches"), ticket = $("#ticket");
const pick = (i, focus) => {
  const [name, g, ink, a, o, r] = LOOKS[i];
  for (const [k, v] of Object.entries({ g, i: ink, a, o, r: r + "px" })) ticket.style.setProperty("--" + k, v);
  ticket.querySelector(".tk-name").textContent = name;
  [...group.children].forEach((b, n) => { b.setAttribute("aria-checked", n === i); b.tabIndex = n === i ? 0 : -1; });
  if (focus) group.children[i].focus();
};
LOOKS.forEach(([name, g, , a], i) => {
  const b = document.createElement("button");
  b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-label", name);
  b.style.background = g; b.style.setProperty("--a", a);
  b.onclick = () => pick(i);
  b.onkeydown = (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (d) { e.preventDefault(); pick((i + d + LOOKS.length) % LOOKS.length, true); }
  };
  group.append(b);
});
pick(7);

// Addresses come from the build (see build.mjs). Links without one are hidden.
const { app = "", mail = "" } = window.CLOSEOUT ?? {};
document.querySelectorAll("[data-app]").forEach((a) => { if (app) a.href = app + a.dataset.app; else if (!a.classList.contains("btn")) a.hidden = true; });
document.querySelectorAll("[data-mail]").forEach((a) => { if (mail) a.href = "mailto:" + mail; else a.hidden = true; });
$(".noapp").hidden = Boolean(app);
