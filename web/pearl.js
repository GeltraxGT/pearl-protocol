"use strict";
/* Pearl Protocol — in-browser simulation.
   Deterministic & seeded: each oyster's growth, quality drift and fate
   (disease / storm / age mortality) are pre-drawn for every year before any
   policy runs, so all four policies face identical traces. The policy only
   decides when to harvest — and harvesting destroys the oyster.
   Qualitative mirror of CONTRACT.md; bench/ results are authoritative. */

const N = 24, MAX_YEARS = 20;
let DISCOUNT = 0.05;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}

const $ = id => document.getElementById(id);
const els = { cross:$("cross"), bed:$("bed"), status:$("status"), log:$("log"),
  counters:$("counters"), verdict:$("verdict"), horizon:$("horizon"),
  horizonOut:$("horizon-out"), seed:$("seed"), play:$("play"),
  crossCaption:$("cross-caption"), compareSection:$("compare-section"),
  compareTable:$("compare-table") };

let bed = null, timer = null, selected = 0;

function makeBed(seed){
  const rng = mulberry32(seed * 2654435761 >>> 0);
  // Global bad years, same for every policy on this seed.
  const stormYears = new Set(), diseaseYears = new Set();
  for(let y=1;y<=MAX_YEARS;y++){ if(rng()<0.12) stormYears.add(y); if(rng()<0.10) diseaseYears.add(y); }
  const oysters = [];
  for(let i=0;i<N;i++){
    const r = mulberry32((seed*97 + i*131 + 7) >>> 0);
    const o = { id:i, state:"alive", size:2.0, quality:0.35 + r()*0.55,
      growth:0.55 + r()*0.45, layers:[], fate:[], harvestYear:null,
      harvestValue:0, deathCause:null, cohort:i%4 };
    for(let y=1;y<=MAX_YEARS;y++){
      let pDie = 0.022 + y*0.0016;                       // age mortality
      let cause = "age";
      if(diseaseYears.has(y) && r()<0.55){ pDie += 0.075; cause = "disease"; }
      if(stormYears.has(y) && r()<0.5){ pDie += 0.06; cause = "storm"; }
      o.fate.push({ inc:o.growth*(0.8+r()*0.45), dies:r()<pDie, cause,
                    qDrift:(r()-0.46)*0.03 });
    }
    oysters.push(o);
  }
  return { seed, year:0, oysters, stormYears, diseaseYears,
           totalValue:0, npv:0, harvested:0, died:0, qualitySum:0, finished:false };
}

function pearlValue(o){ return 2.2 * Math.pow(o.size, 2.3) * o.quality; }
function policy(){ return document.querySelector('input[name="policy"]:checked').value; }
function horizon(){ return parseInt(els.horizon.value, 10); }

function shouldHarvest(o, pol, year, hor){
  if(year >= hor) return true;                          // final liquidation
  switch(pol){
    case "fast_extract":  return year >= 2;
    case "patient":       return false;
    case "threshold":     return o.size >= 8.0;
    case "portfolio_mix": return year >= Math.min([3,6,9,12][o.cohort], hor);
  }
  return false;
}

/* One year: accrete nacre, face mortality, then policy may harvest.
   Returns event strings. Pure w.r.t. the pre-drawn fate table. */
function stepYear(state, pol, hor, events){
  state.year++;
  const y = state.year;
  if(state.stormYears.has(y)) events.push({kind:"death", text:`Year ${y}: storm over the bed.`});
  if(state.diseaseYears.has(y)) events.push({kind:"death", text:`Year ${y}: disease outbreak in the bed.`});
  for(const o of state.oysters){
    if(o.state !== "alive") continue;
    const f = o.fate[y-1];
    o.size += f.inc;
    o.layers.push(o.size);
    o.quality = Math.min(0.98, Math.max(0.15, o.quality + f.qDrift));
    if(f.dies){
      o.state = "dead"; o.deathCause = f.cause; state.died++;
      events.push({kind:"death", text:`Year ${y}: oyster #${o.id+1} died (${f.cause}) with a ${o.size.toFixed(1)} mm pearl inside — that value is lost.`});
      continue;
    }
    if(shouldHarvest(o, pol, y, hor)){
      o.state = "harvested"; o.harvestYear = y;
      o.harvestValue = pearlValue(o);
      state.totalValue += o.harvestValue;
      state.npv += o.harvestValue / Math.pow(1+DISCOUNT, y);
      state.harvested++; state.qualitySum += o.quality;
      events.push({kind:"harvest", text:`Year ${y}: harvested oyster #${o.id+1} — ${o.size.toFixed(1)} mm pearl, quality ${o.quality.toFixed(2)}, value ${o.harvestValue.toFixed(0)}. The oyster is destroyed; it will not produce again.`});
    }
  }
  if(y >= hor) state.finished = true;
}

