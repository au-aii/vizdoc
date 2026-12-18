/* VizDoc renderer: id="docs" の JSON script タグの後に読み込む */
(function(){
const BASE=((document.currentScript&&document.currentScript.src)||"").replace(/[^/]*$/,"");
const CSS=["https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@3.19.0/dist/tabler-icons.min.css","https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css","https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Noto+Sans+JP:wght@400;500;700&display=swap"];
if(!window.__VIZ_INLINE_CSS&&BASE)CSS.push(BASE+"renderer.css");
CSS.forEach(h=>{const l=document.createElement("link");l.rel="stylesheet";l.href=h;document.head.append(l)});
const LIBS=["https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js","https://cdn.jsdelivr.net/npm/dompurify@3.1.6/dist/purify.min.js","https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js","https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.js"];
const load=src=>new Promise(r=>{const s=document.createElement("script");s.src=src;s.onload=s.onerror=r;document.head.append(s)});
(async()=>{for(const s of LIBS)await load(s);main()})();
function main(){
const ICONS=new Set("edit video microphone microphone-off external-link certificate trending-up calendar search key package database server cloud cpu code terminal api brain sparkles bolt target filter adjustments math-function chart-bar chart-line arrows-split arrows-join git-branch git-merge layers-intersect stack-2 box cube puzzle link plug lock shield-check user users message file-text photo eye clock refresh repeat check x alert-triangle info-circle bulb flag rocket settings tool world map building home book school scale list-check route".split(" "));
const TONES=["blue","teal","green","amber","coral","violet","gray"];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const MATH=/\$\$([\s\S]+?)\$\$|\$((?:\\\$|[^$\n])+?)\$/g;
const md=(s,inline)=>{s=String(s||"");const ms=[];
 s=s.replace(MATH,(_,d,i)=>{ms.push([d??i,d!=null]);return `@@M${ms.length-1}@@`});
 let h=window.marked&&window.DOMPurify?DOMPurify.sanitize(inline?marked.parseInline(s):marked.parse(s)):esc(s);
 return h.replace(/@@M(\d+)@@/g,(_,k)=>{const [t,disp]=ms[+k];try{return window.katex?katex.renderToString(t,{displayMode:disp,throwOnError:false}):esc(t)}catch(e){return esc(t)}})};
const tone=t=>TONES.includes(t)?t:"gray";
const pill=(t,c)=>t?`<span class="pill" style="color:var(--${tone(c)});background:var(--${tone(c)}-bg)">${esc(t)}</span>`:"";
const icon=(n,t)=>{const name=ICONS.has(n)?n:"point";const c=tone(t);return `<span class="ic" style="color:var(--${c});background:var(--${c}-bg)"><i class="ti ti-${name}"></i></span>`};
const node=(n,extra="")=>`<div class="card"><div class="hd">${n.icon?icon(n.icon,n.tone):""}<div>${extra}<div class="tt">${esc(n.title)}</div>${n.tag?`<div class="tag">${esc(n.tag)}</div>`:""}${n.label?`<div style="margin-top:6px">${pill(n.label,n.label_tone||"blue")}</div>`:""}</div></div>${n.body?`<div class="bd">${md(n.body,true)}</div>`:""}${n.foot?`<div class="foot">${md(n.foot,true)}</div>`:""}</div>`;
const ARROW_V=`<svg width="14" height="28" viewBox="0 0 14 28"><path d="M7 2V24M2.5 19.5L7 24L11.5 19.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ARROW_H=`<svg width="24" height="14" viewBox="0 0 24 14"><path d="M2 7H20M15.5 2.5L20 7L15.5 11.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const after=[];
const R={
bars:b=>{const mx=b.max||Math.max(...b.items.map(x=>x.value))*1.1;return `<div class="card bars"><div class="bt">${esc(b.title)}</div>${b.subtitle?`<div class="bs">${esc(b.subtitle)}</div>`:""}${b.items.map(x=>`<div class="br"><div class="bh"><span>${esc(x.label)}</span><b>${esc(x.display??(x.value+(b.unit||"")))}</b></div><div class="tr"><div class="fl" style="width:${Math.min(100,x.value/mx*100)}%;background:${x.highlight?"var(--green)":"var(--barbase)"}"></div></div></div>`).join("")}${(b.stats||[]).length?`<div class="stats">${b.stats.map(x=>`<div><div class="sl">${esc(x.label)}</div><div class="sv" style="color:var(--${x.tone?tone(x.tone):"fg"})">${esc(x.value)}</div></div>`).join("")}</div>`:""}${b.source?`<div class="src">${esc(b.source)}</div>`:""}</div>`},
 explore:b=>{const id="ex"+Math.random().toString(36).slice(2,8);after.push(()=>explore(id,b));return `<div class="card bars ex" id="${id}"></div>`},
 plot:b=>{const id="pl"+Math.random().toString(36).slice(2,8);after.push(()=>plot(id,b));return `<div class="card"><div class="plot" id="${id}"></div></div>`},
 heading:b=>`<h2${b.num?' class="num"':""}>${b.num?`<span class="hnum">${esc(b.num)}</span>`:""}${esc(b.text)}</h2>`,
 stepper:b=>{const id="st"+Math.random().toString(36).slice(2,8);after.push(()=>stepper(id,b));return `<div class="card stp" id="${id}"></div>`},
 entity:b=>`<div class="card ent"><div class="top">${ICONS.has(b.icon)?`<i class="ti ti-${b.icon}"></i>`:""}<div><div class="nm">${esc(b.title)}</div>${b.subtitle?`<div class="sb">${esc(b.subtitle)}</div>`:""}${pill(b.label,b.label_tone||"teal")}</div></div><div class="stats">${(b.stats||[]).map(x=>`<div><div class="sl">${esc(x.label)}</div><div class="sv">${esc(x.value)}</div></div>`).join("")}</div>${b.link&&/^https?:\/\//.test(b.link.url)?`<a class="lnk" href="${esc(b.link.url)}" target="_blank" rel="noopener">${esc(b.link.label)}<i class="ti ti-external-link"></i></a>`:""}</div>`,
 text:b=>`<div class="md">${md(b.md)}</div>`,
 cards:b=>{const c=b.columns||Math.min(b.items.length,3);return `<div class="cards" style="grid-template-columns:repeat(${c},minmax(0,1fr))">${b.items.map(i=>node(i)).join("")}</div>`},
 flow:b=>{
  const tooLong=b.steps.length>4||b.steps.some(x=>(x.body||"").length>24||(x.title||"").length>10);
  if(b.direction==="horizontal"&&!tooLong){const cols=b.steps.map(()=> "minmax(0,1fr)").join(" 32px ");return `<div class="hflow" style="grid-template-columns:${cols}">${b.steps.map((s,i)=>(i?`<div class="hconn">${ARROW_H}</div>`:"")+node(s)).join("")}</div>`}
  return `<div class="vflow">${b.steps.map((s,i)=>(i?`<div class="vconn" style="color:var(--muted)">${ARROW_V}</div>`:"")+node(s,`<div class="num">Step ${i+1}</div>`)).join("")}</div>`},
 branch:b=>{const id="br"+Math.random().toString(36).slice(2,8);after.push(()=>wire(id));
  return `<div class="branch" id="${id}"><svg class="wires"></svg><div class="single" data-k="from">${node(b.from)}</div><div class="gap"></div><div class="row" data-k="mid">${b.branches.map(x=>node(x)).join("")}</div>${b.to?`<div class="gap"></div><div class="single" data-k="to">${node(b.to)}</div>`:""}</div>`},
 compare:b=>{const h=b.highlight;const hc=i=>i===h?' class="hl"':"";return `<table class="cmp"><thead><tr>${b.columns.map((c,i)=>`<th${hc(i-1)}>${esc(c)}</th>`).join("")}</tr></thead><tbody>${b.rows.map(r=>`<tr><td>${esc(r.label)}</td>${r.values.map((v,i)=>`<td${hc(i)}>${md(v,true)}</td>`).join("")}</tr>`).join("")}</tbody></table>`},
 image:b=>{const id="im"+Math.random().toString(36).slice(2,8);after.push(()=>img(id,b));return `<figure id="${id}"><div class="frame"><div class="ph"><i class="ti ti-photo"></i>画像を読み込み中</div></div><figcaption>${esc(b.caption||"")}</figcaption></figure>`},
 chart:b=>{const id="ch"+Math.random().toString(36).slice(2,8);after.push(()=>chart(id,b));return `${b.title?`<div class="tt" style="font-weight:600;margin-bottom:8px">${esc(b.title)}</div>`:""}<div class="card"><div class="chart"><canvas id="${id}" role="img" aria-label="${esc(b.title||"chart")}"></canvas></div></div>${b.note?`<div class="note">${esc(b.note)}</div>`:""}`},
 callout:b=>{const m={info:["info-circle","blue"],tip:["bulb","teal"],warn:["alert-triangle","amber"]}[b.tone||"info"]||["info-circle","blue"];return `<div class="callout" style="background:var(--${m[1]}-bg);border-color:transparent">${icon(m[0],m[1])}<div>${b.title?`<div class="tt">${esc(b.title)}</div>`:""}<div class="md">${md(b.md)}</div></div></div>`},
 formula:b=>{const id="fx"+Math.random().toString(36).slice(2,8);after.push(()=>{const el=document.getElementById(id);try{katex.render(b.tex,el,{displayMode:true,throwOnError:false})}catch(e){el.textContent=b.tex}});return `<div class="formula"><div id="${id}">${esc(b.tex)}</div>${b.caption?`<div class="note">${esc(b.caption)}</div>`:""}</div>`},
};

const FN_OK=new Set("x exp log log2 log10 sin cos tan tanh sqrt abs pow min max PI E".split(" "));
function compile(expr){const ids=String(expr).match(/[A-Za-z_][A-Za-z0-9_]*/g)||[];
 if(ids.some(t=>!FN_OK.has(t))||/[^0-9A-Za-z_+\-*/^().,\s]/.test(expr))throw new Error("bad expr");
 return new Function("x","const {exp,log,log2,log10,sin,cos,tan,tanh,sqrt,abs,pow,min,max,PI,E}=Math;return ("+expr.replace(/\^/g,"**")+");")}
function nice(lo,hi,n=4){const r=hi-lo||1,st0=r/n,m=10**Math.floor(Math.log10(st0)),st=[1,2,2.5,5,10].map(k=>k*m).find(k=>k>=st0);return{lo:Math.floor(lo/st)*st,hi:Math.ceil(hi/st)*st,st}}
function plot(id,b){const el=document.getElementById(id);const css=getComputedStyle(document.body);const C=v=>css.getPropertyValue(v).trim();
 const fns=(b.fns||[]).map(f=>{try{return{...f,f:compile(f.fn)}}catch(e){return null}}).filter(Boolean);if(!fns.length){el.textContent="式を読めませんでした";return}
 const [x0,x1]=b.domain||[-2,2];const W=680,k=Math.max(1,Math.min(2,W/(el.clientWidth||W)*0.75)),H=b.height||400,L=Math.round(56*k),R=24,T=24,B=Math.round(64*k),FS=n=>Math.round(n*k);
 let ys=[];fns.forEach(f=>{for(let i=0;i<=200;i++){const y=f.f(x0+(x1-x0)*i/200);if(isFinite(y))ys.push(y)}});
 const yr=nice(b.yrange?b.yrange[0]:Math.min(0,...ys),b.yrange?b.yrange[1]:Math.max(...ys));
 const X=x=>L+(x-x0)/(x1-x0)*(W-L-R),Y=y=>T+(yr.hi-y)/(yr.hi-yr.lo)*(H-T-B);
 const tones={blue:"#2f6fed",teal:"#3f8f86",green:"#3b8f45",amber:"#c98a10",coral:"#d0603a",violet:"#6a4ce2",gray:"#8f8f8f"};
 let g="";for(let v=yr.lo;v<=yr.hi+1e-9;v+=yr.st){g+=`<line x1="${L}" x2="${W-R}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C("--line")}" stroke-width="1.2"/><text x="${L-14}" y="${Y(v)}" text-anchor="end" dominant-baseline="central" font-size="${FS(17)}" fill="${C("--fg")}">${+v.toFixed(6)}</text>`}
 const xt=b.xticks||(()=>{const r=nice(x0,x1,4),a=[];for(let v=r.lo;v<=x1+1e-9;v+=r.st)if(v>=x0-1e-9)a.push(+v.toFixed(6));return a})();
 xt.forEach(v=>g+=`<text x="${X(v)}" y="${Y(yr.lo)+FS(30)}" text-anchor="middle" font-size="${FS(18)}" fill="${C("--fg")}">${v}</text>`);
 g+=`<line x1="${L-4}" x2="${W-R+4}" y1="${Y(Math.max(yr.lo,0))}" y2="${Y(Math.max(yr.lo,0))}" stroke="${C("--muted")}" stroke-width="1.5"/>`;
 if(x0<0&&x1>0)g+=`<line x1="${X(0)}" x2="${X(0)}" y1="${T}" y2="${Y(yr.lo)}" stroke="${C("--muted")}" stroke-width="1.5" stroke-dasharray="6 5" opacity=".7"/>`;
 if(b.xlabel)g+=`<text x="${W-R}" y="${H-6}" text-anchor="end" font-size="${FS(18)}" fill="${C("--fg")}">${esc(b.xlabel)}</text>`;
 const lab=[];fns.forEach((f,k)=>{const col=tones[f.tone]||tones.teal;let d="",pen=false;
  for(let i=0;i<=300;i++){const x=x0+(x1-x0)*i/300,y=f.f(x);if(!isFinite(y)||y<yr.lo-1e-9||y>yr.hi+1e-9){pen=false;continue}d+=(pen?"L":"M")+X(x).toFixed(1)+" "+Y(y).toFixed(1);pen=true}
  g+=`<path d="${d}" fill="none" stroke="${col}" stroke-width="${FS(4)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  (k===0?b.points||[]:[]).forEach(x=>{const y=f.f(x);if(isFinite(y))g+=`<circle cx="${X(x)}" cy="${Y(y)}" r="${FS(7)}" fill="${col}" stroke="${C("--card")}" stroke-width="2"/>`});
  if(f.label){let lx=x1,ly=f.f(x1);if(ly>yr.hi){for(let i=300;i>=0;i--){const x=x0+(x1-x0)*i/300;if(f.f(x)<=yr.hi){lx=x;ly=f.f(x);break}}}lab.push({col,text:f.label,l:X(lx)/W*100,t:Y(ly)/H*100})}});
 (b.annotations||[]).forEach(a=>{const y=a.y??fns[0].f(a.x);g+=`<text x="${X(a.x)+14}" y="${Y(y)-14}" font-size="${FS(18)}" fill="${C("--fg")}">${esc(a.text)}</text>`});
 el.innerHTML=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(fns.map(f=>f.label||f.fn).join(", "))}">${g}</svg>`+lab.map(o=>`<div class="flab" style="left:calc(${o.l}% - 30px);top:calc(${o.t}% - 4px);color:${o.col}">${md(o.text,true)}</div>`).join("")+
  (b.table&&b.points?`<div class="map" style="grid-template-columns:repeat(${b.points.length},1fr);padding:0 ${R/W*100}% 0 ${L/W*100}%">${b.points.map(x=>`<div>${x}<br>&darr;<b>${(+fns[0].f(x)).toFixed(b.decimals??2)}</b></div>`).join("")}</div>`:"")}

function explore(id,b){const el=document.getElementById(id);const ps=(b.params||[]).filter(p=>/^[A-Za-z]\w*$/.test(p.name)&&!FN_OK.has(p.name));
 const vals={};ps.forEach(p=>vals[p.name]=p.value??p.min);
 const dec=p=>Math.max(0,-Math.floor(Math.log10(p.step||1)));
 const sub=e=>ps.reduce((s,p)=>s.replace(new RegExp(`\\b${p.name}\\b`,"g"),`(${vals[p.name]})`),String(e));
 const ev=e=>{try{return compile(sub(e))(0)}catch(_){return NaN}};
 el.innerHTML=`${b.title?`<div class="bt">${esc(b.title)}</div>`:""}${b.subtitle?`<div class="bs">${md(b.subtitle,true)}</div>`:""}`+
  ps.map(p=>`<label class="prm"><span>${md(p.label||p.name,true)}</span><input type="range" min="${p.min}" max="${p.max}" step="${p.step||((p.max-p.min)/100)}" value="${vals[p.name]}" data-n="${p.name}"><b data-o="${p.name}">${(+vals[p.name]).toFixed(dec(p))}</b></label>`).join("")+`<div class="out"></div>${b.note?`<div class="rd">${md(b.note,true)}</div>`:""}`;
 const out=el.querySelector(".out");
 const draw=()=>{let h="";
  if(b.bars){let v=b.bars.items.map(it=>ev(it.expr));if(b.bars.normalize){const t=v.reduce((a,c)=>a+c,0);v=v.map(x=>x/t)}
   const sc=b.bars.scale??(b.bars.normalize?100:1),vs=v.map(x=>x*sc),mx=b.bars.max??(b.bars.normalize?100:Math.max(...vs)*1.1),top=Math.max(...vs);
   h+=b.bars.items.map((it,i)=>`<div class="br"><div class="bh"><span>${md(it.label,true)}</span><b>${isFinite(vs[i])?vs[i].toFixed(b.bars.decimals??1)+(b.bars.unit??(b.bars.normalize?"%":"")):"-"}</b></div><div class="tr"><div class="fl" style="width:${Math.max(0,Math.min(100,vs[i]/mx*100))}%;background:${vs[i]===top?"var(--green)":"var(--barbase)"}"></div></div></div>`).join("")}
  if(b.plot)h+=`<div class="plot" id="${id}p" style="margin-top:12px"></div>`;
  out.innerHTML=h;if(b.plot)plot(id+"p",{...b.plot,fns:b.plot.fns.map(f=>({...f,fn:sub(f.fn)}))})};
 el.addEventListener("input",e=>{const n=e.target.dataset.n;if(!n)return;vals[n]=+e.target.value;const p=ps.find(x=>x.name===n);el.querySelector(`[data-o="${n}"]`).textContent=(+e.target.value).toFixed(dec(p));draw()});draw()}
function stepper(id,b){const el=document.getElementById(id);let i=0;const n=b.steps.length;
 const draw=()=>{const x=b.steps[i];el.innerHTML=`<div class="tabs">${b.steps.map((y,j)=>`<button class="tab${j===i?" on":""}" data-j="${j}">${esc(y.tab)}</button>`).join("")}</div>
  <div class="meta">${x.icon&&ICONS.has(x.icon)?`<i class="ti ti-${x.icon}"></i>`:""}${pill(x.label,x.label_tone||"teal")}</div>
  ${x.kicker?`<div class="kick">${esc(x.kicker)}</div>`:""}${x.quote?`<div class="quote">${md(x.quote,true)}</div>`:""}
  ${x.body?`<div class="sbody md">${md(x.body,true)}</div>`:""}${x.note?`<div class="note sbody">${md(x.note,true)}</div>`:""}
  <div class="nav"><button class="btn ghost" data-d="-1" ${i===0?"disabled":""}>戻る</button><span class="cnt">${i+1} / ${n}</span><button class="btn solid" data-d="1" ${i===n-1?"disabled":""}>次へ<i class="ti ti-arrow-right"></i></button></div>`};
 el.addEventListener("click",e=>{const t=e.target.closest("button");if(!t||t.disabled)return;if(t.dataset.j!==undefined)i=+t.dataset.j;else i=Math.max(0,Math.min(n-1,i+ +t.dataset.d));draw()});draw()}
function wire(id){const root=document.getElementById(id);if(!root)return;const svg=root.querySelector("svg.wires");const box=root.getBoundingClientRect();const css=getComputedStyle(document.body);const stroke=css.getPropertyValue("--muted")||"#999";
 const rc=el=>{const r=el.getBoundingClientRect();return{cx:r.left+r.width/2-box.left,top:r.top-box.top,bot:r.bottom-box.top}};
 const from=root.querySelector('[data-k="from"] .card'),to=root.querySelector('[data-k="to"] .card'),mids=[...root.querySelectorAll('[data-k="mid"] .card')];
 const path=(x0,y0,x1,y1,head)=>{const my=(y0+y1)/2,r=Math.min(10,Math.abs(x1-x0)/2);let d;
  if(Math.abs(x1-x0)<1)d=`M${x0} ${y0}V${y1}`;else{const s=x1>x0?1:-1;d=`M${x0} ${y0}V${my-r}Q${x0} ${my} ${x0+s*r} ${my}H${x1-s*r}Q${x1} ${my} ${x1} ${my+r}V${y1}`}
  return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`+(head?`<path d="M${x1-4.5} ${y1-5}L${x1} ${y1-0.5}L${x1+4.5} ${y1-5}" fill="none" stroke="${stroke}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`:"")};
 let out="";const f=rc(from);mids.forEach(m=>{const b=rc(m);out+=path(f.cx,f.bot+2,b.cx,b.top-2,true)});
 if(to){const t=rc(to);mids.forEach(m=>{const b=rc(m);out+=path(b.cx,b.bot+2,t.cx,t.top-2,true)})}
 svg.innerHTML=out}
async function img(id,b){const fig=document.getElementById(id);const frame=fig.querySelector(".frame");const cap=fig.querySelector("figcaption");
 const show=(src,credit)=>{frame.innerHTML="";const im=new Image();im.src=src;im.alt=b.caption||b.query||"";im.onerror=()=>fail();frame.append(im);if(credit)cap.insertAdjacentHTML("beforeend",` <a href="${esc(credit)}" target="_blank" rel="noopener">出典</a>`)};
 const fail=()=>{frame.innerHTML=`<div class="ph"><i class="ti ti-photo-off"></i>画像が見つかりませんでした${b.query?`（${esc(b.query)}）`:""}</div>`};
 if(b.url)return show(b.url,b.credit);
 try{const u="https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=1&prop=imageinfo&iiprop=url&iiurlwidth=900&gsrsearch="+encodeURIComponent(b.query+" filetype:bitmap|drawing");
  const j=await (await fetch(u)).json();const p=j.query&&Object.values(j.query.pages)[0];if(!p)return fail();const ii=p.imageinfo[0];show(ii.thumburl||ii.url,ii.descriptionurl)}catch(e){fail()}}
function chart(id,b){if(!window.Chart)return;const dark=matchMedia("(prefers-color-scheme: dark)").matches;const pal=["#2f6fed","#f47230","#00b894","#f2a600"];const grid=dark?"#3a3a3a":"#ececec",tick=dark?"#b4b4b4":"#5d5d5d";
 new Chart(document.getElementById(id),{type:b.kind,data:{labels:b.labels,datasets:b.series.map((s,i)=>({label:s.name,data:s.data,backgroundColor:pal[i],borderColor:pal[i],borderRadius:6,maxBarThickness:28,borderWidth:b.kind==="line"?2:0,tension:.3,pointRadius:3}))},
  options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:b.series.length>1,labels:{color:tick,boxWidth:10,boxHeight:10}},tooltip:{callbacks:{label:c=>`${c.dataset.label}: ${c.parsed.y}${b.unit||""}`}}},
   scales:{x:{grid:{display:false},ticks:{color:tick}},y:{grid:{color:grid},border:{display:false},ticks:{color:tick,callback:v=>v+(b.unit||"")}}}}})}
function render(doc,label){const blocks=(doc.blocks||[]).map(b=>{const f=R[b.type];return f?`<div class="blk">${f(b)}</div>`:`<div class="blk note">未対応ブロック: ${esc(b.type)}</div>`}).join("");
 return `<section class="pane">${label?`<span class="label">${esc(label)}</span>`:""}<h1>${esc(doc.title)}</h1>${blocks}</section>`}
let docs=JSON.parse(document.getElementById("docs").textContent);if(!Array.isArray(docs))docs=[{doc:docs}];
let root=document.getElementById("root");if(!root){root=document.createElement("div");root.id="root";root.className="wrap";document.body.append(root)}root.style.gridTemplateColumns=`repeat(${docs.length},minmax(0,1fr))`;
root.innerHTML=docs.map(d=>render(d.doc,docs.length>1?d.label:"")).join("");
const run=()=>after.forEach(f=>f());
(document.fonts?document.fonts.ready:Promise.resolve()).then(run);
let t;addEventListener("resize",()=>{clearTimeout(t);t=setTimeout(()=>{document.querySelectorAll(".branch").forEach(b=>wire(b.id));document.querySelectorAll(".ex input").forEach(i=>i.dispatchEvent(new Event("input",{bubbles:true})))},100)});

}
})();
