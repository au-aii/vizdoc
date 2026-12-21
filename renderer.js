/* VizDoc renderer: id="docs" の JSON script タグの後に読み込む。
   設定（任意）: <script src=".../renderer.js" data-image-search="on" data-fonts="off" data-image-hosts="upload.wikimedia.org,example.com">
   または読み込み前に window.VIZDOC_CONFIG = {imageSearch:true, fonts:false, imageHosts:["example.com"]} */
(function(G){
"use strict";

/* ---------- DOM を使わない部分（node のテストからも使う） ---------- */
const FUNCS={exp:Math.exp,log:Math.log,log2:Math.log2,log10:Math.log10,sin:Math.sin,cos:Math.cos,tan:Math.tan,tanh:Math.tanh,sqrt:Math.sqrt,abs:Math.abs,pow:Math.pow,min:Math.min,max:Math.max};
const CONSTS={PI:Math.PI,E:Math.E};
const RESERVED=new Set([...Object.keys(FUNCS),...Object.keys(CONSTS)]);
const MAX_EXPR=300,MAX_DEPTH=40;

/* 式を制限付きで読む。使えるのは数値・+ - * / ^（** も可）・括弧・FUNCS・CONSTS・vars に挙げた変数だけ。
   動的なコード実行はしない。返り値は env（{x:1, T:0.5}）を受けて数値を返す関数。 */
function compileExpr(src,vars){
 src=String(src??"");if(src.length>MAX_EXPR)throw new Error(`式が長すぎる（${MAX_EXPR}文字まで）`);
 const allowed=new Set(vars||["x"]);const toks=[];const re=/\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(\*\*|[-+*/^(),]))/y;
 let m,pos=0;while(pos<src.length){re.lastIndex=pos;m=re.exec(src);if(!m){if(/^\s*$/.test(src.slice(pos)))break;throw new Error(`使えない文字: "${src[pos]}"（${pos+1}文字目）`)}pos=re.lastIndex;
  if(m[1]!==undefined)toks.push({k:"n",v:parseFloat(m[1])});else if(m[2]!==undefined)toks.push({k:"id",v:m[2]});else toks.push({k:"op",v:m[3]==="**"?"^":m[3]})}
 let i=0,depth=0;const peek=()=>toks[i],take=()=>toks[i++];
 const expect=v=>{const t=take();if(!t||t.v!==v)throw new Error(`"${v}" がない`)};
 const deeper=f=>{if(++depth>MAX_DEPTH)throw new Error("式の入れ子が深すぎる");try{return f()}finally{depth--}};
 const sum=()=>deeper(()=>{let a=prod();for(;;){const t=peek();if(t&&t.k==="op"&&(t.v==="+"||t.v==="-")){take();const b=prod(),l=a;a=t.v==="+"?e=>l(e)+b(e):e=>l(e)-b(e)}else return a}});
 const prod=()=>{let a=unary();for(;;){const t=peek();if(t&&t.k==="op"&&(t.v==="*"||t.v==="/")){take();const b=unary(),l=a;a=t.v==="*"?e=>l(e)*b(e):e=>l(e)/b(e)}else return a}};
 const unary=()=>deeper(()=>{const t=peek();if(t&&t.k==="op"&&(t.v==="-"||t.v==="+")){take();const a=unary();return t.v==="-"?e=>-a(e):a}return power()});
 const power=()=>{const a=atom();const t=peek();if(t&&t.k==="op"&&t.v==="^"){take();const b=unary();return e=>Math.pow(a(e),b(e))}return a};
 const atom=()=>{const t=take();if(!t)throw new Error("式が途中で終わっている");
  if(t.k==="n"){const v=t.v;return()=>v}
  if(t.k==="op"&&t.v==="("){const a=sum();expect(")");return a}
  if(t.k==="id"){const n=peek();
   if(n&&n.v==="("){const f=FUNCS.hasOwnProperty(t.v)?FUNCS[t.v]:null;if(!f)throw new Error(`使えない関数: ${t.v}`);take();const args=[];if(peek()&&peek().v===")")throw new Error(`${t.v}() に引数がない`);
    for(;;){args.push(sum());const s=take();if(!s)throw new Error('")" がない');if(s.v===")")break;if(s.v!==",")throw new Error(`"${s.v}" は使えない位置`)}
    return e=>f(...args.map(g=>g(e)))}
   if(CONSTS.hasOwnProperty(t.v)){const v=CONSTS[t.v];return()=>v}
   if(FUNCS.hasOwnProperty(t.v))throw new Error(`${t.v} は関数なので ${t.v}(...) と書く`);
   if(!allowed.has(t.v))throw new Error(`使えない名前: ${t.v}（使えるのは ${[...allowed].join(", ")} と関数）`);
   const name=t.v;return e=>+e[name]}
  throw new Error(`"${t.v}" は使えない位置`)};
 if(!toks.length)throw new Error("式が空");
 const f=sum();if(i<toks.length)throw new Error(`"${toks[i].v}" は使えない位置`);return f}

const num=(v,d)=>{const n=typeof v==="number"?v:typeof v==="string"&&v.trim()!==""?Number(v):NaN;return Number.isFinite(n)?n:d};
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const int=(v,d,lo,hi)=>clamp(Math.round(num(v,d)),lo,hi);

/* URL の方針は1か所: リンクは https だけ。画像は https（imageHosts があればその中だけ）か、埋め込み済みの data:image/... */
function linkUrl(u){const s=String(u??"").trim();if(!/^https:\/\/[^\s/?#]+/i.test(s)||/[\s<>"'`\\]/.test(s))return "";try{const x=new URL(s);return x.protocol==="https:"&&x.hostname?x.href:""}catch(_){return ""}}
const DATA_IMG=/^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i;
function imgUrl(u,hosts){const s=String(u??"").trim();if(DATA_IMG.test(s))return s;const h=linkUrl(s);if(!h)return "";
 if(hosts&&hosts.length){const host=new URL(h).hostname.toLowerCase();if(!hosts.some(x=>{x=String(x).toLowerCase();return host===x||host.endsWith("."+x)}))return ""}return h}

/* 太字の端の全角記号: **組合せ汎化（OOD）**の は CommonMark では太字にならないので、記号を外に出す。
   boldfix.py と同じ処理（tests/boldfix-cases.json を両方で回す） */
const BF_PAREN={"（":"）","(":")","［":"］","[":"]","〔":"〕","｛":"｝","{":"}"},BF_QUOTE={"「":"」","『":"』","【":"】","“":"”","‘":"’","《":"》","〈":"〉","«":"»"};
const BF_KEEP=new Set("`$\\<>~_*|");
const BF_OPEN={...BF_PAREN,...BF_QUOTE},BF_CLOSE=Object.fromEntries(Object.entries(BF_OPEN).map(([a,b])=>[b,a])),BF_PCLOSE=new Set(Object.values(BF_PAREN));
const bfWs=c=>c==null||"\t\n\f\r".includes(c)||/^\p{Zs}$/u.test(c),bfP=c=>c!=null&&/^[\p{P}\p{S}]$/u.test(c),bfL=c=>!bfWs(c)&&!bfP(c);
const bfLeft=(p,n)=>!bfWs(n)&&(!bfP(n)||bfWs(p)||bfP(p)),bfRight=(p,n)=>!bfWs(p)&&(!bfP(p)||bfWs(n)||bfP(n));
const bfMatch=(s,i,dir)=>{const a=s[i],b=dir>0?BF_OPEN[a]:BF_CLOSE[a];let d=0;for(let j=i;j>=0&&j<s.length;j+=dir){if(s[j]===a)d++;else if(s[j]===b&&--d===0)return j}return null};
const bfPlain=c=>bfP(c)&&!(c in BF_OPEN)&&!(c in BF_CLOSE);
function bfTail(t){const c=t.at(-1);let cut;if(c in BF_CLOSE){const k=bfMatch(t,t.length-1,-1);if(k===0)return [t,""];cut=k!=null&&BF_PCLOSE.has(c)?k:t.length-1}
 else{cut=t.length;while(cut>0&&bfPlain(t[cut-1]))cut--}while(cut>0&&bfWs(t[cut-1]))cut--;return [t.slice(0,cut),t.slice(cut)]}
function bfHead(t){const c=t[0];let cut;if(c in BF_OPEN){const k=bfMatch(t,0,1);if(k===t.length-1)return [t,""];cut=k!=null&&c in BF_PAREN?k+1:1}
 else{cut=0;while(cut<t.length&&bfPlain(t[cut]))cut++}while(cut<t.length&&bfWs(t[cut]))cut++;return [t.slice(cut),t.slice(0,cut)]}
function bfSpan(before,inner,after){const p=before?before.at(-1):null,f=after?after[0]:null;
 const ob=inner&&bfP(inner[0])&&bfL(p),cb=inner&&bfP(inner.at(-1))&&bfL(f);if(!ob&&!cb)return null;
 let h="",t="",n=inner;if(cb)[n,t]=bfTail(n);if(ob&&n){let x;[n,x]=bfHead(n);h=x}
 if(((cb&&!t)||(ob&&!h))&&n&&n[0] in BF_OPEN&&bfMatch(n,0,1)===n.length-1){h+=n[0];t=n.at(-1)+t;n=n.slice(1,-1)}
 if(!n||bfWs(n[0])||bfWs(n.at(-1)))return null;
 const mv=h+t;if([...mv].some(c=>BF_KEEP.has(c))||n.endsWith("\\")||((inner.includes("](")||inner.includes("]["))&&/[\[\]()]/.test(mv)))return null;
 if(![...(h+t+(p||"")+(f||""))].some(c=>c.codePointAt(0)>127))return null;
 const bh=before+h,ta=t+after;if(!(bfLeft(bh?bh.at(-1):null,n[0])&&bfRight(n.at(-1),ta?ta[0]:null)))return null;return [h,n,t]}
function bfCode(line){const m=new Array(line.length).fill(false);let i=0;while(i<line.length){if(line[i]!=="`"){i++;continue}
 let j=i;while(j<line.length&&line[j]==="`")j++;const n=j-i;let k=j;
 for(;;){k=line.indexOf("`".repeat(n),k);if(k<0)break;let e=k;while(e<line.length&&line[e]==="`")e++;if(e-k===n)break;k=e}
 if(k<0){i=j;continue}for(let x=i;x<k+n;x++)m[x]=true;i=k+n}return m}
function bfLine(line){const mask=bfCode(line),runs=[];for(const m of line.matchAll(/\*+/g)){if(mask[m.index])continue;
 if(m[0].length!==2||(m.index>0&&line[m.index-1]==="\\"))return line;runs.push(m.index)}
 if(!runs.length||runs.length%2)return line;
 for(let q=runs.length-2;q>=0;q-=2){const a=runs[q],b=runs[q+1],r=bfSpan(line.slice(0,a),line.slice(a+2,b),line.slice(b+2));
  if(r)line=line.slice(0,a)+r[0]+"**"+r[1]+"**"+r[2]+line.slice(b+2)}return line}
function fixBold(text){text=String(text??"");if(!text.includes("**"))return text;const lines=text.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g)||[];
 const out=[];let fence=null,i=0;
 if(lines.length&&lines[0].replace(/[\r\n]+$/,"")==="---"){for(let j=1;j<lines.length;j++)if(["---","..."].includes(lines[j].replace(/[\r\n]+$/,""))){out.push(...lines.slice(0,j+1));i=j+1;break}}
 for(const line of lines.slice(i)){const body=line.replace(/[\r\n]+$/,""),eol=line.slice(body.length),m=body.match(/^ {0,3}(`{3,}|~{3,})/);
  if(fence){if(m&&m[1][0]===fence[0]&&m[1].length>=fence.length&&!body.slice(m[0].length).trim())fence=null;out.push(line)}
  else if(m&&!(m[1][0]==="`"&&body.slice(m[0].length).includes("`"))){fence=m[1];out.push(line)}
  else out.push(body.includes("**")?bfLine(body)+eol:line)}
 return out.join("")}

/* JSON の読み込み。JSONL は format="jsonl" のときだけ。壊れた JSON は黙って捨てずに位置つきで返す */
/* ブラウザによってはエラー文に位置が出ないので、最初に壊れている位置を自分で探す */
function jsonBadIndex(s){let i=0;const ws=()=>{while(i<s.length&&" \t\n\r".includes(s[i]))i++};
 const str=()=>{i++;while(i<s.length){const c=s[i];if(c==='"'){i++;return}if(c==="\\"){i++;if(s[i]==="u"){if(!/^[0-9a-fA-F]{4}$/.test(s.slice(i+1,i+5)))throw i;i+=5}else{if(!'"\\/bfnrt'.includes(s[i]))throw i;i++}}else{if(c<" ")throw i;i++}}throw i};
 const val=()=>{ws();const c=s[i];
  if(c==="{"){i++;ws();if(s[i]==="}"){i++;return}for(;;){ws();if(s[i]!=='"')throw i;str();ws();if(s[i]!==":")throw i;i++;val();ws();if(s[i]===","){i++;continue}if(s[i]==="}"){i++;return}throw i}}
  if(c==="["){i++;ws();if(s[i]==="]"){i++;return}for(;;){val();ws();if(s[i]===","){i++;continue}if(s[i]==="]"){i++;return}throw i}}
  if(c==='"')return str();
  const m=/^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(s.slice(i));if(!m)throw i;i+=m[0].length};
 try{val();ws();return i<s.length?i:-1}catch(p){return typeof p==="number"?p:-1}}
function jsonErrorAt(text,err){const msg=String(err&&err.message||err);let line,col;const p=jsonBadIndex(text);
 if(p>=0){const pre=text.slice(0,p).split("\n");line=pre.length;col=pre[pre.length-1].length+1}
 return {message:msg,line,col}}
function parseDocs(text,format){text=String(text??"").trim();const errors=[];
 if(!text)return {docs:[],errors:[{message:"VizDoc JSON が空です"}]};
 if(format==="jsonl"){const doc={title:"",blocks:[]};text.split(/\n/).forEach((l,k)=>{l=l.trim();if(!l)return;let o;try{o=JSON.parse(l)}catch(e){errors.push({message:`${k+1}行目を JSON として読めない: ${e.message}`,line:k+1});return}
   if(o&&typeof o==="object"&&typeof o.type==="string")doc.blocks.push(o);else if(o&&typeof o==="object"){if(typeof o.title==="string")doc.title=o.title;if(Array.isArray(o.sources))doc.sources=o.sources;if(Array.isArray(o.blocks))doc.blocks.push(...o.blocks)}});
  return {docs:[{label:"",doc}],errors}}
 let j;try{j=JSON.parse(text)}catch(e){const at=jsonErrorAt(text,e);return {docs:[],errors:[{...at,message:"JSON として読めない: "+at.message}]}}
 const list=Array.isArray(j)?j:[{doc:j}];const docs=[];
 list.forEach((x,k)=>{const d=x&&x.doc;const at=list.length>1?`[${k}] `:"";if(!d||typeof d!=="object"||Array.isArray(d)){errors.push({message:`${at}ルートは {"title":...,"blocks":[...]} のオブジェクトにする`});return}
  if(!Array.isArray(d.blocks)){errors.push({message:`${at}blocks（配列）がない`});return}
  docs.push({label:typeof x.label==="string"?x.label:"",doc:d})});
 return {docs,errors}}

const CORE={compileExpr,linkUrl,imgUrl,parseDocs,num,int,fixBold};
if(typeof document==="undefined"){G.VizDocCore=CORE;return}

/* ---------- ここからブラウザ ---------- */
/*ICONS*/const ICON_DATA={"edit":"<path d=\"M7 7h-1a2 2 0 0 0 -2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2 -2v-1\"/><path d=\"M20.385 6.585a2.1 2.1 0 0 0 -2.97 -2.97l-8.415 8.385v3h3l8.385 -8.415z\"/><path d=\"M16 5l3 3\"/>","video":"<path d=\"M15 10l4.553 -2.276a1 1 0 0 1 1.447 .894v6.764a1 1 0 0 1 -1.447 .894l-4.553 -2.276v-4z\"/><path d=\"M3 6m0 2a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2z\"/>","microphone":"<path d=\"M9 2m0 3a3 3 0 0 1 3 -3h0a3 3 0 0 1 3 3v5a3 3 0 0 1 -3 3h0a3 3 0 0 1 -3 -3z\"/><path d=\"M5 10a7 7 0 0 0 14 0\"/><path d=\"M8 21l8 0\"/><path d=\"M12 17l0 4\"/>","microphone-off":"<path d=\"M3 3l18 18\"/><path d=\"M9 5a3 3 0 0 1 6 0v5a3 3 0 0 1 -.13 .874m-2 2a3 3 0 0 1 -3.87 -2.872v-1\"/><path d=\"M5 10a7 7 0 0 0 10.846 5.85m2 -2a6.967 6.967 0 0 0 1.152 -3.85\"/><path d=\"M8 21l8 0\"/><path d=\"M12 17l0 4\"/>","external-link":"<path d=\"M12 6h-6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6\"/><path d=\"M11 13l9 -9\"/><path d=\"M15 4h5v5\"/>","certificate":"<path d=\"M15 15m-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0\"/><path d=\"M13 17.5v4.5l2 -1.5l2 1.5v-4.5\"/><path d=\"M10 19h-5a2 2 0 0 1 -2 -2v-10c0 -1.1 .9 -2 2 -2h14a2 2 0 0 1 2 2v10a2 2 0 0 1 -1 1.73\"/><path d=\"M6 9l12 0\"/><path d=\"M6 12l3 0\"/><path d=\"M6 15l2 0\"/>","trending-up":"<path d=\"M3 17l6 -6l4 4l8 -8\"/><path d=\"M14 7l7 0l0 7\"/>","calendar":"<path d=\"M4 7a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-12z\"/><path d=\"M16 3v4\"/><path d=\"M8 3v4\"/><path d=\"M4 11h16\"/><path d=\"M11 15h1\"/><path d=\"M12 15v3\"/>","search":"<path d=\"M10 10m-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0\"/><path d=\"M21 21l-6 -6\"/>","key":"<path d=\"M16.555 3.843l3.602 3.602a2.877 2.877 0 0 1 0 4.069l-2.643 2.643a2.877 2.877 0 0 1 -4.069 0l-.301 -.301l-6.558 6.558a2 2 0 0 1 -1.239 .578l-.175 .008h-1.172a1 1 0 0 1 -.993 -.883l-.007 -.117v-1.172a2 2 0 0 1 .467 -1.284l.119 -.13l.414 -.414h2v-2h2v-2l2.144 -2.144l-.301 -.301a2.877 2.877 0 0 1 0 -4.069l2.643 -2.643a2.877 2.877 0 0 1 4.069 0z\"/><path d=\"M15 9h.01\"/>","package":"<path d=\"M12 3l8 4.5l0 9l-8 4.5l-8 -4.5l0 -9l8 -4.5\"/><path d=\"M12 12l8 -4.5\"/><path d=\"M12 12l0 9\"/><path d=\"M12 12l-8 -4.5\"/><path d=\"M16 5.25l-8 4.5\"/>","database":"<path d=\"M12 6m-8 0a8 3 0 1 0 16 0a8 3 0 1 0 -16 0\"/><path d=\"M4 6v6a8 3 0 0 0 16 0v-6\"/><path d=\"M4 12v6a8 3 0 0 0 16 0v-6\"/>","server":"<path d=\"M3 4m0 3a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v2a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3z\"/><path d=\"M3 12m0 3a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v2a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3z\"/><path d=\"M7 8l0 .01\"/><path d=\"M7 16l0 .01\"/>","cloud":"<path d=\"M6.657 18c-2.572 0 -4.657 -2.007 -4.657 -4.483c0 -2.475 2.085 -4.482 4.657 -4.482c.393 -1.762 1.794 -3.2 3.675 -3.773c1.88 -.572 3.956 -.193 5.444 1c1.488 1.19 2.162 3.007 1.77 4.769h.99c1.913 0 3.464 1.56 3.464 3.486c0 1.927 -1.551 3.487 -3.465 3.487h-11.878\"/>","cpu":"<path d=\"M5 5m0 1a1 1 0 0 1 1 -1h12a1 1 0 0 1 1 1v12a1 1 0 0 1 -1 1h-12a1 1 0 0 1 -1 -1z\"/><path d=\"M9 9h6v6h-6z\"/><path d=\"M3 10h2\"/><path d=\"M3 14h2\"/><path d=\"M10 3v2\"/><path d=\"M14 3v2\"/><path d=\"M21 10h-2\"/><path d=\"M21 14h-2\"/><path d=\"M14 21v-2\"/><path d=\"M10 21v-2\"/>","code":"<path d=\"M7 8l-4 4l4 4\"/><path d=\"M17 8l4 4l-4 4\"/><path d=\"M14 4l-4 16\"/>","terminal":"<path d=\"M5 7l5 5l-5 5\"/><path d=\"M12 19l7 0\"/>","api":"<path d=\"M4 13h5\"/><path d=\"M12 16v-8h3a2 2 0 0 1 2 2v1a2 2 0 0 1 -2 2h-3\"/><path d=\"M20 8v8\"/><path d=\"M9 16v-5.5a2.5 2.5 0 0 0 -5 0v5.5\"/>","brain":"<path d=\"M15.5 13a3.5 3.5 0 0 0 -3.5 3.5v1a3.5 3.5 0 0 0 7 0v-1.8\"/><path d=\"M8.5 13a3.5 3.5 0 0 1 3.5 3.5v1a3.5 3.5 0 0 1 -7 0v-1.8\"/><path d=\"M17.5 16a3.5 3.5 0 0 0 0 -7h-.5\"/><path d=\"M19 9.3v-2.8a3.5 3.5 0 0 0 -7 0\"/><path d=\"M6.5 16a3.5 3.5 0 0 1 0 -7h.5\"/><path d=\"M5 9.3v-2.8a3.5 3.5 0 0 1 7 0v10\"/>","sparkles":"<path d=\"M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm0 -12a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm-7 12a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6z\"/>","bolt":"<path d=\"M13 3l0 7l6 0l-8 11l0 -7l-6 0l8 -11\"/>","target":"<path d=\"M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0\"/><path d=\"M12 12m-5 0a5 5 0 1 0 10 0a5 5 0 1 0 -10 0\"/><path d=\"M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0\"/>","filter":"<path d=\"M4 4h16v2.172a2 2 0 0 1 -.586 1.414l-4.414 4.414v7l-6 2v-8.5l-4.48 -4.928a2 2 0 0 1 -.52 -1.345v-2.227z\"/>","adjustments":"<path d=\"M4 10a2 2 0 1 0 4 0a2 2 0 0 0 -4 0\"/><path d=\"M6 4v4\"/><path d=\"M6 12v8\"/><path d=\"M10 16a2 2 0 1 0 4 0a2 2 0 0 0 -4 0\"/><path d=\"M12 4v10\"/><path d=\"M12 18v2\"/><path d=\"M16 7a2 2 0 1 0 4 0a2 2 0 0 0 -4 0\"/><path d=\"M18 4v1\"/><path d=\"M18 9v11\"/>","math-function":"<path d=\"M3 19a2 2 0 0 0 2 2c2 0 2 -4 3 -9s1 -9 3 -9a2 2 0 0 1 2 2\"/><path d=\"M5 12h6\"/><path d=\"M15 12l6 6\"/><path d=\"M15 18l6 -6\"/>","chart-bar":"<path d=\"M3 13a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z\"/><path d=\"M15 9a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v10a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z\"/><path d=\"M9 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v14a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z\"/><path d=\"M4 20h14\"/>","chart-line":"<path d=\"M4 19l16 0\"/><path d=\"M4 15l4 -6l4 2l4 -5l4 4\"/>","arrows-split":"<path d=\"M21 17h-8l-3.5 -5h-6.5\"/><path d=\"M21 7h-8l-3.495 5\"/><path d=\"M18 10l3 -3l-3 -3\"/><path d=\"M18 20l3 -3l-3 -3\"/>","arrows-join":"<path d=\"M3 7h5l3.5 5h9.5\"/><path d=\"M3 17h5l3.495 -5\"/><path d=\"M18 15l3 -3l-3 -3\"/>","git-branch":"<path d=\"M7 18m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0\"/><path d=\"M7 6m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0\"/><path d=\"M17 6m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0\"/><path d=\"M7 8l0 8\"/><path d=\"M9 18h6a2 2 0 0 0 2 -2v-5\"/><path d=\"M14 14l3 -3l3 3\"/>","git-merge":"<path d=\"M7 18m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0\"/><path d=\"M7 6m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0\"/><path d=\"M17 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0\"/><path d=\"M7 8l0 8\"/><path d=\"M7 8a4 4 0 0 0 4 4h4\"/>","layers-intersect":"<path d=\"M8 4m0 2a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2z\"/><path d=\"M4 8m0 2a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2z\"/>","stack-2":"<path d=\"M12 4l-8 4l8 4l8 -4l-8 -4\"/><path d=\"M4 12l8 4l8 -4\"/><path d=\"M4 16l8 4l8 -4\"/>","box":"<path d=\"M12 3l8 4.5l0 9l-8 4.5l-8 -4.5l0 -9l8 -4.5\"/><path d=\"M12 12l8 -4.5\"/><path d=\"M12 12l0 9\"/><path d=\"M12 12l-8 -4.5\"/>","cube":"<path d=\"M21 16.008v-8.018a1.98 1.98 0 0 0 -1 -1.717l-7 -4.008a2.016 2.016 0 0 0 -2 0l-7 4.008c-.619 .355 -1 1.01 -1 1.718v8.018c0 .709 .381 1.363 1 1.717l7 4.008a2.016 2.016 0 0 0 2 0l7 -4.008c.619 -.355 1 -1.01 1 -1.718z\"/><path d=\"M12 22v-10\"/><path d=\"M12 12l8.73 -5.04\"/><path d=\"M3.27 6.96l8.73 5.04\"/>","puzzle":"<path d=\"M4 7h3a1 1 0 0 0 1 -1v-1a2 2 0 0 1 4 0v1a1 1 0 0 0 1 1h3a1 1 0 0 1 1 1v3a1 1 0 0 0 1 1h1a2 2 0 0 1 0 4h-1a1 1 0 0 0 -1 1v3a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-1a2 2 0 0 0 -4 0v1a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1h1a2 2 0 0 0 0 -4h-1a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1\"/>","link":"<path d=\"M9 15l6 -6\"/><path d=\"M11 6l.463 -.536a5 5 0 0 1 7.071 7.072l-.534 .464\"/><path d=\"M13 18l-.397 .534a5.068 5.068 0 0 1 -7.127 0a4.972 4.972 0 0 1 0 -7.071l.524 -.463\"/>","plug":"<path d=\"M9.785 6l8.215 8.215l-2.054 2.054a5.81 5.81 0 1 1 -8.215 -8.215l2.054 -2.054z\"/><path d=\"M4 20l3.5 -3.5\"/><path d=\"M15 4l-3.5 3.5\"/><path d=\"M20 9l-3.5 3.5\"/>","lock":"<path d=\"M5 13a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-6z\"/><path d=\"M11 16a1 1 0 1 0 2 0a1 1 0 0 0 -2 0\"/><path d=\"M8 11v-4a4 4 0 1 1 8 0v4\"/>","shield-check":"<path d=\"M11.46 20.846a12 12 0 0 1 -7.96 -14.846a12 12 0 0 0 8.5 -3a12 12 0 0 0 8.5 3a12 12 0 0 1 -.09 7.06\"/><path d=\"M15 19l2 2l4 -4\"/>","user":"<path d=\"M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0\"/><path d=\"M6 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2\"/>","users":"<path d=\"M9 7m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0\"/><path d=\"M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2\"/><path d=\"M16 3.13a4 4 0 0 1 0 7.75\"/><path d=\"M21 21v-2a4 4 0 0 0 -3 -3.85\"/>","message":"<path d=\"M8 9h8\"/><path d=\"M8 13h6\"/><path d=\"M18 4a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-5l-5 3v-3h-2a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12z\"/>","file-text":"<path d=\"M14 3v4a1 1 0 0 0 1 1h4\"/><path d=\"M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2z\"/><path d=\"M9 9l1 0\"/><path d=\"M9 13l6 0\"/><path d=\"M9 17l6 0\"/>","photo":"<path d=\"M15 8h.01\"/><path d=\"M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-12z\"/><path d=\"M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5\"/><path d=\"M14 14l1 -1c.928 -.893 2.072 -.893 3 0l3 3\"/>","eye":"<path d=\"M10 12a2 2 0 1 0 4 0a2 2 0 0 0 -4 0\"/><path d=\"M21 12c-2.4 4 -5.4 6 -9 6c-3.6 0 -6.6 -2 -9 -6c2.4 -4 5.4 -6 9 -6c3.6 0 6.6 2 9 6\"/>","clock":"<path d=\"M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0\"/><path d=\"M12 7v5l3 3\"/>","refresh":"<path d=\"M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4\"/><path d=\"M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4\"/>","repeat":"<path d=\"M4 12v-3a3 3 0 0 1 3 -3h13m-3 -3l3 3l-3 3\"/><path d=\"M20 12v3a3 3 0 0 1 -3 3h-13m3 3l-3 -3l3 -3\"/>","check":"<path d=\"M5 12l5 5l10 -10\"/>","x":"<path d=\"M18 6l-12 12\"/><path d=\"M6 6l12 12\"/>","alert-triangle":"<path d=\"M12 9v4\"/><path d=\"M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0z\"/><path d=\"M12 16h.01\"/>","info-circle":"<path d=\"M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0\"/><path d=\"M12 9h.01\"/><path d=\"M11 12h1v4h1\"/>","bulb":"<path d=\"M3 12h1m8 -9v1m8 8h1m-15.4 -6.4l.7 .7m12.1 -.7l-.7 .7\"/><path d=\"M9 16a5 5 0 1 1 6 0a3.5 3.5 0 0 0 -1 3a2 2 0 0 1 -4 0a3.5 3.5 0 0 0 -1 -3\"/><path d=\"M9.7 17l4.6 0\"/>","flag":"<path d=\"M5 5a5 5 0 0 1 7 0a5 5 0 0 0 7 0v9a5 5 0 0 1 -7 0a5 5 0 0 0 -7 0v-9z\"/><path d=\"M5 21v-7\"/>","rocket":"<path d=\"M4 13a8 8 0 0 1 7 7a6 6 0 0 0 3 -5a9 9 0 0 0 6 -8a3 3 0 0 0 -3 -3a9 9 0 0 0 -8 6a6 6 0 0 0 -5 3\"/><path d=\"M7 14a6 6 0 0 0 -3 6a6 6 0 0 0 6 -3\"/><path d=\"M15 9m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0\"/>","settings":"<path d=\"M10.325 4.317c.426 -1.756 2.924 -1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543 -.94 3.31 .826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756 .426 1.756 2.924 0 3.35a1.724 1.724 0 0 0 -1.066 2.573c.94 1.543 -.826 3.31 -2.37 2.37a1.724 1.724 0 0 0 -2.572 1.065c-.426 1.756 -2.924 1.756 -3.35 0a1.724 1.724 0 0 0 -2.573 -1.066c-1.543 .94 -3.31 -.826 -2.37 -2.37a1.724 1.724 0 0 0 -1.065 -2.572c-1.756 -.426 -1.756 -2.924 0 -3.35a1.724 1.724 0 0 0 1.066 -2.573c-.94 -1.543 .826 -3.31 2.37 -2.37c1 .608 2.296 .07 2.572 -1.065z\"/><path d=\"M9 12a3 3 0 1 0 6 0a3 3 0 0 0 -6 0\"/>","tool":"<path d=\"M7 10h3v-3l-3.5 -3.5a6 6 0 0 1 8 8l6 6a2 2 0 0 1 -3 3l-6 -6a6 6 0 0 1 -8 -8l3.5 3.5\"/>","world":"<path d=\"M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0\"/><path d=\"M3.6 9h16.8\"/><path d=\"M3.6 15h16.8\"/><path d=\"M11.5 3a17 17 0 0 0 0 18\"/><path d=\"M12.5 3a17 17 0 0 1 0 18\"/>","map":"<path d=\"M3 7l6 -3l6 3l6 -3v13l-6 3l-6 -3l-6 3v-13\"/><path d=\"M9 4v13\"/><path d=\"M15 7v13\"/>","building":"<path d=\"M3 21l18 0\"/><path d=\"M9 8l1 0\"/><path d=\"M9 12l1 0\"/><path d=\"M9 16l1 0\"/><path d=\"M14 8l1 0\"/><path d=\"M14 12l1 0\"/><path d=\"M14 16l1 0\"/><path d=\"M5 21v-16a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v16\"/>","home":"<path d=\"M5 12l-2 0l9 -9l9 9l-2 0\"/><path d=\"M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-7\"/><path d=\"M9 21v-6a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v6\"/>","book":"<path d=\"M3 19a9 9 0 0 1 9 0a9 9 0 0 1 9 0\"/><path d=\"M3 6a9 9 0 0 1 9 0a9 9 0 0 1 9 0\"/><path d=\"M3 6l0 13\"/><path d=\"M12 6l0 13\"/><path d=\"M21 6l0 13\"/>","school":"<path d=\"M22 9l-10 -4l-10 4l10 4l10 -4v6\"/><path d=\"M6 10.6v5.4a6 3 0 0 0 12 0v-5.4\"/>","scale":"<path d=\"M7 20l10 0\"/><path d=\"M6 6l6 -1l6 1\"/><path d=\"M12 3l0 17\"/><path d=\"M9 12l-3 -6l-3 6a3 3 0 0 0 6 0\"/><path d=\"M21 12l-3 -6l-3 6a3 3 0 0 0 6 0\"/>","list-check":"<path d=\"M3.5 5.5l1.5 1.5l2.5 -2.5\"/><path d=\"M3.5 11.5l1.5 1.5l2.5 -2.5\"/><path d=\"M3.5 17.5l1.5 1.5l2.5 -2.5\"/><path d=\"M11 6l9 0\"/><path d=\"M11 12l9 0\"/><path d=\"M11 18l9 0\"/>","route":"<path d=\"M3 19a2 2 0 1 0 4 0a2 2 0 0 0 -4 0\"/><path d=\"M19 7a2 2 0 1 0 0 -4a2 2 0 0 0 0 4z\"/><path d=\"M11 19h5.5a3.5 3.5 0 0 0 0 -7h-8a3.5 3.5 0 0 1 0 -7h4.5\"/>","point":"<path d=\"M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0\"/>","photo-off":"<path d=\"M15 8h.01\"/><path d=\"M7 3h11a3 3 0 0 1 3 3v11m-.856 3.099a2.991 2.991 0 0 1 -2.144 .901h-12a3 3 0 0 1 -3 -3v-12c0 -.845 .349 -1.608 .91 -2.153\"/><path d=\"M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5\"/><path d=\"M16.33 12.338c.574 -.054 1.155 .166 1.67 .662l3 3\"/><path d=\"M3 3l18 18\"/>","chevron-left":"<path d=\"M15 6l-6 6l6 6\"/>","chevron-right":"<path d=\"M9 6l6 6l-6 6\"/>","arrow-right":"<path d=\"M5 12l14 0\"/><path d=\"M13 18l6 -6\"/><path d=\"M13 6l6 6\"/>"};/*END ICONS*/
const SCRIPT=document.currentScript;
const BASE=((SCRIPT&&SCRIPT.src)||"").replace(/[^/]*$/,"");
const DS=(SCRIPT&&SCRIPT.dataset)||{};
const UC=G.VIZDOC_CONFIG||{};
const onoff=(v,d)=>v===undefined||v===null||v===""?d:v===true||v==="on"||v==="true"||v==="1";
const CFG={imageSearch:onoff(UC.imageSearch??DS.imageSearch,false),fonts:onoff(UC.fonts??DS.fonts,true),
 imageHosts:Array.isArray(UC.imageHosts)?UC.imageHosts:DS.imageHosts?DS.imageHosts.split(",").map(s=>s.trim()).filter(Boolean):null};
const INLINE=!!G.__VIZ_INLINE_CSS;
const css=[];
if(!INLINE&&BASE){css.push(BASE+"vendor/katex.min.css",BASE+"renderer.css");if(CFG.fonts)css.push("https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Noto+Sans+JP:wght@400;500;700&display=swap")}
css.forEach(h=>{const l=document.createElement("link");l.rel="stylesheet";l.href=h;document.head.append(l)});
/* ライブラリは renderer.js と同じ版の vendor/ から読む。すでに読み込まれていれば（単体HTMLでは埋め込み済み）読まない */
const LIBS=[["marked","marked.min.js"],["DOMPurify","purify.min.js"],["katex","katex.min.js"],["Chart","chart.umd.js"]];
const load=src=>new Promise(r=>{const s=document.createElement("script");s.src=src;s.onload=s.onerror=r;document.head.append(s)});
(async()=>{for(const [g,f] of LIBS)if(!G[g]&&BASE)await load(BASE+"vendor/"+f);main()})();

function main(){
const TONES=["blue","teal","green","amber","coral","violet","gray"];
const ICONS=new Set("edit video microphone microphone-off external-link certificate trending-up calendar search key package database server cloud cpu code terminal api brain sparkles bolt target filter adjustments math-function chart-bar chart-line arrows-split arrows-join git-branch git-merge layers-intersect stack-2 box cube puzzle link plug lock shield-check user users message file-text photo eye clock refresh repeat check x alert-triangle info-circle bulb flag rocket settings tool world map building home book school scale list-check route".split(" "));
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const svg=n=>`<svg class="ti" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICON_DATA[n]||ICON_DATA.point||""}</svg>`;
const MATH=/\$\$([\s\S]+?)\$\$|\$((?:\\\$|[^$\n])+?)\$/g;
const img=u=>imgUrl(u,CFG.imageHosts);
const A=(u,t,cls="")=>{const h=linkUrl(u);return h?`<a${cls?` class="${cls}"`:""} href="${esc(h)}" target="_blank" rel="noopener noreferrer">${t}</a>`:t};
const KX={throwOnError:false,trust:false,strict:"ignore",maxExpand:500,maxSize:20};
const tex=(t,disp)=>{try{return G.katex?katex.renderToString(String(t??""),{...KX,displayMode:disp}):esc(t)}catch(e){return esc(t)}};
if(G.DOMPurify&&DOMPurify.addHook){DOMPurify.addHook("afterSanitizeAttributes",n=>{
 if(n.tagName==="A"){const h=linkUrl(n.getAttribute("href"));if(h){n.setAttribute("href",h);n.setAttribute("target","_blank");n.setAttribute("rel","noopener noreferrer")}else{n.removeAttribute("href");n.removeAttribute("target")}}
 if(n.tagName==="IMG"){const s=img(n.getAttribute("src"));if(s)n.setAttribute("src",s);else n.removeAttribute("src")}})}
const PURIFY={FORBID_TAGS:["style","form","input","button","textarea","select","option","iframe","frame","object","embed","video","audio","source","track","picture","svg","math","link","meta","base","dialog","template"],FORBID_ATTR:["style","srcset","action","formaction","xlink:href","ping","background","poster"],ALLOW_DATA_ATTR:false};
const mini=(s,inline)=>{let h=esc(s).replace(/`([^`]+)`/g,"<code>$1</code>").replace(/\*\*([^*]+)\*\*/g,"<strong>$1</strong>").replace(/\[([^\]]+)\]\(([^)\s]+)\)/g,(_,t,u)=>A(u.replace(/&amp;/g,"&"),t));
 if(inline)return h;return h.split(/\n{2,}/).map(par=>/^- /m.test(par)?`<ul>${par.split(/\n/).filter(l=>l.startsWith("- ")).map(l=>`<li>${l.slice(2)}</li>`).join("")}</ul>`:`<p>${par.replace(/\n/g,"<br>")}</p>`).join("")};
const md=(s,inline)=>{s=String(s??"");const ms=[];const key="VZM"+Math.random().toString(36).slice(2,10);
 s=s.replace(MATH,(_,d,i)=>{ms.push([d??i,d!=null]);return `${key}X${ms.length-1}X`});s=fixBold(s);
 const h=G.marked&&G.DOMPurify?DOMPurify.sanitize(inline?marked.parseInline(s):marked.parse(s),PURIFY):mini(s,inline);
 return h.replace(new RegExp(key+"X(\\d+)X","g"),(_,k)=>{const x=ms[+k];return x?tex(x[0],x[1]):""})};
const tone=t=>TONES.includes(t)?t:"gray";
const pill=(t,c)=>t?`<span class="pill" style="color:var(--${tone(c)});background:var(--${tone(c)}-bg)">${esc(t)}</span>`:"";
const icon=(n,t)=>{const c=tone(t);return `<span class="ic" style="color:var(--${c});background:var(--${c}-bg)">${svg(ICONS.has(n)?n:"point")}</span>`};
const arr=v=>Array.isArray(v)?v:[];
const node=(n,extra="",cls="")=>{n=n||{};const lg=img(n.logo);return `<div class="card${cls}"><div class="hd">${lg?`<img class="logo" src="${esc(lg)}" alt="">`:n.icon?icon(n.icon,n.tone):""}<div>${extra}<div class="tt">${n.link&&linkUrl(n.link)?A(n.link,esc(n.title)+" "+svg("external-link"),"tl"):esc(n.title)}</div>${n.tag?`<div class="tag">${esc(n.tag)}</div>`:""}${n.label?`<div style="margin-top:6px">${pill(n.label,n.label_tone||"blue")}</div>`:""}</div></div>${n.body?`<div class="bd">${md(n.body,true)}</div>`:""}${n.foot?`<div class="foot">${md(n.foot,true)}</div>`:""}</div>`};
const ARROW_V=`<svg width="14" height="28" viewBox="0 0 14 28" aria-hidden="true"><path d="M7 2V24M2.5 19.5L7 24L11.5 19.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ARROW_H=`<svg width="24" height="14" viewBox="0 0 24 14" aria-hidden="true"><path d="M2 7H20M15.5 2.5L20 7L15.5 11.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const uid=p=>p+Math.random().toString(36).slice(2,8);
const fmt=(v,d)=>Number.isFinite(v)?String(+v.toFixed(d)):"-";
const after=[];
const redraws=[];
/* グラフの数値の代替表示（読み上げ・コピー用。押すと開く表） */
const altTable=(head,rows,open=false)=>`<details class="alt"${open?" open":""}><summary>数値を表で見る</summary><div class="altw"><table><thead><tr>${head.map(h=>`<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map((c,i)=>i?`<td>${c}</td>`:`<th scope="row">${c}</th>`).join("")}</tr>`).join("")}</tbody></table></div></details>`;
const R={
 bars:b=>{const its=arr(b.items).map(x=>({...x,v:num(x&&x.value,0)}));const mx=num(b.max,0)>0?num(b.max,0):(Math.max(0,...its.map(x=>x.v))*1.1||1);
  return `<div class="card bars"><div class="bt">${esc(b.title)}</div>${b.subtitle?`<div class="bs">${esc(b.subtitle)}</div>`:""}${its.map(x=>`<div class="br"><div class="bh"><span>${esc(x.label)}</span><b>${esc(x.display??(x.v+(b.unit||"")))}</b></div><div class="tr" aria-hidden="true"><div class="fl" style="width:${clamp(x.v/mx*100,0,100)}%;background:${x.highlight?"var(--green)":"var(--barbase)"}"></div></div></div>`).join("")}${arr(b.stats).length?`<div class="stats">${b.stats.map(x=>`<div><div class="sl">${esc(x.label)}</div><div class="sv" style="color:var(--${x.tone?tone(x.tone):"fg"})">${esc(x.value)}</div></div>`).join("")}</div>`:""}${b.source?`<div class="src">${esc(b.source)}</div>`:""}</div>`},
 explore:b=>{const id=uid("ex");after.push(()=>explore(id,b));return `<div class="card bars ex" id="${id}"></div>`},
 plot:b=>{const id=uid("pl");after.push(()=>{plot(id,b);redraws.push(()=>plot(id,b))});return `<div class="card"><div class="plot" id="${id}"></div></div>`},
 gallery:b=>{const id=uid("gl");const its=arr(b.items).filter(x=>x&&img(x.url));if(!its.length)throw new Error("表示できる画像がない（https か埋め込み済みの画像だけ）");after.push(()=>gallery(id,its));const sh=its.slice(0,3);
  return `${b.title?`<div class="bt" style="font-weight:600;margin-bottom:8px">${esc(b.title)}</div>`:""}<div class="gal g${sh.length}" id="${id}">${sh.map((x,i)=>`<button type="button" class="gi" data-i="${i}" aria-label="${esc(x.caption||"写真")}を拡大"><img src="${esc(img(x.url))}" alt="${esc(x.caption||"")}" loading="lazy"></button>`).join("")}<button type="button" class="gcount" data-i="0" aria-label="${its.length}枚の写真をすべて見る">${svg("photo")}${its.length}</button></div>${b.caption?`<div class="note">${md(b.caption,true)}</div>`:""}`},
 heading:b=>`<h2${b.num?' class="num"':""}>${b.num?`<span class="hnum">${esc(b.num)}</span>`:""}${esc(b.text)}</h2>`,
 stepper:b=>{if(!arr(b.steps).length)throw new Error("steps がない");const id=uid("st");after.push(()=>stepper(id,b));return `<div class="card stp" id="${id}"></div>`},
 entity:b=>{const lg=img(b.logo),lk=b.link&&linkUrl(b.link.url);return `<div class="card ent"><div class="top">${lg?`<img class="logo" src="${esc(lg)}" alt="">`:ICONS.has(b.icon)?svg(b.icon):""}<div><div class="nm">${esc(b.title)}</div>${b.subtitle?`<div class="sb">${esc(b.subtitle)}</div>`:""}${pill(b.label,b.label_tone||"teal")}</div></div><div class="stats">${arr(b.stats).map(x=>`<div><div class="sl">${esc(x.label)}</div><div class="sv">${esc(x.value)}</div></div>`).join("")}</div>${lk?`<a class="lnk" href="${esc(lk)}" target="_blank" rel="noopener noreferrer">${esc(b.link.label)}${svg("external-link")}</a>`:""}</div>`},
 text:b=>`<div class="md">${md(b.md)}</div>`,
 cards:b=>{const its=arr(b.items);const c=int(b.columns,Math.min(its.length,3)||1,1,4);return `<div class="cards" style="--cols:${c}">${its.map(i=>node(i)).join("")}</div>`},
 flow:b=>{const st=arr(b.steps);
  const tooLong=st.length>4||st.some(x=>String((x&&x.body)||"").length>24||String((x&&x.title)||"").length>10);
  const cl=i=>b.conclude?(i===st.length-1?" concl":" soft"):"";
  if(b.direction==="horizontal"&&!tooLong){return `<ol class="hflow" style="--n:${st.length}">${st.map((s,i)=>(i?`<li class="hconn" aria-hidden="true">${ARROW_H}</li>`:"")+`<li class="hstep">${node(s,"",cl(i))}</li>`).join("")}</ol>`}
  return `<ol class="vflow">${st.map((s,i)=>(i?`<li class="vconn" aria-hidden="true" style="color:var(--muted)">${ARROW_V}</li>`:"")+`<li>${node(s,b.conclude&&i===st.length-1?"":`<div class="num">Step ${i+1}</div>`,cl(i))}</li>`).join("")}</ol>`},
 branch:b=>{const id=uid("br");after.push(()=>wire(id));redraws.push(()=>wire(id));
  return `<div class="branch" id="${id}"><svg class="wires" aria-hidden="true"></svg><div class="single" data-k="from">${node(b.from)}</div><div class="gap"></div><div class="row" data-k="mid">${arr(b.branches).map(x=>node(x)).join("")}</div>${b.to?`<div class="gap"></div><div class="single" data-k="to">${node(b.to)}</div>`:""}</div>`},
 compare:b=>{const h=Number.isInteger(b.highlight)?b.highlight:-1;const hc=i=>i===h?' class="hl"':"";const cl=arr(b.column_links);
  return `<div class="cmpw" tabindex="0"><table class="cmp"><thead><tr>${arr(b.columns).map((c,i)=>`<th scope="col"${hc(i-1)}>${i>0&&cl[i-1]?A(cl[i-1],esc(c),"tl"):esc(c)}</th>`).join("")}</tr></thead><tbody>${arr(b.rows).map(r=>`<tr><th scope="row">${r&&r.link&&linkUrl(r.link)?A(r.link,esc(r.label)+" "+svg("external-link"),"tl"):esc(r&&r.label)}</th>${arr(r&&r.values).map((v,i)=>`<td${hc(i)}>${md(v,true)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`},
 image:b=>{const id=uid("im");after.push(()=>image(id,b));const m=String(b.aspect||"").match(/^(\d+(?:\.\d+)?)[:/](\d+(?:\.\d+)?)$/);const fit=b.fit==="contain"?"contain":"cover";return `<figure id="${id}"><div class="frame${m?` ar ${fit}`:""}"${m?` style="aspect-ratio:${m[1]}/${m[2]};--fit:${fit}"`:""}><div class="ph">${svg("photo")}画像を読み込み中</div></div><figcaption>${esc(b.caption||"")}</figcaption></figure>`},
 chart:b=>{const id=uid("ch");after.push(()=>chart(id,b));const labels=arr(b.labels),series=arr(b.series).slice(0,4);
  const rows=labels.map((l,k)=>[esc(l),...series.map(s=>{const v=num(arr(s&&s.data)[k],NaN);return Number.isFinite(v)?esc(v+(b.unit||"")):"-"})]);
  return `${b.title?`<div class="tt" style="font-weight:600;margin-bottom:8px">${esc(b.title)}</div>`:""}<div class="card"><div class="chart"><canvas id="${id}" role="img" aria-label="${esc((b.title||"グラフ")+"（数値は下の表）")}"></canvas></div>${altTable(["",...series.map(s=>esc(s&&s.name))],rows,!G.Chart)}</div>${b.note?`<div class="note">${esc(b.note)}</div>`:""}`},
 callout:b=>{const m={info:["info-circle","blue"],tip:["bulb","teal"],warn:["alert-triangle","amber"]}[b.tone||"info"]||["info-circle","blue"];return `<div class="callout" style="background:var(--${m[1]}-bg);border-color:transparent">${icon(m[0],m[1])}<div>${b.title?`<div class="tt">${esc(b.title)}</div>`:""}<div class="md">${md(b.md)}</div></div></div>`},
 formula:b=>`<div class="formula"><div>${tex(b.tex,true)}</div>${b.caption?`<div class="note">${esc(b.caption)}</div>`:""}</div>`,
};

/* 関数グラフ。spec は plot ブロックと explore.plot で共通。env は explore のスライダーの値 */
function compileFns(fns,vars){const ok=[],bad=[];arr(fns).slice(0,3).forEach(f=>{try{ok.push({...f,f:compileExpr(f&&f.fn,vars)})}catch(e){bad.push(`${f&&f.fn}: ${e.message}`)}});return {ok,bad}}
function nice(lo,hi,n=4){const r=hi-lo||1,st0=r/n,m=10**Math.floor(Math.log10(st0)),st=[1,2,2.5,5,10].map(k=>k*m).find(k=>k>=st0);return{lo:Math.floor(lo/st)*st,hi:Math.ceil(hi/st)*st,st}}
function plot(id,b,env={},vars=["x"]){const el=document.getElementById(id);if(!el)return;const css=getComputedStyle(document.body);const C=v=>esc(css.getPropertyValue(v).trim());
 const {ok,bad}=compileFns(b.fns,vars);if(!ok.length){el.innerHTML=`<div class="ph">式を読めませんでした${bad.length?`: ${esc(bad[0])}`:""}</div>`;return}
 const fns=ok.map(f=>({...f,y:x=>{const v=f.f({...env,x});return typeof v==="number"?v:NaN}}));
 let x0=num(arr(b.domain)[0],-2),x1=num(arr(b.domain)[1],2);if(!(x1>x0)){x0=-2;x1=2}
 const W=680,k=Math.max(1,Math.min(2,W/(el.clientWidth||W)*0.75)),H=int(b.height,400,200,800),L=Math.round(56*k),R=24,T=24,B=Math.round(64*k),FS=n=>Math.round(n*k);
 let ys=[];fns.forEach(f=>{for(let i=0;i<=200;i++){const y=f.y(x0+(x1-x0)*i/200);if(isFinite(y))ys.push(y)}});if(!ys.length)ys=[0,1];
 const yy=arr(b.yrange),hasY=Number.isFinite(num(yy[0],NaN))&&Number.isFinite(num(yy[1],NaN))&&num(yy[1])>num(yy[0]);
 let lo=hasY?num(yy[0]):Math.min(0,...ys),hi=hasY?num(yy[1]):Math.max(...ys);if(!(hi>lo))hi=lo+1;const yr=nice(lo,hi);
 const X=x=>L+(x-x0)/(x1-x0)*(W-L-R),Y=y=>T+(yr.hi-y)/(yr.hi-yr.lo)*(H-T-B);
 const tones={blue:"#2f6fed",teal:"#3f8f86",green:"#3b8f45",amber:"#c98a10",coral:"#d0603a",violet:"#6a4ce2",gray:"#8f8f8f"};
 let g="";let guard=0;for(let v=yr.lo;v<=yr.hi+1e-9&&guard++<50;v+=yr.st){g+=`<line x1="${L}" x2="${W-R}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C("--line")}" stroke-width="1.2"/><text x="${L-14}" y="${Y(v)}" text-anchor="end" dominant-baseline="central" font-size="${FS(17)}" fill="${C("--fg")}">${fmt(v,6)}</text>`}
 const xt=arr(b.xticks).map(v=>num(v,NaN)).filter(v=>Number.isFinite(v)&&v>=x0-1e-9&&v<=x1+1e-9).slice(0,20);
 const xticks=xt.length?xt:(()=>{const r=nice(x0,x1,4),a=[];let n=0;for(let v=r.lo;v<=x1+1e-9&&n++<50;v+=r.st)if(v>=x0-1e-9)a.push(+v.toFixed(6));return a})();
 xticks.forEach(v=>g+=`<text x="${X(v)}" y="${Y(yr.lo)+FS(30)}" text-anchor="middle" font-size="${FS(18)}" fill="${C("--fg")}">${fmt(v,6)}</text>`);
 g+=`<line x1="${L-4}" x2="${W-R+4}" y1="${Y(Math.max(yr.lo,0))}" y2="${Y(Math.max(yr.lo,0))}" stroke="${C("--muted")}" stroke-width="1.5"/>`;
 if(x0<0&&x1>0)g+=`<line x1="${X(0)}" x2="${X(0)}" y1="${T}" y2="${Y(yr.lo)}" stroke="${C("--muted")}" stroke-width="1.5" stroke-dasharray="6 5" opacity=".7"/>`;
 if(b.xlabel)g+=`<text x="${W-R}" y="${H-6}" text-anchor="end" font-size="${FS(18)}" fill="${C("--fg")}">${esc(b.xlabel)}</text>`;
 const pts=arr(b.points).map(v=>num(v,NaN)).filter(Number.isFinite).slice(0,8);
 const lab=[];fns.forEach((f,k2)=>{const col=tones[f.tone]||tones.teal;let d="",pen=false;
  for(let i=0;i<=300;i++){const x=x0+(x1-x0)*i/300,y=f.y(x);if(!isFinite(y)||y<yr.lo-1e-9||y>yr.hi+1e-9){pen=false;continue}d+=(pen?"L":"M")+X(x).toFixed(1)+" "+Y(y).toFixed(1);pen=true}
  g+=`<path d="${d}" fill="none" stroke="${col}" stroke-width="${FS(4)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  (k2===0?pts:[]).forEach(x=>{const y=f.y(x);if(isFinite(y)&&y>=yr.lo&&y<=yr.hi)g+=`<circle cx="${X(x)}" cy="${Y(y)}" r="${FS(7)}" fill="${col}" stroke="${C("--card")}" stroke-width="2"/>`});
  if(f.label){let lx=x1,ly=f.y(x1);if(!(ly<=yr.hi)){for(let i=300;i>=0;i--){const x=x0+(x1-x0)*i/300;if(f.y(x)<=yr.hi){lx=x;ly=f.y(x);break}}}if(isFinite(ly))lab.push({col,text:f.label,l:X(lx)/W*100,t:Y(ly)/H*100})}});
 arr(b.annotations).slice(0,4).forEach(a=>{const ax=num(a&&a.x,NaN);if(!Number.isFinite(ax))return;const y=Number.isFinite(num(a.y,NaN))?num(a.y):fns[0].y(ax);if(isFinite(y))g+=`<text x="${X(ax)+14}" y="${Y(y)-14}" font-size="${FS(18)}" fill="${C("--fg")}">${esc(a.text)}</text>`});
 const dec=int(b.decimals,2,0,6);
 const tx=pts.length?pts:xticks;
 const open=!!(el.querySelector("details.alt")||{}).open;
 el.innerHTML=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(fns.map(f=>f.label||f.fn).join(", ")+"（数値は下の表）")}">${g}</svg>`+lab.map(o=>`<div class="flab" aria-hidden="true" style="left:calc(${o.l}% - 30px);top:calc(${o.t}% - 4px);color:${o.col}">${md(o.text,true)}</div>`).join("")+
  (b.table&&pts.length?`<div class="map" aria-hidden="true" style="grid-template-columns:repeat(${pts.length},1fr);padding:0 ${R/W*100}% 0 ${L/W*100}%">${pts.map(x=>`<div>${fmt(x,6)}<br>&darr;<b>${fmt(fns[0].y(x),dec)}</b></div>`).join("")}</div>`:"")+
  altTable(["x",...fns.map(f=>f.label?md(f.label,true):esc(f.fn))],tx.map(x=>[fmt(x,6),...fns.map(f=>fmt(f.y(x),dec))]),open)}

function explore(id,b){const el=document.getElementById(id);if(!el)return;
 const ps=arr(b.params).filter(p=>p&&/^[A-Za-z]\w*$/.test(p.name)&&!RESERVED.has(p.name)&&p.name!=="x").slice(0,3).map(p=>{let lo=num(p.min,0),hi=num(p.max,1);if(!(hi>lo))hi=lo+1;const st=num(p.step,NaN)>0?num(p.step):(hi-lo)/100;return{...p,lo,hi,st,v:clamp(num(p.value,lo),lo,hi)}});
 const names=ps.map(p=>p.name);const env={};ps.forEach(p=>env[p.name]=p.v);
 const dec=p=>clamp(Math.max(0,-Math.floor(Math.log10(p.st))),0,6);
 const items=b.bars?arr(b.bars.items).slice(0,8).map(it=>{try{return{...it,f:compileExpr(it&&it.expr,names)}}catch(e){return{...it,err:e.message}}}):[];
 el.innerHTML=`${b.title?`<div class="bt">${esc(b.title)}</div>`:""}${b.subtitle?`<div class="bs">${md(b.subtitle,true)}</div>`:""}`+
  ps.map(p=>`<label class="prm"><span>${md(p.label||p.name,true)}</span><input type="range" min="${p.lo}" max="${p.hi}" step="${p.st}" value="${p.v}" data-n="${esc(p.name)}"><b data-o="${esc(p.name)}">${p.v.toFixed(dec(p))}</b></label>`).join("")+`<div class="out" aria-live="polite"></div>${b.plot?`<div class="plot" id="${id}p" style="margin-top:12px"></div>`:""}${b.note?`<div class="rd">${md(b.note,true)}</div>`:""}`;
 const out=el.querySelector(".out");
 const draw=()=>{if(b.bars){const bb=b.bars;let v=items.map(it=>it.f?it.f(env):NaN);if(bb.normalize){const t=v.reduce((a,c)=>a+c,0);v=v.map(x=>x/t)}
   const sc=num(bb.scale,bb.normalize?100:1),vs=v.map(x=>x*sc),fin=vs.filter(Number.isFinite),mx=num(bb.max,0)>0?num(bb.max):(bb.normalize?100:(Math.max(0,...fin)*1.1||1)),top=Math.max(...fin),dd=int(bb.decimals,1,0,6),unit=String(bb.unit??(bb.normalize?"%":""));
   out.innerHTML=items.map((it,i)=>`<div class="br"><div class="bh"><span>${md(it.label,true)}</span><b>${Number.isFinite(vs[i])?esc(vs[i].toFixed(dd)+unit):"-"}</b></div><div class="tr" aria-hidden="true"><div class="fl" style="width:${Number.isFinite(vs[i])?clamp(vs[i]/mx*100,0,100):0}%;background:${vs[i]===top?"var(--green)":"var(--barbase)"}"></div></div></div>`).join("")}
  if(b.plot)plot(id+"p",b.plot,env,["x",...names])};
 el.addEventListener("input",e=>{const n=e.target.dataset&&e.target.dataset.n;if(!n)return;const p=ps.find(x=>x.name===n);if(!p)return;env[n]=num(e.target.value,p.v);el.querySelector(`[data-o="${n}"]`).textContent=env[n].toFixed(dec(p));draw()});
 redraws.push(draw);draw()}

function gallery(id,its){const el=document.getElementById(id);if(!el)return;
 el.addEventListener("click",e=>{const t=e.target.closest("[data-i]");if(t)openViewer(its,+t.dataset.i,t)})}
function openViewer(its,i,from){const n=its.length;const v=document.createElement("div");v.className="vz-view";v.setAttribute("role","dialog");v.setAttribute("aria-modal","true");v.setAttribute("aria-label","写真の拡大表示");
 v.innerHTML=`<div class="stage"><img alt=""><button type="button" class="btn icon x" aria-label="閉じる">${svg("x")}</button>${n>1?`<button type="button" class="btn icon pv" aria-label="前の写真">${svg("chevron-left")}</button><button type="button" class="btn icon nx" aria-label="次の写真">${svg("chevron-right")}</button>`:""}</div><div class="bar"><div class="dots" aria-hidden="true"></div><div class="vc" aria-live="polite"></div><div class="vcap"></div><div class="vsrc"></div></div>`;
 /* 背景を操作できなくして、フォーカスがダイアログの外に出ないようにする */
 const bg=[...document.body.children].filter(c=>c!==v&&!c.inert&&c.tagName!=="SCRIPT");bg.forEach(c=>c.inert=true);
 document.body.append(v);document.body.style.overflow="hidden";
 const im=v.querySelector(".stage img");
 const draw=()=>{const x=its[i];im.src=img(x.url);im.alt=x.caption||"";
  const s0=Math.max(0,Math.min(n-8,i-3));v.querySelector(".dots").innerHTML=n>1?its.slice(s0,s0+8).map((_,k)=>`<span class="${s0+k===i?"on":""}"></span>`).join(""):"";
  v.querySelector(".vc").textContent=`${i+1} / ${n}`;v.querySelector(".vcap").textContent=x.caption||"";
  const cr=linkUrl(x.credit);let h="";if(cr){try{h=A(cr,esc(new URL(cr).hostname.replace(/^www\./,"")),"cr")}catch(_){}}v.querySelector(".vsrc").innerHTML=h};
 const go=d=>{i=(i+d+n)%n;draw()};
 const focusables=()=>[...v.querySelectorAll("button,a[href]")];
 const close=()=>{v.remove();bg.forEach(c=>c.inert=false);document.body.style.overflow="";removeEventListener("keydown",key,true);from&&from.focus&&from.focus()};
 const key=e=>{if(e.key==="Escape"){e.preventDefault();close()}else if(e.key==="ArrowLeft"&&n>1)go(-1);else if(e.key==="ArrowRight"&&n>1)go(1);
  else if(e.key==="Tab"){const f=focusables();if(!f.length)return;const first=f[0],last=f[f.length-1];
   if(!v.contains(document.activeElement)){e.preventDefault();first.focus()}else if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}};
 addEventListener("keydown",key,true);
 v.querySelector(".x").onclick=close;if(n>1){v.querySelector(".pv").onclick=()=>go(-1);v.querySelector(".nx").onclick=()=>go(1)}
 let sx=null;const st=v.querySelector(".stage");st.addEventListener("pointerdown",e=>{sx=e.clientX});st.addEventListener("pointerup",e=>{if(sx!==null&&Math.abs(e.clientX-sx)>40&&n>1)go(e.clientX<sx?1:-1);sx=null});
 draw();v.querySelector(".x").focus()}

/* ステップ切り替え: タブとボタンは作り直さず、選択状態とフォーカスを保つ */
function stepper(id,b){const el=document.getElementById(id);if(!el)return;const steps=arr(b.steps);const n=steps.length;let i=0;
 el.innerHTML=`<div class="tabs" role="tablist">${steps.map((y,j)=>`<button type="button" class="tab" role="tab" id="${id}t${j}" aria-controls="${id}p" data-j="${j}">${esc(y&&y.tab)}</button>`).join("")}</div>
  <div class="panel" role="tabpanel" id="${id}p" tabindex="0"></div>
  <div class="nav"><button type="button" class="btn ghost" data-d="-1">戻る</button><span class="cnt" aria-live="polite"></span><button type="button" class="btn solid" data-d="1">次へ${svg("arrow-right")}</button></div>`;
 const tabs=[...el.querySelectorAll(".tab")],panel=el.querySelector(".panel"),prev=el.querySelector('[data-d="-1"]'),next=el.querySelector('[data-d="1"]'),cnt=el.querySelector(".cnt");
 const draw=()=>{const x=steps[i]||{};
  tabs.forEach((t,j)=>{const on=j===i;t.classList.toggle("on",on);t.setAttribute("aria-selected",on?"true":"false");t.tabIndex=on?0:-1});
  panel.setAttribute("aria-labelledby",`${id}t${i}`);
  panel.innerHTML=`<div class="meta">${x.icon&&ICONS.has(x.icon)?svg(x.icon):""}${pill(x.label,x.label_tone||"teal")}</div>
  ${x.kicker?`<div class="kick">${esc(x.kicker)}</div>`:""}${x.quote?`<div class="quote">${md(x.quote,true)}</div>`:""}
  ${x.body?`<div class="sbody md">${md(x.body,true)}</div>`:""}${x.note?`<div class="note sbody">${md(x.note,true)}</div>`:""}`;
  const fp=document.activeElement===prev,fn=document.activeElement===next;
  prev.disabled=i===0;next.disabled=i===n-1;cnt.textContent=`${i+1} / ${n}`;
  /* 押したボタンが無効になったら、もう一方のボタンへフォーカスを移す */
  if(fp&&prev.disabled)next.focus();else if(fn&&next.disabled)prev.focus()};
 const go=(j,focusTab)=>{i=clamp(j,0,n-1);draw();if(focusTab)tabs[i].focus()};
 el.addEventListener("click",e=>{const t=e.target.closest("button");if(!t||t.disabled)return;if(t.dataset.j!==undefined)go(+t.dataset.j);else go(i+ +t.dataset.d)});
 el.querySelector(".tabs").addEventListener("keydown",e=>{const m={ArrowRight:1,ArrowLeft:-1}[e.key];if(m){e.preventDefault();go((i+m+n)%n,true)}else if(e.key==="Home"){e.preventDefault();go(0,true)}else if(e.key==="End"){e.preventDefault();go(n-1,true)}});
 draw()}
function wire(id){const root=document.getElementById(id);if(!root)return;const sv=root.querySelector("svg.wires");const box=root.getBoundingClientRect();const css=getComputedStyle(document.body);const stroke=esc(css.getPropertyValue("--muted").trim()||"#999");
 const rc=el=>{const r=el.getBoundingClientRect();return{cx:r.left+r.width/2-box.left,top:r.top-box.top,bot:r.bottom-box.top}};
 const from=root.querySelector('[data-k="from"] .card'),to=root.querySelector('[data-k="to"] .card'),mids=[...root.querySelectorAll('[data-k="mid"] .card')];if(!from)return;
 const path=(x0,y0,x1,y1,head)=>{const my=(y0+y1)/2,r=Math.min(10,Math.abs(x1-x0)/2);let d;
  if(Math.abs(x1-x0)<1)d=`M${x0} ${y0}V${y1}`;else{const s=x1>x0?1:-1;d=`M${x0} ${y0}V${my-r}Q${x0} ${my} ${x0+s*r} ${my}H${x1-s*r}Q${x1} ${my} ${x1} ${my+r}V${y1}`}
  return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`+(head?`<path d="M${x1-4.5} ${y1-5}L${x1} ${y1-0.5}L${x1+4.5} ${y1-5}" fill="none" stroke="${stroke}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`:"")};
 let out="";const f=rc(from);mids.forEach(m=>{const b=rc(m);out+=path(f.cx,f.bot+2,b.cx,b.top-2,true)});
 if(to){const t=rc(to);mids.forEach(m=>{const b=rc(m);out+=path(b.cx,b.bot+2,t.cx,t.top-2,true)})}
 sv.innerHTML=out}
/* 画像: url（https / 埋め込み）だけを表示する。query の画像検索は、ページ側で data-image-search="on" にしたときだけ外部に問い合わせる */
async function image(id,b){const fig=document.getElementById(id);if(!fig)return;const frame=fig.querySelector(".frame");const cap=fig.querySelector("figcaption");
 const fail=msg=>{frame.classList.remove("has-img");frame.innerHTML=`<div class="ph">${svg("photo-off")}${esc(msg)}</div>`};
 const show=(src,credit)=>{src=img(src);if(!src)return fail("この画像のURLは表示できません（https か埋め込み画像だけ）");frame.innerHTML="";frame.classList.add("has-img");const im=new Image();im.alt=b.caption||b.query||"";im.onerror=()=>fail("画像を読み込めませんでした");im.src=src;frame.append(im);const cr=linkUrl(credit);if(cr)cap.insertAdjacentHTML("beforeend",` ${A(cr,"出典")}`)};
 if(b.url)return show(b.url,b.credit);
 if(b.file)return fail(`ファイル画像（${b.file}）はページに埋め込まれていません。vizdoc render で HTML にしてください`);
 if(!b.query)return fail("画像の指定がありません");
 if(!CFG.imageSearch)return fail(`画像検索はオフです（${b.query}）`);
 try{const u="https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=1&prop=imageinfo&iiprop=url&iiurlwidth=900&gsrsearch="+encodeURIComponent(String(b.query)+" filetype:bitmap|drawing");
  const j=await (await fetch(u,{credentials:"omit",referrerPolicy:"no-referrer"})).json();const p=j.query&&Object.values(j.query.pages)[0];if(!p)return fail(`画像が見つかりませんでした（${b.query}）`);const ii=p.imageinfo[0];show(ii.thumburl||ii.url,ii.descriptionurl)}catch(e){fail(`画像が見つかりませんでした（${b.query}）`)}}
function chart(id,b){const cv=document.getElementById(id);if(!cv)return;if(!G.Chart){cv.closest(".chart").remove();return}const dark=matchMedia("(prefers-color-scheme: dark)").matches;const pal=["#2f6fed","#f47230","#00b894","#f2a600"];const grid=dark?"#3a3a3a":"#ececec",tick=dark?"#b4b4b4":"#5d5d5d";
 const unit=String(b.unit||""),series=arr(b.series).slice(0,4);
 new Chart(cv,{type:b.kind==="line"?"line":"bar",data:{labels:arr(b.labels).map(String),datasets:series.map((s,i)=>({label:String((s&&s.name)??""),data:arr(s&&s.data).map(v=>{const x=num(v,NaN);return Number.isFinite(x)?x:null}),backgroundColor:pal[i],borderColor:pal[i],borderRadius:6,maxBarThickness:28,borderWidth:b.kind==="line"?2:0,tension:.3,pointRadius:3}))},
  options:{responsive:true,maintainAspectRatio:false,animation:matchMedia("(prefers-reduced-motion: reduce)").matches?false:undefined,plugins:{legend:{display:series.length>1,labels:{color:tick,boxWidth:10,boxHeight:10}},tooltip:{callbacks:{label:c=>`${c.dataset.label}: ${c.parsed.y}${unit}`}}},
   scales:{x:{grid:{display:false},ticks:{color:tick}},y:{grid:{color:grid},border:{display:false},ticks:{color:tick,callback:v=>v+unit}}}}})}

const errBox=(msg,detail)=>`<div class="blk broken" role="alert">${esc(msg)}${detail?`<div class="note">${esc(detail)}</div>`:""}</div>`;
function blockHtml(b,k){const at=k===undefined?"ブロック":`blocks[${k}]`;
 if(!b||typeof b!=="object"||Array.isArray(b)||typeof b.type!=="string")return errBox(`${at}: "type" が必要です`);
 const f=Object.prototype.hasOwnProperty.call(R,b.type)?R[b.type]:null;if(!f)return errBox(`${at}: 未対応のブロック "${b.type}"`,"vizdoc check で確認できます");
 try{return `<div class="blk">${f(b)}</div>`}catch(e){console.error("VizDoc block",b.type,e);return errBox(`${at}（${b.type}）は表示できませんでした`,e&&e.message)}}
function footHtml(list){const src=arr(list).filter(x=>x&&x.title);return src.length?`<footer class="sources"><div class="sh">出典</div><ol>${src.map(x=>`<li>${A(x.url,esc(x.title))}${x.note?`<span> — ${esc(x.note)}</span>`:""}</li>`).join("")}</ol></footer>`:""}
function render(doc,label){return `<section class="pane">${label?`<span class="label">${esc(label)}</span>`:""}<h1>${esc(doc.title||"")}</h1>${arr(doc.blocks).map((b,k)=>blockHtml(b,k)).join("")}${footHtml(doc.sources)}</section>`}
const srcEl=document.getElementById("docs");
const isJsonl=!!srcEl&&((srcEl.dataset&&srcEl.dataset.format)==="jsonl"||/jsonl|ndjson/.test(srcEl.type||""));
const parsed=parseDocs(srcEl?srcEl.textContent:"",isJsonl?"jsonl":"json");
let root=document.getElementById("root");if(!root){root=document.createElement("div");root.id="root";root.className="wrap";document.body.append(root)}
root.style.setProperty("--panes",String(Math.max(1,parsed.docs.length)));
const errHtml=parsed.errors.map(e=>errBox(e.message,e.line?`${e.line}行${e.col?`${e.col}列`:""}目付近`:"")).join("");
try{root.innerHTML=(errHtml?`<section class="pane">${errHtml}</section>`:"")+parsed.docs.map(d=>render(d.doc,parsed.docs.length>1?d.label:"")).join("")}
catch(e){console.error("VizDoc",e);root.innerHTML=`<section class="pane">${errBox("VizDoc を表示できませんでした",e&&e.message)}</section>`}
const run=()=>after.splice(0).forEach(f=>{try{f()}catch(e){console.error("VizDoc",e)}});
/* 逐次表示（JSONL）用: 届いた行から描き足す。書きかけの行は飛ばす */
G.VizDoc={append(x){if(typeof x==="string"){x=x.trim();if(!x)return;try{x=JSON.parse(x)}catch(_){console.warn("VizDoc.append: 書きかけの行を飛ばしました");return}}if(!x||typeof x!=="object")return;let pane=root.querySelector(".pane:last-child");if(!pane){root.insertAdjacentHTML("beforeend",render({title:"",blocks:[]}));pane=root.querySelector(".pane:last-child")}
 if(typeof x.type!=="string"){if(typeof x.title==="string")pane.querySelector("h1").textContent=x.title;if(Array.isArray(x.sources)){const o=pane.querySelector("footer.sources");if(o)o.remove();pane.insertAdjacentHTML("beforeend",footHtml(x.sources))}return}
 const h=blockHtml(x),foot=pane.querySelector("footer.sources");foot?foot.insertAdjacentHTML("beforebegin",h):pane.insertAdjacentHTML("beforeend",h);run()},core:CORE};
(document.fonts?document.fonts.ready:Promise.resolve()).then(run);
let rt;addEventListener("resize",()=>{clearTimeout(rt);rt=setTimeout(()=>redraws.forEach(f=>{try{f()}catch(e){}}),100)});
}
})(typeof globalThis!=="undefined"?globalThis:this);