function runHeadless(pol, hor, seed){
  const s = makeBed(seed), ev = [];
  while(!s.finished) stepYear(s, pol, hor, ev);
  return s;
}

/* ---------- drawing ---------- */
function qualityColor(q, alpha){
  const r = Math.round(150 + q*105), g = Math.round(140 + q*95), b = Math.round(125 + q*85);
  return `rgba(${r},${g},${b},${alpha==null?1:alpha})`;
}

function drawCross(){
  const c = els.cross, ctx = c.getContext("2d"), W = c.width, H = c.height;
  ctx.clearRect(0,0,W,H);
  const o = bed.oysters[selected], cx = W/2, cy = H/2;
  const maxR = Math.min(W,H)/2 - 46;
  const scale = maxR / 13;                       // 13 mm fills the frame
  // shell
  ctx.beginPath(); ctx.ellipse(cx, cy, maxR+26, maxR+8, -0.25, 0, Math.PI*2);
  ctx.fillStyle = o.state==="dead" ? "#9aa091" : "#7d8b74"; ctx.fill();
  ctx.beginPath(); ctx.ellipse(cx, cy, maxR+14, maxR-4, -0.25, 0, Math.PI*2);
  ctx.fillStyle = "#e9e2d0"; ctx.fill();
  // nacre layers, outermost first
  const radii = o.layers.length ? o.layers : [o.size];
  for(let i=radii.length-1;i>=0;i--){
    const r = Math.max(6, radii[i]*scale);
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI*2);
    const t = radii.length>1 ? i/(radii.length-1) : 1;
    ctx.fillStyle = o.state==="alive" ? qualityColor(o.quality*(0.55+0.45*t))
                  : o.state==="harvested" ? `rgba(205,192,170,${0.55+0.45*t})`
                  : `rgba(140,145,135,${0.6+0.4*t})`;
    ctx.fill();
    ctx.strokeStyle = "rgba(122,90,58,.45)"; ctx.lineWidth = 1; ctx.stroke();
  }
  // irritant core
  ctx.beginPath();
  for(let a=0;a<Math.PI*2;a+=0.5){
    const rr = 9 + Math.sin(a*3+o.id)*2.5;
    const x = cx+Math.cos(a)*rr, y = cy+Math.sin(a)*rr;
    a===0 ? ctx.moveTo(x,y) : ctx.lineTo(x,y);
  }
  ctx.closePath(); ctx.fillStyle = "#7a5a3a"; ctx.fill();
  if(o.state === "harvested"){
    ctx.strokeStyle = "#9a3b26"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(cx-maxR, cy+maxR*0.7); ctx.lineTo(cx+maxR*0.4, cy-maxR*0.8); ctx.stroke();
  }
  ctx.fillStyle = "#143e3a"; ctx.font = "600 17px system-ui, sans-serif"; ctx.textAlign = "center";
  const stateWord = o.state==="alive" ? `alive · ${o.layers.length} nacre layer${o.layers.length===1?"":"s"}`
    : o.state==="harvested" ? `harvested in year ${o.harvestYear} — oyster destroyed`
    : `died (${o.deathCause}) — pearl lost`;
  ctx.fillText(`Oyster #${o.id+1} · ${o.size.toFixed(1)} mm · quality ${o.quality.toFixed(2)}`, cx, 30);
  ctx.font = "15px system-ui, sans-serif"; ctx.fillStyle = "#3d5c57";
  ctx.fillText(stateWord, cx, H-16);
  ctx.fillText("irritant", cx, cy+30);
  els.crossCaption.textContent = `oyster #${o.id+1}, ${stateWord}`;
  c.setAttribute("aria-label",
    `Pearl cross-section of oyster ${o.id+1}: ${o.layers.length} nacre layers around the irritant, ` +
    `${o.size.toFixed(1)} millimetres, quality ${o.quality.toFixed(2)}, ${stateWord}. ` +
    `Use left and right arrow keys to select a different oyster.`);
}

