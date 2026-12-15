'use strict';

/**
 * Self-contained usage dashboard (#676, Phase 5 baseline).
 *
 * renderHtml(summary) returns one HTML file with the summary embedded, inline
 * SVG charts and no network requests, so it opens from disk (file://) on any
 * machine. The Stitch-designed UI later replaces the look, not the data
 * contract: it reads the same harness.usage.summary.v1 JSON.
 */

const PROVIDER_ORDER = ['claude', 'codex', 'opencode', 'antigravity'];

const CSS = `
.viz-root{color-scheme:light;--page:#f9f9f9;--surface:#ffffff;--ink:#191919;--ink-2:#666666;--grid:#e7e7e7;--axis:#c2c2c2;--ring:rgba(11,11,11,.10);
--s1:#257de0;--s2:#f47230;--s3:#00b894;--s4:#f2a600;--s-other:#8c8c8c;--warn:#fbb315;}
@media (prefers-color-scheme:dark){:root:where(:not([data-theme="light"])) .viz-root{color-scheme:dark;--page:#0b0b0b;--surface:#191919;--ink:#efefef;--ink-2:#9c9c9c;--grid:#303030;--axis:#474747;--ring:rgba(255,255,255,.10);
--s1:#338ced;--s2:#e76624;--s3:#00a888;--s4:#d28e05;--s-other:#7a7a7a;}}
:root[data-theme="dark"] .viz-root{color-scheme:dark;--page:#0b0b0b;--surface:#191919;--ink:#efefef;--ink-2:#9c9c9c;--grid:#303030;--axis:#474747;--ring:rgba(255,255,255,.10);
--s1:#338ced;--s2:#e76624;--s3:#00a888;--s4:#d28e05;--s-other:#7a7a7a;}
*{box-sizing:border-box}
body{margin:0}
.viz-root{font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--page);color:var(--ink);padding:24px;min-height:100vh}
.wrap{max-width:1120px;margin:0 auto}
header{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:12px;margin-bottom:16px}
h1{font-size:20px;margin:0}
.sub{color:var(--ink-2);font-size:13px}
.seg{display:inline-flex;border:1px solid var(--ring);border-radius:8px;overflow:hidden;background:var(--surface)}
.seg button{font:inherit;border:0;background:transparent;color:var(--ink-2);padding:6px 14px;cursor:pointer}
.seg button[aria-pressed="true"]{color:var(--ink);font-weight:600;background:var(--grid)}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:12px}
.tile,.card{background:var(--surface);border:1px solid var(--ring);border-radius:12px;padding:16px}
.tile .label{color:var(--ink-2);font-size:13px}
.tile .value{font-size:28px;font-weight:600;margin-top:4px}
.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:12px;margin-top:12px}
.card h2{font-size:15px;margin:0 0 2px}
.card .sub{margin-bottom:10px}
.legend{display:flex;flex-wrap:wrap;gap:14px;color:var(--ink-2);font-size:12px;margin:4px 0 8px}
.legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;vertical-align:-1px}
svg text{fill:var(--ink-2);font-size:11px}
svg .val{fill:var(--ink);font-variant-numeric:tabular-nums}
.empty{color:var(--ink-2);padding:20px 0}
details{margin-top:8px;color:var(--ink-2);font-size:12px}
table{border-collapse:collapse;width:100%;margin-top:6px;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:4px 8px;border-bottom:1px solid var(--grid);color:var(--ink)}
th{color:var(--ink-2);font-weight:500}
td.n,th.n{text-align:right}
.warn{border-left:3px solid var(--warn);padding:6px 10px;background:var(--surface);margin-bottom:12px;font-size:13px}
#tip{position:fixed;pointer-events:none;background:var(--surface);color:var(--ink);border:1px solid var(--ring);border-radius:8px;padding:8px 10px;font-size:12px;box-shadow:0 4px 16px rgba(0,0,0,.12);display:none;z-index:9;max-width:280px}
#tip b{display:block;margin-bottom:2px}
.hit{fill:transparent;cursor:default}
@media (forced-colors:active){.mark{forced-color-adjust:none}}
`;