function drawBed(){
  const c = els.bed, ctx = c.getContext("2d"), W = c.width, H = c.height;
  ctx.clearRect(0,0,W,H);
  const cols = 6, rows = 4, cw = W/cols, ch = H/rows;
  bed.oysters.forEach((o,i)=>{
    const cx = cw*(i%cols)+cw/2, cy = ch*Math.floor(i/cols)+ch/2;
    const open = o.state==="harvested" ? 14 : 0;
    for(const s of [-1,1]){
      ctx.beginPath();
      ctx.ellipse(cx, cy + s*(10+open), 34, 20, s*0.35, 0, Math.PI*2);
      ctx.fillStyle = o.state==="dead" ? "#8a8f84" : o.state==="harvested" ? "#cfc4ae" : "#7d8b74";
      ctx.fill(); ctx.strokeStyle = "rgba(20,62,58,.5)"; ctx.stroke();
    }
    if(o.state === "alive"){
      const r = 4 + o.size*1.15;
      const g = ctx.createRadialGradient(cx-r*0.35, cy-r*0.35, 1, cx, cy, r);
      g.addColorStop(0, "#fffaf0"); g.addColorStop(1, qualityColor(o.quality));
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI*2); ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = "rgba(122,90,58,.5)"; ctx.stroke();
    } else {
      ctx.strokeStyle = o.state==="harvested" ? "#9a3b26" : "#5c6058"; ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx-11, cy-11); ctx.lineTo(cx+11, cy+11);
      ctx.moveTo(cx+11, cy-11); ctx.lineTo(cx-11, cy+11); ctx.stroke(); ctx.lineWidth = 1;
    }
    if(i === selected){
      ctx.strokeStyle = "#0f766e"; ctx.lineWidth = 3;
      ctx.strokeRect(cw*(i%cols)+4, ch*Math.floor(i/cols)+4, cw-8, ch-8); ctx.lineWidth = 1;
    }
    ctx.fillStyle = "#143e3a"; ctx.font = "12px system-ui, sans-serif"; ctx.textAlign = "center";
    ctx.fillText("#"+(i+1), cx, cy+ch/2-8);
  });
  const alive = bed.oysters.filter(o=>o.state==="alive").length;
  c.setAttribute("aria-label",
    `Oyster bed, year ${bed.year}: ${alive} alive, ${bed.harvested} harvested and destroyed, ` +
    `${bed.died} dead. Use left and right arrow keys to select an oyster.`);
}

/* ---------- reporting ---------- */
function aliveCount(){ return bed.oysters.filter(o=>o.state==="alive").length; }
function fmt(n){ return n.toLocaleString("en-US",{maximumFractionDigits:0}); }

function render(events){
  drawCross(); drawBed();
  const meanQ = bed.harvested ? bed.qualitySum/bed.harvested : 0;
  const unrealised = bed.oysters.filter(o=>o.state==="alive")
    .reduce((s,o)=>s+pearlValue(o),0);
  const rows = [
    ["Year", `${bed.year} / ${horizon()}`, bed.finished ? "horizon reached" : "still accreting"],
    ["Alive", aliveCount(), "oysters still growing pearls"],
    ["Harvested", bed.harvested, "oysters destroyed by harvest"],
    ["Died", bed.died, "disease / storm / age — value lost"],
    ["Total value", fmt(bed.totalValue), "banked pearl value"],
    [`NPV (${Math.round(DISCOUNT*100)}%)`, fmt(bed.npv), "value discounted to year 0"],
    ["Mean quality", bed.harvested ? meanQ.toFixed(2) : "—", "of harvested pearls"],
    ["Still inside", fmt(unrealised), "unrealised value in living oysters"],
  ];
  els.counters.innerHTML = rows.map(([k,v,note]) =>
    `<div><dt>${k}</dt><dd>${v}<small>${note}</small></dd></div>`).join("");
  if(events) for(const e of events){
    const li = document.createElement("li");
    li.className = e.kind; li.textContent = e.text; els.log.appendChild(li);
  }
  els.log.scrollTop = els.log.scrollHeight;
  els.status.textContent = bed.finished
    ? `Finished at year ${bed.year}. ${bed.harvested} oysters harvested and destroyed, ${bed.died} died unharvested, total value ${fmt(bed.totalValue)}, NPV ${fmt(bed.npv)}.`
    : `Year ${bed.year} of ${horizon()} — ${aliveCount()} alive, ${bed.harvested} harvested (destroyed), ${bed.died} dead. Banked value ${fmt(bed.totalValue)} so far.`;
  if(bed.finished){
    els.verdict.textContent =
      `Under “${policy().replace(/_/g," ")}” over ${horizon()} years: ${bed.harvested} pearls banked ` +
      `for ${fmt(bed.totalValue)} total (${fmt(bed.npv)} in today's terms), mean quality ${meanQ.toFixed(2)}. ` +
      `${bed.died} oysters died with pearls inside. Every harvested oyster is gone — ` +
      `run “Compare all four policies” to see what a different patience would have bought on this exact bed.`;
  }
}

/* ---------- controls ---------- */
function reset(){
  stop();
  bed = makeBed(Math.max(1, parseInt(els.seed.value,10) || 11));
  selected = 0; els.log.innerHTML = ""; els.verdict.textContent = "";
  els.compareSection.hidden = true;
  render([{kind:"", text:`Bed seeded (seed ${bed.seed}): 24 oysters, each with an irritant. Policy: ${policy().replace(/_/g," ")}, horizon ${horizon()} years.`}]);
}
function step(){
  if(bed.finished){ stop(); return; }
  const events = [];
  stepYear(bed, policy(), horizon(), events);
  const alive = bed.oysters.filter(o=>o.state==="alive");
  if(alive.length) selected = alive.reduce((a,b)=> b.size>a.size?b:a).id;
  render(events.length ? events : [{kind:"", text:`Year ${bed.year}: quiet year — nacre accretes, nothing harvested, nothing died.`}]);
  if(bed.finished) stop();
}
function stop(){ if(timer){ clearInterval(timer); timer = null; } els.play.textContent = "▶ Run years"; }
els.play.addEventListener("click", ()=>{
  if(timer){ stop(); return; }
  if(bed.finished) reset();
  els.play.textContent = "⏸ Pause";
  timer = setInterval(step, reducedMotion ? 1600 : 900);
});
$("step").addEventListener("click", ()=>{ stop(); step(); });
$("reset").addEventListener("click", reset);
els.horizon.addEventListener("input", ()=>{
  els.horizonOut.textContent = `${horizon()} years`; reset();
});
els.seed.addEventListener("change", reset);
$("discount").addEventListener("input", e=>{
  DISCOUNT = parseInt(e.target.value,10)/100;
  $("discount-out").textContent = `${e.target.value}%/year`;
  reset();
});
document.querySelectorAll('input[name="policy"]').forEach(r => r.addEventListener("change", reset));

$("compare").addEventListener("click", ()=>{
  const hor = horizon(), seed = bed.seed;
  const names = { fast_extract:"Fast extract", patient:"Patient",
                  threshold:"Threshold", portfolio_mix:"Portfolio mix" };
  const results = Object.keys(names).map(p => ({ p, s: runHeadless(p, hor, seed) }));
  const best = Math.max(...results.map(r => r.s.npv));
  els.compareTable.innerHTML =
    `<thead><tr><th>Policy</th><th>Total value</th><th>NPV (${Math.round(DISCOUNT*100)}%)</th><th>Harvested (destroyed)</th>` +
    `<th>Died unharvested</th><th>Mean quality</th><th>Value / oyster-year</th></tr></thead><tbody>` +
    results.map(({p,s}) => `<tr class="${s.npv===best?"best":""}"><td>${names[p]}${s.npv===best?" ★ best NPV":""}</td>` +
      `<td>${fmt(s.totalValue)}</td><td>${fmt(s.npv)}</td><td>${s.harvested}</td><td>${s.died}</td>` +
      `<td>${s.harvested?(s.qualitySum/s.harvested).toFixed(2):"—"}</td>` +
      `<td>${(s.totalValue/(N*hor)).toFixed(1)}</td></tr>`).join("") + "</tbody>";
  els.compareSection.hidden = false;
  els.compareSection.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth" });
});

function selectKey(e){
  if(e.key === "ArrowRight"){ selected = (selected+1)%N; }
  else if(e.key === "ArrowLeft"){ selected = (selected+N-1)%N; }
  else return;
  e.preventDefault(); drawCross(); drawBed();
  els.status.textContent = `Inspecting oyster #${selected+1}: ${bed.oysters[selected].state}, ` +
    `${bed.oysters[selected].size.toFixed(1)} mm, quality ${bed.oysters[selected].quality.toFixed(2)}.`;
}
els.cross.addEventListener("keydown", selectKey);
els.bed.addEventListener("keydown", selectKey);
els.bed.addEventListener("click", e=>{
  const r = els.bed.getBoundingClientRect();
  const col = Math.floor((e.clientX-r.left)/r.width*6);
  const row = Math.floor((e.clientY-r.top)/r.height*4);
  selected = Math.min(N-1, row*6+col); drawCross(); drawBed();
});

reset();
document.getElementById("loading").classList.add("done");