const SCRIPT = String.raw`
(function(){
const S=JSON.parse(document.getElementById('usage-data').textContent);
const ORDER=${JSON.stringify(PROVIDER_ORDER)};
const COLOR=p=>{const i=ORDER.indexOf(p);return i<0?'var(--s-other)':'var(--s'+(i+1)+')';};
const NS='http://www.w3.org/2000/svg';
const usd=n=>'$'+Number(n||0).toFixed(2);
const num=n=>Number(n||0).toLocaleString('en-US');
const short=n=>{n=Number(n||0);if(n>=1e9)return (n/1e9).toFixed(1)+'B';if(n>=1e6)return (n/1e6).toFixed(1)+'M';if(n>=1e3)return (n/1e3).toFixed(1)+'k';return String(Math.round(n));};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const tip=document.getElementById('tip');
function showTip(e,html){tip.innerHTML=html;tip.style.display='block';const x=Math.min(e.clientX+14,innerWidth-tip.offsetWidth-8);const y=Math.min(e.clientY+14,innerHeight-tip.offsetHeight-8);tip.style.left=x+'px';tip.style.top=y+'px';}
function hideTip(){tip.style.display='none';}
function el(tag,attrs,parent){const n=document.createElementNS(NS,tag);for(const k in attrs)n.setAttribute(k,attrs[k]);if(parent)parent.appendChild(n);return n;}
// Bar with 4px rounding on the free end only (top for columns, right for rows).
function colPath(x,y,w,h,r){r=Math.min(r,w/2,h);return 'M'+x+','+(y+h)+'V'+(y+r)+'Q'+x+','+y+' '+(x+r)+','+y+'H'+(x+w-r)+'Q'+(x+w)+','+y+' '+(x+w)+','+(y+r)+'V'+(y+h)+'Z';}
function rowPath(x,y,w,h,r){r=Math.min(r,h/2,w);return 'M'+x+','+y+'H'+(x+w-r)+'Q'+(x+w)+','+y+' '+(x+w)+','+(y+r)+'V'+(y+h-r)+'Q'+(x+w)+','+(y+h)+' '+(x+w-r)+','+(y+h)+'H'+x+'Z';}
function niceMax(v){if(v<=0)return 1;const p=Math.pow(10,Math.floor(Math.log10(v)));const m=v/p;return (m<=1?1:m<=2?2:m<=5?5:10)*p;}
function table(headers,rows,numeric){return '<details><summary>Table view</summary><table><thead><tr>'+headers.map((h,i)=>'<th'+(numeric[i]?' class="n"':'')+'>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map((c,i)=>'<td'+(numeric[i]?' class="n"':'')+'>'+esc(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></details>';}

function dailyChart(host){
  const days=[];const end=new Date(S.today+'T00:00:00Z');
  for(let i=29;i>=0;i--){const d=new Date(end);d.setUTCDate(d.getUTCDate()-i);days.push(d.toISOString().slice(0,10));}
  const providers=[...new Set(S.daily.map(r=>r.provider))].sort((a,b)=>{const ia=ORDER.indexOf(a),ib=ORDER.indexOf(b);return (ia<0?99:ia)-(ib<0?99:ib)||a.localeCompare(b);});
  const by={};for(const r of S.daily){(by[r.date]=by[r.date]||{})[r.provider]=r;}
  const totals=days.map(d=>providers.reduce((s,p)=>s+((by[d]||{})[p]?by[d][p].cost:0),0));
  host.innerHTML='';
  if(!totals.some(Boolean)){host.innerHTML='<div class="empty">No spend in the last 30 days.</div>';return;}
  const legend=document.createElement('div');legend.className='legend';
  legend.innerHTML=providers.map(p=>'<span><i style="background:'+COLOR(p)+'"></i>'+esc(p)+'</span>').join('');
  host.appendChild(legend);
  const W=1040,H=220,L=48,R=8,T=10,B=26,pw=W-L-R,ph=H-T-B;
  const svg=el('svg',{viewBox:'0 0 '+W+' '+H,width:'100%',role:'img','aria-label':'Daily cost by agent, last 30 days'},host);
  const max=niceMax(Math.max(...totals));
  for(let i=0;i<=4;i++){const v=max*i/4,y=T+ph-ph*i/4;el('line',{x1:L,x2:W-R,y1:y,y2:y,stroke:i?'var(--grid)':'var(--axis)','stroke-width':1},svg);const t=el('text',{x:L-6,y:y+4,'text-anchor':'end'},svg);t.textContent=usd(v);}
  const slot=pw/days.length,bw=Math.max(4,Math.min(24,slot-4));
  days.forEach((d,i)=>{
    const x=L+i*slot+(slot-bw)/2;let y=T+ph;const segs=providers.filter(p=>(by[d]||{})[p]&&by[d][p].cost>0);
    segs.forEach((p,j)=>{const v=by[d][p].cost;const h=Math.max(1,ph*v/max);y-=h;const top=j===segs.length-1;
      const gap=j>0?2:0; // 2px surface gap between stacked segments
      const hh=Math.max(0.5,h-gap);
      el('path',{class:'mark',d:top?colPath(x,y,bw,hh,4):'M'+x+','+y+'h'+bw+'v'+hh+'h'+(-bw)+'Z',fill:COLOR(p)},svg);});
    const hit=el('rect',{class:'hit',x:L+i*slot,y:T,width:slot,height:ph},svg);
    hit.addEventListener('mousemove',e=>showTip(e,'<b>'+d+' · '+usd(totals[i])+'</b>'+segs.slice().reverse().map(p=>'<span style="color:'+COLOR(p)+'">■</span> '+esc(p)+' '+usd(by[d][p].cost)+' · '+num(by[d][p].calls)+' calls').join('<br>')));
    hit.addEventListener('mouseleave',hideTip);
    if(i%5===4||i===29){const t=el('text',{x:L+i*slot+slot/2,y:H-8,'text-anchor':'middle'},svg);t.textContent=d.slice(5);}
  });
  host.insertAdjacentHTML('beforeend',table(['Date'].concat(providers,['Total']),days.filter((d,i)=>totals[i]>0).map(d=>[d].concat(providers.map(p=>usd((by[d]||{})[p]?by[d][p].cost:0)),[usd(providers.reduce((s,p)=>s+((by[d]||{})[p]?by[d][p].cost:0),0))])),[0].concat(providers.map(()=>1),[1])));
}

function barList(host,items,opts){
  host.innerHTML='';
  if(!items.length){host.innerHTML='<div class="empty">'+esc(opts.empty)+'</div>';return;}
  const rows=items.slice(0,10);const W=520,rowH=26,LBL=170,VAL=70,H=rows.length*rowH+4,pw=W-LBL-VAL;
  const svg=el('svg',{viewBox:'0 0 '+W+' '+H,width:'100%',role:'img','aria-label':opts.title},host);
  const max=Math.max(...rows.map(opts.value))||1;
  el('line',{x1:LBL,x2:LBL,y1:0,y2:H,stroke:'var(--axis)','stroke-width':1},svg);
  rows.forEach((r,i)=>{const y=i*rowH+4,v=opts.value(r),w=Math.max(2,pw*v/max);
    const lab=el('text',{x:LBL-8,y:y+rowH/2+2,'text-anchor':'end'},svg);const name=opts.label(r);lab.textContent=name.length>26?name.slice(0,25)+'…':name;
    el('path',{class:'mark',d:rowPath(LBL,y+3,w,rowH-10,4),fill:opts.color?opts.color(r):'var(--s1)'},svg);
    const t=el('text',{class:'val',x:LBL+w+6,y:y+rowH/2+2},svg);t.textContent=opts.format(v);
    const hit=el('rect',{class:'hit',x:0,y:y,width:W,height:rowH},svg);
    hit.addEventListener('mousemove',e=>showTip(e,'<b>'+esc(name)+'</b>'+opts.tip(r)));hit.addEventListener('mouseleave',hideTip);
  });
  host.insertAdjacentHTML('beforeend',table(opts.headers,items.map(opts.row),opts.numeric));
}

function render(win){
  const w=S.windows[win];
  document.querySelectorAll('.seg button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.win===win)));
  document.getElementById('range').textContent=w.from===w.to?w.from:w.from+' – '+w.to;
  const cov=Object.assign({missing:[],partial:[],scanMissing:[],scanWindowPartial:[],scanPartial:[],invalid:[]},w.coverage||{});
  // No device has trusted data in this window: show no figures rather than a $0.00 that reads as zero spend.
  const noData=(S.devices||[]).length>0&&cov.missing.length===(S.devices||[]).length;
  const tiles=noData?[['Cost','—'],['Calls','—'],['Input tokens (incl. cache)','—'],['Output tokens','—']]:[['Cost',usd(w.totals.cost)],['Calls',num(w.totals.calls)],['Input tokens (incl. cache)',short(w.totals.inputAll)],['Output tokens',short(w.totals.outputTokens)]];
  document.getElementById('coverage').innerHTML=(cov.missing.length?'<div class="warn" role="status">⚠ Incomplete: no trusted token data in this window from '+cov.missing.map(esc).join(', ')+'. Totals leave them out; that is missing, not zero.</div>':'')+(cov.partial.length?'<div class="warn" role="status">⚠ Partly covered: totals include '+cov.partial.map(p=>esc(p.device)+' for '+esc(p.coveredFrom)+'..'+esc(p.coveredTo)+' only').join(', ')+'; their other days are missing, not zero.</div>':'')+(cov.scanMissing.length?'<div class="warn" role="status">⚠ Skill and MCP scan was off or does not reach this window for '+cov.scanMissing.map(esc).join(', ')+'; no skill or MCP counts from them.</div>':'')+(cov.scanWindowPartial.length?'<div class="warn" role="status">⚠ Partly covered: skill and MCP counts include '+cov.scanWindowPartial.map(p=>esc(p.device)+' for '+esc(p.coveredFrom)+'..'+esc(p.coveredTo)+' only').join(', ')+'; their other days are missing, not zero.</div>':'')+(cov.invalid.length?'<div class="warn" role="status">⚠ Incomplete: malformed data left out from '+cov.invalid.map(i=>esc(i.device)).join(', ')+'; counts may be low.</div>':'')+(cov.scanPartial.length?'<div class="warn" role="status">⚠ Partial: some agents\' sessions could not be read on '+cov.scanPartial.map(esc).join(', ')+'; skill and MCP counts may be low.</div>':'');
  document.getElementById('tiles').innerHTML=tiles.map(t=>'<div class="tile"><div class="label">'+t[0]+'</div><div class="value">'+t[1]+'</div></div>').join('');
  barList(document.getElementById('models'),w.models,{title:'Cost by model',empty:'No model usage in this window.',value:r=>r.cost,label:r=>r.model,color:r=>COLOR(r.provider),format:usd,
    tip:r=>esc(r.provider)+'<br>'+num(r.calls)+' calls · '+r.costShare+'% of cost<br>input incl. cache '+short(r.inputAll)+' · output '+short(r.outputTokens),
    headers:['Agent','Model','Calls','Input (incl. cache)','Output','Cost','Share'],numeric:[0,0,1,1,1,1,1],row:r=>[r.provider,r.model,num(r.calls),num(r.inputAll),num(r.outputTokens),usd(r.cost),r.costShare+'%']});
  document.getElementById('models-legend').innerHTML=[...new Set(w.models.map(m=>m.provider))].map(p=>'<span><i style="background:'+COLOR(p)+'"></i>'+esc(p)+'</span>').join('');
  barList(document.getElementById('categories'),w.categories,{title:'Cost by task category',empty:'No task data in this window.',value:r=>r.cost,label:r=>r.category,format:usd,
    tip:r=>num(r.calls)+' calls · '+r.costShare+'% of cost',headers:['Category','Calls','Cost','Share'],numeric:[0,1,1,1],row:r=>[r.category,num(r.calls),usd(r.cost),r.costShare+'%']});
  barList(document.getElementById('skills'),w.skills,{title:'Skill uses',empty:'No skill use found in this window.',value:r=>r.count,label:r=>r.name,format:num,
    tip:r=>num(r.count)+' uses'+(r.experimental?'<br>'+num(r.experimental)+' experimental (Antigravity)':''),headers:['Skill','Uses','Of which experimental'],numeric:[0,1,1],row:r=>[r.name,num(r.count),r.experimental?num(r.experimental):'']});
  barList(document.getElementById('mcp'),w.mcpTools,{title:'MCP tool calls',empty:'No MCP calls found in this window.',value:r=>r.count,label:r=>r.server+' · '+r.tool,format:num,
    tip:r=>num(r.count)+' calls',headers:['Server','Tool','Calls'],numeric:[0,0,1],row:r=>[r.server,r.tool,num(r.count)]});
  try{localStorage.setItem('usage-window',win);}catch(_){}
}
document.querySelectorAll('.seg button').forEach(b=>b.addEventListener('click',()=>render(b.dataset.win)));
dailyChart(document.getElementById('daily'));
let start='7d';try{const s=localStorage.getItem('usage-window');if(S.windows[s])start=s;}catch(_){}
render(start);
})();
`;

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function dataLabel(d) {
  if (!d || d.state === 'none') return 'none';
  if (d.state === 'preserved') return `preserved from ${d.asOf.replace('T', ' ').slice(0, 16)} UTC (${d.window.from} – ${d.window.to}${d.timezone ? `, days in ${d.timezone}` : ''}${d.from ? `, label ${d.from}` : ''})`;
  return 'fresh';
}

function scanLabel(sc) {
  if (!sc) return 'unknown';
  const hosts = Object.entries(sc.hosts || {}).map(([h, st]) => `${h} ${st}`).join(', ');
  return hosts ? `${sc.state} (${hosts})` : sc.state;
}

// notes: warning lines from aggregate.js notes(summary).
function renderHtml(summary, notesList = []) {
  const data = JSON.stringify(summary).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const deviceRows = summary.devices.map(d => {
    const status = d.codeburnStatus || (d.codeburn ? 'ok' : 'missing');
    return `<tr><td>${escapeHtml(d.device)}</td><td>${escapeHtml(String(d.generatedAt).replace('T', ' ').slice(0, 16))} UTC</td><td>${escapeHtml(d.timezone || '')}</td><td>${escapeHtml(`${d.window.from} – ${d.window.to}`)}</td><td>${escapeHtml(status === 'ok' ? 'ok' : `${status}: ${d.codeburnError || ''}`)}</td><td>${escapeHtml(dataLabel(d.data))}</td><td>${escapeHtml(scanLabel(d.scan))}</td></tr>`;
  }).join('');
  const notes = notesList.map(n => `<div class="warn" role="status">⚠ ${escapeHtml(n)}</div>`).join('');
  const asOf = summary.todaySource === 'override' ? `historical view as of ${summary.today}` : `data up to ${summary.today}`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Agent usage</title>
<style>${CSS}</style>
</head>
<body>
<div class="viz-root"><div class="wrap">
<header>
  <div><h1>Agent usage</h1><div class="sub">${summary.devices.length} device(s) · ${escapeHtml(asOf)} · <span id="range"></span></div></div>
  <div class="seg" role="group" aria-label="Time window">
    <button type="button" data-win="today" aria-pressed="false">Today</button>
    <button type="button" data-win="7d" aria-pressed="true">7 days</button>
    <button type="button" data-win="30d" aria-pressed="false">30 days</button>
  </div>
</header>
${notes}
<div id="coverage"></div>
<section class="tiles" id="tiles" aria-label="Totals"></section>
<section class="card"><h2>Daily cost by agent</h2><div class="sub">Last 30 days, all devices</div><div id="daily"></div></section>
<div class="grid2">
  <section class="card"><h2>Cost by model</h2><div class="sub">Bar color is the agent</div><div class="legend" id="models-legend"></div><div id="models"></div></section>
  <section class="card"><h2>Where the spend went</h2><div class="sub">codeburn task category (English keywords)</div><div id="categories"></div></section>
  <section class="card"><h2>Skills</h2><div class="sub">Skill tool runs and SKILL.md reads, top 10; Antigravity counts are experimental</div><div id="skills"></div></section>
  <section class="card"><h2>MCP tools</h2><div class="sub">Calls per server and tool, top 10</div><div id="mcp"></div></section>
</div>
<section class="card" style="margin-top:12px"><h2>Devices</h2><table><thead><tr><th>Device</th><th>Snapshot</th><th>Timezone</th><th>Window</th><th>Last codeburn run</th><th>Token data</th><th>Skill/MCP scan</th></tr></thead><tbody>${deviceRows}</tbody></table></section>
<p class="sub">Generated ${escapeHtml(summary.generatedAt)} by telemetry/usage/aggregate.js. Local file; makes no network requests.</p>
</div></div>
<div id="tip" role="tooltip"></div>
<script type="application/json" id="usage-data">${data}</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

module.exports = { renderHtml, PROVIDER_ORDER };
