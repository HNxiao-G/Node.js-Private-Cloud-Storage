#!/usr/bin/env node
const http=require('http'),fs=require('fs'),path=require('path'),url=require('url'),crypto=require('crypto'),cp=require('child_process');
const PORT=process.env.CLOUD_PORT||8080,ROOT=process.env.CLOUD_ROOT||'/media/hn/64dcc80a-24ff-4c2a-9c8a-a4168130a266/clouddrive',ADMIN=process.env.CLOUD_ADMIN||'zh208522';
const USERFILE=path.join(ROOT,'.users.json');
let USERS={zh208522:(process.env.CLOUD_PASS||'123456'),wcz:'12345678',wq:'12345678',cgh:'12345678',lzx:'12345678',xsr:'12345678',lyz:'12345678',bb:'12345678'};
try{if(fs.existsSync(USERFILE))USERS=JSON.parse(fs.readFileSync(USERFILE,'utf8'));}catch(e){}
function saveUsers(){try{fs.writeFileSync(USERFILE,JSON.stringify(USERS,null,2))}catch(e){}}
const SESS={},TTL=864e5,SESS_MAX=1000;
function addSession(u){let k=Object.keys(SESS);if(k.length>=SESS_MAX){k.sort((a,b)=>SESS[a].t-SESS[b].t);delete SESS[k[0]]}let t=crypto.randomBytes(24).toString('hex');SESS[t]={u,t:Date.now()};return t}
setInterval(()=>{let n=Date.now();for(let k in SESS)if(n-SESS[k].t>TTL)delete SESS[k]},9e4);

function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')}
function safeErr(e){let m={'ENOENT':'文件不存在','EACCES':'权限不足','ENOSPC':'磁盘空间不足','EEXIST':'已存在','EISDIR':'是目录','ENOTDIR':'不是目录','ENAMETOOLONG':'文件名过长'};return m[e&&e.code]||'操作失败'}
function mime(e){let m={'jpg':'image/jpeg','png':'image/png','gif':'image/gif','webp':'image/webp','mp4':'video/mp4','mp3':'audio/mpeg','pdf':'application/pdf','txt':'text/plain','zip':'application/zip'}[e];return m||'application/octet-stream'}
function F(s){if(!s)return'0B';let u=['B','KB','MB','GB','TB'],i=Math.floor(Math.log(s)/Math.log(1024));return(s/Math.pow(1024,i)).toFixed(i?1:0)+u[i]}
function I(n,d){if(d)return'📁';let e=path.extname(n).toLowerCase(),m={'jpg':'🖼️','png':'🖼️','gif':'🖼️','mp4':'🎬','mp3':'🎵','pdf':'📄','txt':'📝','zip':'📦','js':'⚡','py':'🐍','html':'🌐','css':'🎨'};return m[e]||'📄'}
function rootFor(u){return u===ADMIN?ROOT:path.join(ROOT,u)}
function sp(p,u){let b=rootFor(u||ADMIN);let raw=path.normalize('/'+(p||'/'));let pub=raw==='/公共文件夹'||raw.startsWith('/公共文件夹/');
  if(pub){let sub=raw==='/公共文件夹'?'':raw.slice('/公共文件夹'.length);let pubBase=path.join(ROOT,'公共文件夹');let resolved=path.resolve(pubBase,'.'+path.normalize(sub||'/'));if(resolved!==pubBase&&!resolved.startsWith(pubBase+path.sep))return null;return resolved}
  let resolved=path.resolve(b,'.'+raw);if(resolved!==b&&!resolved.startsWith(b+path.sep))return null;if(!fs.existsSync(b))fs.mkdirSync(b,{recursive:true});return resolved}
function sr(p){let r=path.normalize('/'+(p||'/')).replace(/^(?:\.\.(\/|$))+/g,'/');if(!r.startsWith('/'))r='/'+r;return r}

function auth(req){let c=(req.headers.cookie||'').split(';').map(s=>s.trim());for(let s of c){if(s.startsWith('session=')){let t=s.slice(8);if(SESS[t]){SESS[t].t=Date.now();return SESS[t].u}}}return null}

const TMPDIR=process.env.TMPDIR||'/tmp';
function parseMultipart(req,cb){
  let ct=req.headers['content-type']||'',m=ct.match(/boundary=([^;]+)/);if(!m)return cb(Error('no boundary'));
  let b=m[1],buf=Buffer.alloc(0),state=0,parts=[],cur=null,totalBytes=0;
  const MAX_UPLOAD=2*1024*1024*1024;
  let BS=Buffer.from('--'+b),BP=Buffer.from('\r\n--'+b),BE=Buffer.from('\r\n--'+b+'--'),HE=Buffer.from('\r\n\r\n');
  let BUFSIZE=65536;
  function flushCur(){if(cur&&cur.fd!=null){try{fs.closeSync(cur.fd)}catch(e){};cur.fd=null};if(cur&&cur.tmpPath)cur.tmpWritten=true}
  function step(){for(let i=0;i<500&&state!==3;i++){
    if(state===0){let j=buf.indexOf(BS);if(j<0)break;buf=buf.subarray(j+BS.length);if(buf[0]===13&&buf[1]===10)buf=buf.subarray(2);state=1}
    if(state===1){let j=buf.indexOf(HE);if(j<0)break;let h=buf.subarray(0,j).toString();buf=buf.subarray(j+4);
      let cd=h.match(/Content-Disposition:\s*form-data;\s*name="([^"]+)"(?:;\s*filename="([^"]+)")?/);
      let fn=cd?cd[2]||'':'';
      cur={name:cd?cd[1]:'',filename:fn,chunks:[],fd:null,tmpPath:null,tmpWritten:false,fdError:false};parts.push(cur);
      if(fn){cur.tmpPath=path.join(TMPDIR,'cloud_'+Date.now()+'_'+Math.random().toString(36).slice(2)+'.tmp');
        try{cur.fd=fs.openSync(cur.tmpPath,'w')}catch(e){cur.fd=null;cur.fdError=e.message}}state=2}
    if(state===2){let j=buf.indexOf(BP),k=buf.indexOf(BE),e=-1,f=false;
      if(j>=0&&(k<0||j<k)){e=j}else if(k>=0){e=k;f=true}
      if(e<0){if(cur&&cur.fd!=null){try{fs.writeSync(cur.fd,buf)}catch(e){};buf=Buffer.alloc(0)}
        else if(cur&&cur.chunks){cur.chunks.push(Buffer.from(buf));buf=Buffer.alloc(0)}
        else{buf=Buffer.alloc(0)}break}
      if(e>0&&cur){if(cur.fd!=null)try{fs.writeSync(cur.fd,buf.subarray(0,e))}catch(e){}
        else if(cur.chunks)cur.chunks.push(Buffer.from(buf.subarray(0,e)))}
      buf=buf.subarray(e);if(f){flushCur();state=3;break}
      if(buf.length>=BP.length&&buf.subarray(0,BP.length).equals(BP))buf=buf.subarray(BP.length);
      if(buf[0]===13&&buf[1]===10)buf=buf.subarray(2);flushCur();state=1}}
    if(buf.length>BUFSIZE*4)buf=buf.subarray(buf.length-BUFSIZE)}
  req.on('data',c=>{totalBytes+=c.length;if(totalBytes>MAX_UPLOAD){req.destroy();return cb(Error('上传超过2GB限制'))}buf=Buffer.concat([buf,c]);step()});
  req.on('end',()=>{if(state===2&&cur&&buf.length>0){if(cur.fd!=null){try{fs.writeSync(cur.fd,buf)}catch(e){}}else if(cur.chunks)cur.chunks.push(Buffer.from(buf))}
    buf=Buffer.alloc(0);flushCur();for(let p of parts){if(p.tmpPath&&p.tmpWritten){p.chunks=null}
      else if(p.chunks&&p.chunks.length>0){p.data=Buffer.concat(p.chunks);p.chunks=null}
      else if(p.chunks)p.data=Buffer.alloc(0)}cb(null,parts)});
  req.on('error',e=>{flushCur();for(let p of parts)if(p.tmpPath)try{fs.unlinkSync(p.tmpPath)}catch(e2){};cb(e,parts)})}

function dirSize(dir){let s=0;try{let e=fs.readdirSync(dir,{withFileTypes:true});for(let d of e){let p=path.join(dir,d.name);if(d.isDirectory())s+=dirSize(p);else try{s+=fs.statSync(p).size}catch(e){}}}catch(e){}return s}

function listDir(abs,rel,sort,order,page,limit){
  let e=fs.readdirSync(abs,{withFileTypes:true});
  let f=e.map(d=>{let n=d.name,a=path.join(abs,n),D=d.isDirectory(),sz=0,mt='';
    try{let s=fs.statSync(a);sz=s.size;mt=s.mtime.toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})}catch(e){}
    return{name:n,isDir:D,size:D?'-':F(sz),mtime:mt,ico:I(n,D),mime:D?'':mime(path.extname(n).toLowerCase().slice(1)),sSize:sz,sTime:(()=>{try{return fs.statSync(a).mtimeMs}catch(e){return 0}})()}});
  f.sort((a,b)=>{if(a.isDir!==b.isDir)return a.isDir?-1:1;let c=0;if(sort==='size')c=a.sSize-b.sSize;else if(sort==='time')c=a.sTime-b.sTime;else c=a.name.localeCompare(b.name,'zh');return order==='desc'?-c:c});
  let total=f.length,pg=page||1,lm=limit||50;if(lm<1)lm=50;
  let start=(pg-1)*lm,end=start+lm,paged=f.slice(start,end);
  return{files:paged,path:rel,total:total,page:pg,limit:lm,hasMore:end<total,hasPrev:pg>1};
}

// ═══════════ CYBER TECH THEME V6A — CSS ═══════════
const OCEAN_CSS=`*{margin:0;padding:0;box-sizing:border-box}
@import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&display=swap');
:root{
  --bg0:#07080c;--bg1:#0c0d15;--bg2:#11131f;
  --card:rgba(12,14,24,.92);--card2:rgba(16,18,30,.94);
  --card-h:rgba(20,22,38,.96);
  --green:#00ff88;--green2:#33ff9f;--green-dim:rgba(0,255,136,.15);
  --green-g:linear-gradient(135deg,#00cc6a,#00ff88);
  --cyan:#00e5ff;
  --cyan-g:linear-gradient(135deg,#00b8d4,#00e5ff);
  --purple:#b362ff;
  --red:#ff4466;--red-g:linear-gradient(135deg,#ff3355,#ff6680);
  --amber:#ffaa00;
  --text:#dde4ec;--text2:#8899aa;--text3:#556677;
  --bdr:rgba(0,255,136,.08);--bdr2:rgba(0,255,136,.15);
  --r:2px;--rr:6px;--glow:0 0 40px rgba(0,255,136,.04);
  --font-base:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei","Segoe UI",sans-serif;
  --font-mono:'JetBrains Mono','SF Mono','Cascadia Code','Fira Code','Consolas',monospace;
}
body{font-family:var(--font-base);background:var(--bg0);color:var(--text);overflow-y:scroll;font-size:13px;line-height:1.7;-webkit-font-smoothing:antialiased}
body::before{content:'';position:fixed;top:0;left:0;right:0;bottom:0;z-index:-1;
  background:
    radial-gradient(ellipse 70% 40% at 30% 0%,rgba(0,255,136,.03) 0%,transparent 50%),
    radial-gradient(ellipse 50% 30% at 80% 100%,rgba(0,229,255,.02) 0%,transparent 50%),
    linear-gradient(180deg,#07080c 0%,#0c0d15 50%,#07080c 100%);
}
body::after{content:'';position:fixed;top:0;left:0;right:0;bottom:0;z-index:-1;pointer-events:none;
  background-image:radial-gradient(rgba(0,255,136,.025) 1px,transparent 1px);
  background-size:24px 24px;animation:gridPulse 8s ease-in-out infinite;
}
@keyframes gridPulse{0%,100%{opacity:1}50%{opacity:.5}}
a{color:var(--green);text-decoration:none;transition:all .2s}a:hover{color:var(--green2);text-shadow:0 0 8px rgba(0,255,136,.2)}
button{cursor:pointer;font-family:var(--font-base);transition:all .2s cubic-bezier(.22,1,.36,1);border:none;outline:none;position:relative;overflow:hidden}
button:active{transform:scale(.96)}
input{outline:none;font-family:var(--font-base);color:var(--text)}
::selection{background:rgba(0,255,136,.2);color:#fff}
::-webkit-scrollbar{width:4px}::-webkit-scrollbar-track{background:transparent}::-webkit-scrollbar-thumb{background:rgba(0,255,136,.12);border-radius:0}::-webkit-scrollbar-thumb:hover{background:rgba(0,255,136,.25)}

/* ─── Button Ripple ─── */
button.ripple{position:relative;overflow:hidden}
button.ripple::after{content:'';position:absolute;top:50%;left:50%;width:0;height:0;border-radius:50%;background:rgba(255,255,255,.15);transform:translate(-50%,-50%);transition:width .6s,height .6s,opacity .6s}
button.ripple:active::after{width:300px;height:300px;opacity:0}

/* ─── Login Page ─── */
.lp-body{min-height:100vh;display:flex;justify-content:center;align-items:center;overflow:hidden;position:relative}
.lp-grid{position:fixed;top:0;left:0;right:0;bottom:0;z-index:0;pointer-events:none;background-image:linear-gradient(rgba(0,255,136,.015) 1px,transparent 1px),linear-gradient(90deg,rgba(0,255,136,.015) 1px,transparent 1px);background-size:40px 40px}
.lp-scan{position:fixed;top:0;left:0;right:0;height:3px;z-index:0;pointer-events:none;background:linear-gradient(90deg,transparent,rgba(0,255,136,.1),transparent);animation:scan 4s linear infinite}
@keyframes scan{0%{top:-3px}100%{top:100vh}}
.lp-dots{position:fixed;top:0;left:0;right:0;bottom:0;z-index:0;pointer-events:none}
.lp-dot{position:absolute;width:2px;height:2px;background:var(--green);border-radius:50%;animation:dotPulse 3s ease-in-out infinite;opacity:0}
.lp-dot:nth-child(1){top:15%;left:20%;animation-delay:0s}
.lp-dot:nth-child(2){top:25%;left:75%;animation-delay:.5s}
.lp-dot:nth-child(3){top:60%;left:10%;animation-delay:1s}
.lp-dot:nth-child(4){top:70%;left:85%;animation-delay:1.5s}
.lp-dot:nth-child(5){top:40%;left:50%;animation-delay:2s}
.lp-dot:nth-child(6){top:80%;left:35%;animation-delay:2.5s}
.lp-dot:nth-child(7){top:10%;left:60%;animation-delay:3s}
.lp-dot:nth-child(8){top:50%;left:90%;animation-delay:3.5s}
@keyframes dotPulse{0%,100%{opacity:0;transform:scale(1)}50%{opacity:.8;transform:scale(2.5)}}
.lp-card{position:relative;z-index:1;background:var(--card);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);border:1px solid var(--bdr2);padding:44px 40px;border-radius:var(--rr);width:400px;box-shadow:0 0 0 1px rgba(0,255,136,.06),0 16px 48px rgba(0,0,0,.6);animation:lpIn .5s cubic-bezier(.22,1,.36,1)}
.lp-card::before{content:'';position:absolute;top:-1px;left:20px;right:20px;height:1px;background:linear-gradient(90deg,transparent,var(--green),transparent);opacity:.3;animation:topLine 3s ease-in-out infinite}
@keyframes topLine{0%,100%{opacity:.2}50%{opacity:.5}}
@keyframes lpIn{from{opacity:0;transform:translateY(20px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}
.lp-logo{text-align:center;margin-bottom:36px}.lp-logo .lp-icon{width:56px;height:56px;margin:0 auto 14px;background:var(--green-g);border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:26px;box-shadow:0 0 24px rgba(0,255,136,.15);position:relative;animation:logoGlow 2s ease-in-out infinite}
.lp-logo .lp-icon::after{content:'';position:absolute;inset:-3px;border-radius:6px;border:1px solid rgba(0,255,136,.2);animation:ping 2s ease-out infinite}
@keyframes ping{0%{transform:scale(1);opacity:1}100%{transform:scale(1.15);opacity:0}}
@keyframes logoGlow{0%,100%{box-shadow:0 0 24px rgba(0,255,136,.15)}50%{box-shadow:0 0 40px rgba(0,255,136,.3)}}
.lp-logo h1{font-size:24px;font-weight:700;letter-spacing:4px;color:var(--green);text-shadow:0 0 20px rgba(0,255,136,.2);margin-bottom:2px;font-family:var(--font-mono)}.lp-logo .lp-sub{font-size:10px;color:var(--text3);letter-spacing:3px;text-transform:uppercase;font-family:var(--font-mono)}
.lp-fg{margin-bottom:18px}.lp-fg label{display:block;font-size:10px;color:var(--text3);margin-bottom:8px;letter-spacing:1.5px;text-transform:uppercase;font-weight:600}.lp-fg label::before{content:'> ';color:var(--green);opacity:.5}
.lp-fg input{width:100%;padding:12px 14px;background:rgba(0,0,0,.3);border:1px solid var(--bdr);border-radius:var(--r);font-size:14px;color:var(--text);transition:all .25s}.lp-fg input:focus{border-color:var(--green);background:rgba(0,255,136,.03);box-shadow:0 0 0 3px rgba(0,255,136,.05),0 0 20px rgba(0,255,136,.04)}.lp-fg input::placeholder{color:var(--text3)}
.lp-btn{width:100%;padding:13px;background:var(--green-g);color:#07080c;border:none;border-radius:var(--r);font-size:14px;font-weight:700;cursor:pointer;letter-spacing:3px;transition:all .25s;margin-top:8px;position:relative;overflow:hidden;font-family:var(--font-mono)}.lp-btn:hover{box-shadow:0 0 30px rgba(0,255,136,.25);transform:translateY(-2px)}.lp-btn:active{transform:translateY(0)}.lp-btn::after{content:'';position:absolute;top:0;left:-100%;width:60%;height:100%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.12),transparent);transform:skewX(-25deg);animation:btnShine 3s ease infinite}@keyframes btnShine{0%{left:-100%}40%,100%{left:200%}}
.lp-err{color:var(--red);font-size:12px;text-align:center;margin-top:14px;min-height:18px;font-weight:500;animation:errShake .4s ease}

/* ─── Header ─── */
.hd{position:sticky;top:0;z-index:100;background:rgba(10,11,20,.92);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border-bottom:1px solid var(--bdr);padding:0 28px;display:flex;align-items:center;gap:14px;height:54px}
.hd-logo{display:flex;align-items:center;gap:10px}.hd-logo .hd-icon{width:30px;height:30px;background:var(--green-g);border-radius:3px;display:flex;align-items:center;justify-content:center;font-size:16px;box-shadow:0 0 16px rgba(0,255,136,.12);animation:logoGlow 3s ease-in-out infinite}.hd-logo h1{font-size:14px;font-weight:700;letter-spacing:2px;color:var(--green);font-family:var(--font-mono)}
.hd-ver{background:rgba(0,255,136,.1);color:var(--green);font-size:9px;padding:2px 7px;border-radius:2px;font-weight:700;letter-spacing:1px;border:1px solid rgba(0,255,136,.15);font-family:var(--font-mono);animation:verPulse 4s ease-in-out infinite}
@keyframes verPulse{0%,100%{border-color:rgba(0,255,136,.15)}50%{border-color:rgba(0,255,136,.4);box-shadow:0 0 8px rgba(0,255,136,.1)}}
.hd-user{color:var(--text2);font-size:12px;display:flex;align-items:center;gap:6px}.hd-admin{color:var(--amber);font-size:9px;font-weight:700;letter-spacing:1px;border:1px solid rgba(255,170,0,.2);padding:1px 6px;border-radius:2px}.hd-sp{flex:1}.hd-out{color:var(--text3);font-size:12px;padding:6px 12px;border-radius:3px;transition:all .2s}.hd-out:hover{color:var(--red);background:rgba(255,68,102,.06)}

/* ─── Layout ─── */
.wrap{display:flex;max-width:1480px;margin:0 auto;padding:20px 28px;gap:20px;min-height:calc(100vh - 54px)}
.sbar{width:220px;min-width:220px;background:var(--card);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-radius:var(--rr);padding:20px;box-shadow:var(--glow);align-self:flex-start;position:sticky;top:74px;border:1px solid var(--bdr);transition:box-shadow .3s}.sbar:hover{box-shadow:0 0 50px rgba(0,255,136,.06)}
.rbar{width:220px;min-width:220px;background:var(--card);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-radius:var(--rr);padding:20px;box-shadow:var(--glow);align-self:flex-start;position:sticky;top:74px;border:1px solid var(--bdr);transition:box-shadow .3s}.rbar:hover{box-shadow:0 0 50px rgba(0,255,136,.06)}
.mn{flex:1;min-width:0}

/* ─── Sidebar ─── */
.sbar-t{font-size:9px;color:var(--text3);letter-spacing:2px;text-transform:uppercase;font-weight:700;margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid var(--bdr)}
.us-item{display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:3px;font-size:12px;margin-bottom:2px;cursor:pointer;transition:all .2s cubic-bezier(.22,1,.36,1);color:var(--text2);font-weight:500;border-left:2px solid transparent;animation:itemIn .3s ease backwards}
.us-item:nth-child(1){animation-delay:.02s}.us-item:nth-child(2){animation-delay:.04s}.us-item:nth-child(3){animation-delay:.06s}.us-item:nth-child(4){animation-delay:.08s}.us-item:nth-child(5){animation-delay:.1s}.us-item:nth-child(6){animation-delay:.12s}.us-item:nth-child(7){animation-delay:.14s}.us-item:nth-child(8){animation-delay:.16s}.us-item:nth-child(9){animation-delay:.18s}
@keyframes itemIn{from{opacity:0;transform:translateX(-8px)}to{opacity:1;transform:translateX(0)}}
.us-item:hover{background:rgba(0,255,136,.03);color:var(--text);border-left-color:rgba(0,255,136,.3);transform:translateX(2px)}
.us-item.cur{background:rgba(0,255,136,.06);color:var(--green);font-weight:600;border-left-color:var(--green);box-shadow:inset 0 0 20px rgba(0,255,136,.02)}
.us-item .adm{font-size:8px;background:var(--green);color:#07080c;padding:1px 5px;border-radius:2px;font-weight:700;letter-spacing:.5px}
.sbar-st{margin-top:24px;padding-top:16px;border-top:1px solid var(--bdr)}.sbar-st .st-h{font-size:9px;color:var(--text3);letter-spacing:2px;text-transform:uppercase;font-weight:700;margin-bottom:10px}.sbar-st .st-bar{background:var(--bdr);border-radius:1px;height:3px;margin:6px 0;overflow:hidden}.sbar-st .st-fill{height:100%;background:var(--green-g);border-radius:1px;transition:width .8s cubic-bezier(.22,1,.36,1);position:relative}.sbar-st .st-fill::after{content:'';position:absolute;right:0;top:0;bottom:0;width:6px;background:var(--green);box-shadow:0 0 12px rgba(0,255,136,.5);animation:fillGlow 1.5s ease-in-out infinite}@keyframes fillGlow{0%,100%{opacity:.6}50%{opacity:1}}
.sbar-st .st-info{font-size:10px;color:var(--text3);line-height:1.8}

/* ─── Admin ─── */
.ad-user{display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:3px;font-size:11px;margin-bottom:1px;color:var(--text2);transition:all .15s;border-left:2px solid transparent}.ad-user:hover{background:rgba(0,255,136,.03);border-left-color:rgba(0,255,136,.25)}
.ad-add{margin-top:16px;padding-top:14px;border-top:1px solid var(--bdr)}.ad-add input{width:100%;padding:9px 10px;background:rgba(0,0,0,.3);border:1px solid var(--bdr);border-radius:3px;font-size:11px;margin-bottom:7px;color:var(--text);transition:all .2s}.ad-add input:focus{border-color:var(--green);box-shadow:0 0 0 3px rgba(0,255,136,.05)}.ad-add input::placeholder{color:var(--text3)}.ad-add button{width:100%;padding:9px;background:var(--green-g);color:#07080c;border-radius:3px;font-size:11px;font-weight:600;letter-spacing:1px}.ad-add button:hover{box-shadow:0 0 20px rgba(0,255,136,.15);transform:translateY(-1px)}

/* ─── Toolbar ─── */
.tb{display:flex;align-items:center;gap:12px;margin-bottom:16px;flex-wrap:wrap}.tb .bc{flex:1;min-width:0;font-size:13px;display:flex;align-items:center;gap:2px;flex-wrap:wrap}.tb .bc a{color:var(--text2);transition:all .15s}.tb .bc a:hover{color:var(--green)}.tb .bc .sep{color:var(--text3);font-size:10px;margin:0 3px;opacity:.4}.tb .bc .cur{color:var(--text)!important;font-weight:600}

/* ─── Search ─── */
.sr{display:none;align-items:center;gap:10px;margin-bottom:14px;animation:slideDown .2s ease}.sr.show{display:flex}.sr input{flex:1;max-width:340px;padding:9px 16px;background:var(--card);border:1px solid var(--bdr2);border-radius:var(--r);font-size:12px;color:var(--text);transition:all .2s}.sr input:focus{border-color:var(--green);box-shadow:0 0 0 3px rgba(0,255,136,.05)}.sr input::placeholder{color:var(--text3)}@keyframes slideDown{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:translateY(0)}}

/* ─── Upload Zone ─── */
.up{background:var(--card);backdrop-filter:blur(10px);border-radius:var(--rr);padding:18px;margin-bottom:16px;border:1px dashed var(--bdr);transition:all .25s;cursor:default;animation:upPulse 3s ease-in-out infinite}
@keyframes upPulse{0%,100%{border-color:var(--bdr)}50%{border-color:rgba(0,255,136,.15)}}
.up:hover{border-color:var(--green);background:rgba(0,255,136,.015);box-shadow:0 0 20px rgba(0,255,136,.03)}
.up.drag{border-color:var(--green)!important;background:rgba(0,255,136,.05)!important;box-shadow:0 0 40px rgba(0,255,136,.08)!important;animation:none!important}
.up .ur{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.up-btn{padding:8px 16px;border-radius:3px;font-size:11px;font-weight:600;letter-spacing:.5px;color:#fff;white-space:nowrap;cursor:pointer}.up-btn.uf{background:var(--green-g);color:#07080c}.up-btn.uf:hover{box-shadow:0 0 18px rgba(0,255,136,.2);transform:translateY(-1px)}.up-btn.ud{background:rgba(0,229,255,.08);color:var(--cyan);border:1px solid rgba(0,229,255,.15)}.up-btn.ud:hover{background:rgba(0,229,255,.12);transform:translateY(-1px)}

/* ─── Queue ─── */
.qa{display:none;margin-top:12px;align-items:center;gap:10px;flex-wrap:wrap;animation:fadeUp .25s ease}.qa.show{display:flex}.qa-info{font-size:11px;color:var(--text2)}.qa button{padding:5px 14px;border-radius:3px;font-size:11px;font-weight:600}
.qa .qa-up{background:var(--green-g);color:#07080c}.qa .qa-up:hover{box-shadow:0 0 14px rgba(0,255,136,.2);transform:translateY(-1px)}
.qa .qa-cl{background:rgba(255,255,255,.03);color:var(--text2);border:1px solid var(--bdr)}.qa .qa-cl:hover{background:rgba(255,68,102,.06);color:var(--red);border-color:rgba(255,68,102,.15)}
@keyframes fadeUp{from{opacity:0;transform:translateY(4px)}}

/* ─── Progress ─── */
.pb{display:none;margin-top:12px}.pb.show{display:block}.pb .pw{background:var(--bdr);border-radius:1px;height:3px;overflow:hidden}.pb .pbi{height:100%;width:0;background:var(--green-g);border-radius:1px;transition:width .3s;position:relative;animation:barShimmer 1s linear infinite;background-size:20px 100%}
@keyframes barShimmer{0%{background-position:-20px 0}100%{background-position:40px 0}}
.pb .pbi::after{content:'';position:absolute;right:0;top:0;bottom:0;width:8px;background:var(--green);box-shadow:0 0 14px rgba(0,255,136,.4);animation:fillGlow 1s ease-in-out infinite}
.pb .ps{font-size:10px;color:var(--text3);margin-top:6px}

/* ─── Batch Bar ─── */
.bar{display:none;align-items:center;gap:12px;padding:10px 18px;background:rgba(0,255,136,.04);border:1px solid rgba(0,255,136,.15);border-radius:var(--r);margin-bottom:14px;font-size:12px;animation:barIn .2s cubic-bezier(.22,1,.36,1)}.bar.show{display:flex}.bar .sp{flex:1}.bar button{padding:5px 12px;border-radius:3px;font-size:11px;font-weight:500;background:rgba(255,255,255,.03);color:var(--text2);border:1px solid var(--bdr)}.bar button:hover{background:rgba(0,255,136,.06);color:var(--green);border-color:rgba(0,255,136,.2)}@keyframes barIn{from{opacity:0;transform:translateY(-4px)}}

/* ─── Create Folder ─── */
.fp{display:flex;gap:10px;margin-bottom:14px;align-items:center}.fp input{padding:8px 14px;background:var(--card);border:1px solid var(--bdr);border-radius:3px;font-size:12px;width:220px;transition:all .2s}.fp input:focus{border-color:var(--green);box-shadow:0 0 0 3px rgba(0,255,136,.05)}.fp input::placeholder{color:var(--text3)}.fp-btn{padding:8px 16px;background:var(--green-g);color:#07080c;border-radius:3px;font-size:12px;font-weight:600;letter-spacing:.5px;cursor:pointer}.fp-btn:hover{box-shadow:0 0 16px rgba(0,255,136,.2);transform:translateY(-1px)}

/* ─── Table ─── */
.tbl{background:var(--card);backdrop-filter:blur(10px);border-radius:var(--rr);box-shadow:var(--glow);overflow:hidden;border:1px solid var(--bdr);animation:tblIn .4s ease}
@keyframes tblIn{from{opacity:0;transform:translateY(8px)}}
table{width:100%;border-collapse:collapse}
th{background:rgba(0,0,0,.2);padding:11px 16px;text-align:left;font-size:10px;color:var(--text3);font-weight:700;border-bottom:1px solid var(--bdr);letter-spacing:1.5px;white-space:nowrap;vertical-align:middle;text-transform:uppercase}
th.sb{cursor:pointer;transition:color .15s;position:relative}th.sb:hover{color:var(--green)}th.sb::after{content:'';position:absolute;bottom:0;left:0;right:0;height:1px;background:var(--green);transform:scaleX(0);transition:transform .2s}th.sb:hover::after{transform:scaleX(1)}
th .ar{font-size:9px;opacity:.25;margin-left:2px}th.sb:hover .ar,th .ar.ac{opacity:1;color:var(--green)}
td{padding:12px 16px;border-bottom:1px solid rgba(0,255,136,.03);font-size:13px;color:var(--text);vertical-align:middle}
@keyframes rowSlide{from{opacity:0;transform:translateX(-10px)}}
.row{transition:all .15s;animation:rowSlide .25s ease backwards}
.row:nth-child(1){animation-delay:.01s}.row:nth-child(2){animation-delay:.02s}.row:nth-child(3){animation-delay:.03s}.row:nth-child(4){animation-delay:.04s}.row:nth-child(5){animation-delay:.05s}.row:nth-child(6){animation-delay:.06s}.row:nth-child(7){animation-delay:.07s}.row:nth-child(8){animation-delay:.08s}.row:nth-child(9){animation-delay:.09s}.row:nth-child(10){animation-delay:.1s}
.row:hover{background:rgba(0,255,136,.03);transform:translateX(2px);box-shadow:inset 2px 0 0 var(--green)}
.cb{width:14px;height:14px;accent-color:var(--green);cursor:pointer}
.fi{font-size:16px;margin-right:8px;width:22px;text-align:center;display:inline-block;opacity:.7}.lk{color:var(--text);font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:inline-block;max-width:100%;vertical-align:middle;transition:color .15s}.lk:hover{color:var(--green)}.sz{color:var(--text3);font-size:11px;font-family:var(--font-mono)}.tm{color:var(--text3);font-size:11px}.ac{white-space:nowrap;text-align:right}.ac button{background:none;border:none;font-size:13px;padding:4px 8px;border-radius:2px;color:var(--text3);transition:all .15s;opacity:.4}.row:hover .ac button{opacity:1;animation:btnPop .2s ease backwards}.ac button:hover{background:rgba(0,255,136,.06);color:var(--green);transform:scale(1.15)}.ac .btn-del:hover{background:rgba(255,68,102,.08)!important;color:var(--red)!important;transform:scale(1.15)}@keyframes btnPop{from{transform:scale(.8);opacity:0}}
.no{text-align:center;padding:70px;color:var(--text3);font-size:12px}

/* ─── Pagination ─── */
.pg{display:flex;align-items:center;justify-content:center;gap:10px;padding:18px 0}.pg button{padding:6px 16px;background:var(--card);border:1px solid var(--bdr);border-radius:3px;font-size:12px;color:var(--text2);transition:all .2s}.pg button:hover:not(:disabled){background:rgba(0,255,136,.06);color:var(--green);border-color:rgba(0,255,136,.2);transform:translateY(-1px)}.pg button:disabled{opacity:.15;cursor:default}.pg .pgi{font-size:12px;color:var(--text3);font-weight:500}

/* ─── Modal ─── */
.mk{position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(7,8,12,.85);backdrop-filter:blur(4px);display:none;justify-content:center;align-items:center;z-index:200;animation:mkFade .2s ease}.mk.show{display:flex}
@keyframes mkFade{from{opacity:0}}
.mk .mc{background:var(--card2);backdrop-filter:blur(20px);border-radius:var(--rr);padding:28px;min-width:340px;max-width:90%;box-shadow:0 20px 60px rgba(0,0,0,.7),0 0 0 1px var(--bdr2);animation:scIn .25s cubic-bezier(.22,1,.36,1);border-top:2px solid var(--green)}.mk h2{font-size:15px;margin-bottom:14px;color:var(--text);font-weight:700;letter-spacing:.5px}.mk p{color:var(--text2);margin-bottom:18px;font-size:12px}.mk input{width:100%;padding:10px 14px;background:rgba(0,0,0,.3);border:1px solid var(--bdr);border-radius:3px;font-size:13px;margin-bottom:16px;color:var(--text);transition:all .2s}.mk input:focus{border-color:var(--green);box-shadow:0 0 0 3px rgba(0,255,136,.05)}.mk .mb{display:flex;gap:8px;justify-content:flex-end}.mk .mb button{padding:8px 20px;border-radius:3px;font-size:12px;font-weight:600;letter-spacing:.5px}.mk .mb .bt1{background:var(--green-g);color:#07080c}.mk .mb .bt1:hover{box-shadow:0 0 18px rgba(0,255,136,.2);transform:translateY(-1px)}.mk .mb .bt2{background:rgba(255,255,255,.03);color:var(--text2);border:1px solid var(--bdr)}.mk .mb .bt2:hover{background:rgba(255,255,255,.06);transform:translateY(-1px)}.mk .mb .bt3{background:var(--red-g);color:#fff}.mk .mb .bt3:hover{box-shadow:0 0 18px rgba(255,68,102,.25);transform:translateY(-1px)}
@keyframes scIn{from{opacity:0;transform:scale(.94) translateY(8px)}to{opacity:1;transform:scale(1) translateY(0)}}

/* ─── Lightbox ─── */
.lb{position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(7,8,12,.96);display:none;justify-content:center;align-items:center;z-index:300}.lb.show{display:flex;animation:mkFade .2s ease}.lb img{max-width:92%;max-height:92%;animation:scIn .2s cubic-bezier(.22,1,.36,1);box-shadow:0 0 0 1px rgba(0,255,136,.1),0 16px 48px rgba(0,0,0,.6)}.lb .lc{position:absolute;top:24px;right:28px;color:rgba(255,255,255,.5);font-size:32px;cursor:pointer;background:none;border:none;transition:all .2s}.lb .lc:hover{color:var(--red);transform:rotate(90deg)}

/* ─── Toast ─── */
.toast{position:fixed;bottom:24px;right:24px;z-index:400;display:flex;flex-direction:column;gap:6px;pointer-events:none}
.toast .t{background:var(--card2);backdrop-filter:blur(16px);color:var(--text);padding:12px 20px;border-radius:var(--r);font-size:12px;box-shadow:0 8px 24px rgba(0,0,0,.6);border:1px solid var(--bdr2);animation:tIn .3s cubic-bezier(.22,1,.36,1);font-weight:500;border-left:3px solid var(--green);pointer-events:auto}
.toast .t.out{animation:tOut .25s forwards}
@keyframes tIn{from{opacity:0;transform:translateX(20px) scale(.95)}to{opacity:1;transform:translateX(0) scale(1)}}
@keyframes tOut{from{opacity:1;transform:translateX(0) scale(1)}to{opacity:0;transform:translateX(20px) scale(.95)}}

/* ─── Process Panel ─── */
.proc-panel{margin-top:20px;padding-top:16px;border-top:1px solid var(--bdr)}
.proc-panel .proc-title{font-size:9px;color:var(--text3);letter-spacing:2px;text-transform:uppercase;font-weight:700;margin-bottom:12px}
.proc-panel .proc-stat{display:flex;justify-content:space-between;align-items:center;padding:5px 0;font-size:10px;color:var(--text2)}
.proc-panel .proc-stat .ps-label{color:var(--text3);font-family:var(--font-mono);font-size:9px}
.proc-panel .proc-stat .ps-val{font-family:var(--font-mono);font-weight:600;font-size:10px}
.proc-panel .proc-stat .ps-val.ok{color:var(--green)}
.proc-panel .proc-stat .ps-val.warn{color:var(--amber)}
.proc-panel .proc-stat .ps-val.danger{color:var(--red)}
.proc-panel .proc-bar{margin:4px 0 10px;background:var(--bdr);border-radius:1px;height:3px;overflow:hidden}
.proc-panel .proc-bar .proc-fill{height:100%;border-radius:1px;transition:width .5s}
.proc-panel .proc-bar .proc-fill.mem{background:linear-gradient(90deg,var(--green),var(--cyan))}
.proc-panel .proc-bar .proc-fill.mem.warn{background:linear-gradient(90deg,#ff9800,#ffc107)}
.proc-panel .proc-bar .proc-fill.mem.danger{background:linear-gradient(90deg,#f44336,#ff5722)}
.proc-panel .proc-refresh{font-size:9px;color:var(--text3);text-align:center;margin-top:8px;font-family:var(--font-mono);opacity:.5}
.proc-panel .proc-btn{width:100%;margin-top:12px;padding:9px;background:rgba(0,229,255,.08);color:var(--cyan);border:1px solid rgba(0,229,255,.15);border-radius:var(--r);font-size:11px;font-weight:600;letter-spacing:1px;cursor:pointer;transition:all .2s;font-family:var(--font-mono)}
.proc-panel .proc-btn:hover{background:rgba(0,229,255,.15);box-shadow:0 0 16px rgba(0,229,255,.1);transform:translateY(-1px)}
.proc-panel .proc-btn:active{transform:scale(.96)}
.proc-panel .proc-btn.restarting{opacity:.6;pointer-events:none;animation:btnPulse 1s ease-in-out infinite}
@keyframes btnPulse{0%,100%{border-color:rgba(0,229,255,.15)}50%{border-color:rgba(0,229,255,.5)}}

/* ─── Process List ─── */
.proc-panel .pslist-toggle{width:100%;margin-top:10px;padding:8px;background:rgba(0,0,0,.2);border:1px solid var(--bdr);border-radius:var(--r);font-size:10px;color:var(--text3);cursor:pointer;text-align:center;letter-spacing:1px;transition:all .2s;font-family:var(--font-mono)}
.proc-panel .pslist-toggle:hover{background:rgba(0,255,136,.04);color:var(--green);border-color:rgba(0,255,136,.15)}
.proc-panel .pslist{display:none;margin-top:6px;max-height:320px;overflow-y:auto;background:rgba(0,0,0,.15);border:1px solid var(--bdr);border-radius:var(--r)}
.proc-panel .pslist.show{display:block;animation:fadeUp .2s ease}
.proc-panel .pslist .psrow{display:flex;align-items:center;gap:8px;padding:5px 8px;font-size:10px;border-bottom:1px solid rgba(0,255,136,.03);color:var(--text2);font-family:var(--font-mono)}
.proc-panel .pslist .psrow:hover{background:rgba(0,255,136,.03)}
.proc-panel .pslist .psrow.self{background:rgba(0,255,136,.06);font-weight:600}
.proc-panel .pslist .psrow .pspid{width:38px;color:var(--green);text-align:right;flex-shrink:0}
.proc-panel .pslist .psrow .pscomm{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.proc-panel .pslist .psrow .psmem{width:50px;text-align:right;color:var(--text3);flex-shrink:0}
.proc-panel .pslist .psrow .pscpu{width:36px;text-align:right;color:var(--text3);flex-shrink:0}
.proc-panel .pslist .psrow .pskill{width:20px;text-align:center;cursor:pointer;color:var(--text3);font-size:11px;flex-shrink:0;transition:all .15s}
.proc-panel .pslist .psrow .pskill:hover{color:var(--red);transform:scale(1.3)}
.proc-panel .pslist::-webkit-scrollbar{width:3px}
.proc-panel .pslist::-webkit-scrollbar-thumb{background:rgba(0,255,136,.08)}

/* ─── Preview Panel ─── */
.pv-overlay{position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(7,8,12,.95);z-index:300;display:none;flex-direction:column;animation:pvFade .2s ease}
.pv-overlay.show{display:flex}
@keyframes pvFade{from{opacity:0}}
.pv-hd{display:flex;align-items:center;gap:12px;padding:12px 24px;background:rgba(10,11,20,.95);border-bottom:1px solid var(--bdr);height:52px;flex-shrink:0}
.pv-hd .pv-icon{font-size:19px;opacity:.85}
.pv-hd .pv-title{font-size:14px;font-weight:600;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:500px}
.pv-hd .pv-meta{font-size:10px;color:var(--text3);white-space:nowrap;font-family:var(--font-mono)}
.pv-hd .pv-sp{flex:1}
.pv-hd .pv-btn{padding:6px 14px;border:1px solid rgba(0,255,136,.15);border-radius:3px;color:var(--green);font-size:11px;cursor:pointer;transition:all .2s;text-decoration:none;display:flex;align-items:center;gap:5px;font-weight:500;letter-spacing:.5px}
.pv-hd .pv-btn:hover{background:rgba(0,255,136,.06);box-shadow:0 0 14px rgba(0,255,136,.1);transform:translateY(-1px)}
.pv-hd .pv-close{background:none;border:none;color:var(--text3);font-size:22px;padding:6px 20px;cursor:pointer;border-radius:3px;transition:all .2s;line-height:1;font-weight:300}
.pv-hd .pv-close:hover{color:var(--red);background:rgba(255,68,102,.06)}
.pv-body{flex:1;display:flex;justify-content:center;align-items:center;overflow:auto;padding:24px;position:relative}
.pv-body img{max-width:92%;max-height:85vh;object-fit:contain;border-radius:var(--r);box-shadow:0 0 0 1px rgba(0,255,136,.06),0 12px 40px rgba(0,0,0,.5);animation:pvScale .25s cubic-bezier(.22,1,.36,1)}
@keyframes pvScale{from{opacity:0;transform:scale(.95)}to{opacity:1;transform:scale(1)}}
.pv-body video{max-width:92%;max-height:82vh;border-radius:var(--r);background:#000;box-shadow:0 0 0 1px var(--bdr),0 12px 40px rgba(0,0,0,.5);outline:none}
.pv-audio-wrap{background:var(--card);border:1px solid var(--bdr2);border-radius:var(--rr);padding:36px 44px;text-align:center;min-width:340px;box-shadow:0 12px 48px rgba(0,0,0,.45);animation:pvScale .25s cubic-bezier(.22,1,.36,1)}
.pv-audio-wrap .pv-audio-icon{font-size:60px;margin-bottom:14px;opacity:.35;animation:audioPulse 3s ease-in-out infinite}
@keyframes audioPulse{0%,100%{opacity:.35;transform:scale(1)}50%{opacity:.6;transform:scale(1.08)}}
.pv-audio-wrap .pv-audio-name{font-size:14px;color:var(--text);margin-bottom:6px;font-weight:600}
.pv-audio-wrap .pv-audio-meta{font-size:11px;color:var(--text3);margin-bottom:22px;font-family:var(--font-mono)}
.pv-audio-wrap audio{width:100%;max-width:420px;outline:none;margin:0 auto;display:block}
.pv-text-wrap{background:var(--card);border:1px solid var(--bdr);border-radius:var(--rr);overflow:hidden;width:100%;max-width:1000px;max-height:85vh;display:flex;flex-direction:column;box-shadow:0 12px 48px rgba(0,0,0,.45);animation:pvScale .25s cubic-bezier(.22,1,.36,1)}
.pv-text-hd{display:flex;align-items:center;gap:10px;padding:11px 18px;background:rgba(0,0,0,.2);border-bottom:1px solid var(--bdr);flex-shrink:0}
.pv-text-hd .pv-text-lang{background:rgba(0,255,136,.1);color:var(--green);font-size:9px;font-weight:700;letter-spacing:1.5px;padding:3px 8px;border-radius:2px;font-family:var(--font-mono)}
.pv-text-hd .pv-text-info{font-size:10px;color:var(--text3);font-family:var(--font-mono)}
.pv-text-body{flex:1;overflow:auto}
.pv-text-body pre{margin:0;padding:18px 0;font-family:var(--font-mono);font-size:12px;line-height:1.65;color:var(--text2);white-space:pre;tab-size:4;counter-reset:line}
.pv-text-body pre .tl{display:inline-block;width:52px;padding-right:14px;text-align:right;color:var(--text3);user-select:none;font-size:10px;opacity:.45;border-right:1px solid var(--bdr);margin-right:14px}
.pv-text-body pre .tc{color:var(--text2)}
.pv-text-body pre::-webkit-scrollbar{height:4px}.pv-text-body::-webkit-scrollbar{width:4px}.pv-text-body::-webkit-scrollbar-thumb{background:rgba(0,255,136,.08)}
.pv-body iframe.pv-pdf{width:100%;height:100%;max-width:1000px;max-height:88vh;border:none;border-radius:var(--r);background:#fff;box-shadow:0 12px 40px rgba(0,0,0,.5)}
.pv-error{text-align:center;color:var(--text3);font-size:13px;animation:pvScale .2s ease}
.pv-error .pv-err-icon{font-size:52px;margin-bottom:14px;opacity:.25}
.pv-error p{margin-bottom:6px}
.pv-error button{margin-top:18px;padding:9px 28px;background:var(--green-g);color:#07080c;border:none;border-radius:3px;font-size:12px;font-weight:600;cursor:pointer;letter-spacing:.5px;font-family:var(--font-base)}
.pv-error button:hover{box-shadow:0 0 20px rgba(0,255,136,.2);transform:translateY(-1px)}

/* ─── Responsive ─── */
@media(max-width:768px){
  .wrap{flex-direction:column;padding:12px;gap:12px}.sbar,.rbar{width:100%!important;min-width:0!important;position:static}.mn{padding:0}td,th{padding:9px 10px}.sz{display:none}.ac button{display:none}.row:hover .ac button{display:inline;opacity:1}.fp input{width:130px}.lp-card{width:90%;padding:32px 24px}.hd{padding:0 14px}
}`;

function loginPage(err){
  return'<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate"><meta http-equiv="Pragma" content="no-cache"><meta http-equiv="Expires" content="0"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FIG云盘 · V6A</title><style>'+OCEAN_CSS+'</style></head><body class="lp-body"><div class="lp-grid"></div><div class="lp-scan"></div><div class="lp-dots"><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div></div><div class="lp-card"><div class="lp-logo"><div class="lp-icon">⬡</div><h1>FIG 云盘</h1><div class="lp-sub">[ V6A ]</div></div><form method="post" action="/login"><div class="lp-fg"><label>用户名</label><input name="user" placeholder="输入用户名" autofocus></div><div class="lp-fg"><label>密码</label><input type="password" name="password" placeholder="输入密码"></div><button type="submit" class="lp-btn ripple">登 录 系 统</button><div class="lp-err">'+(err||'')+'</div></form></div></body></html>';
}

const PREVIEW_JS='// ═══════ PREVIEW JS — loaded in separate script tag to avoid escaping hell ═══════\nfunction getFT(n){\n  var e=n.split(\'.\').pop().toLowerCase();\n  var img=[\'jpg\',\'jpeg\',\'png\',\'gif\',\'webp\',\'svg\',\'bmp\',\'ico\',\'tiff\',\'tif\',\'heic\',\'heif\',\'avif\'];\n  var vid=[\'mp4\',\'webm\',\'mov\',\'avi\',\'mkv\',\'flv\',\'wmv\',\'m4v\',\'3gp\',\'ogv\'];\n  var aud=[\'mp3\',\'wav\',\'ogg\',\'flac\',\'aac\',\'m4a\',\'wma\',\'opus\',\'weba\',\'mid\',\'midi\'];\n  var txt=[\'txt\',\'log\',\'md\',\'json\',\'xml\',\'yaml\',\'yml\',\'toml\',\'ini\',\'cfg\',\'conf\',\'env\',\'csv\',\'tsv\',\'properties\',\'editorconfig\',\'gitignore\',\'dockerignore\',\'lock\',\'gradle\'];\n  var code=[\'js\',\'ts\',\'jsx\',\'tsx\',\'mjs\',\'cjs\',\'py\',\'java\',\'c\',\'cpp\',\'cc\',\'cxx\',\'h\',\'hpp\',\'cs\',\'go\',\'rs\',\'rb\',\'php\',\'swift\',\'kt\',\'kts\',\'scala\',\'lua\',\'r\',\'sql\',\'sh\',\'bash\',\'zsh\',\'bat\',\'cmd\',\'ps1\',\'pl\',\'pm\',\'dart\',\'vue\',\'svelte\',\'css\',\'scss\',\'less\',\'html\',\'htm\',\'xhtml\',\'sass\',\'styl\'];\n  if(img.indexOf(e)>=0)return\'image\';\n  if(vid.indexOf(e)>=0)return\'video\';\n  if(aud.indexOf(e)>=0)return\'audio\';\n  if(txt.indexOf(e)>=0||code.indexOf(e)>=0)return\'text\';\n  if(e===\'pdf\')return\'pdf\';\n  return\'other\';\n}\nfunction fIco(t){return t===\'image\'?\'🖼️\':t===\'video\'?\'🎬\':t===\'audio\'?\'🎵\':t===\'text\'?\'📝\':t===\'pdf\'?\'📄\':\'📎\';}\nfunction he(s){return String(s||\'\').replace(/&/g,\'&amp;\').replace(/</g,\'&lt;\').replace(/>/g,\'&gt;\');}\nfunction clb(){closePreview();}\n\nfunction previewFile(p,n){\n  var t=getFT(n),u=\'/preview?path=\'+p,d=\'/dl?path=\'+p;\n  document.getElementById(\'pv\').querySelector(\'.pv-icon\').textContent=fIco(t);\n  document.getElementById(\'pv\').querySelector(\'.pv-title\').textContent=n;\n  var b=document.getElementById(\'pv-body\'),l=document.getElementById(\'pv-dl\');\n  l.href=d;l.setAttribute(\'download\',n);\n\n  if(t===\'image\'){\n    b.innerHTML=\'<img src="\'+u+\'" alt="">\';\n  }else if(t===\'video\'){\n    b.innerHTML=\'<video controls autoplay playsinline><source src="\'+u+\'">浏览器不支持</video>\';\n  }else if(t===\'audio\'){\n    b.innerHTML=\'<div class="pv-audio-wrap"><div class="pv-audio-icon">🎵</div><div class="pv-audio-name">\'+he(n)+\'</div><div class="pv-audio-meta">音频文件</div><audio controls autoplay><source src="\'+u+\'"></audio></div>\';\n  }else if(t===\'text\'){\n    b.innerHTML=\'<div class="pv-text-wrap"><div class="pv-text-hd"><span class="pv-text-lang">\'+n.split(\'.\').pop().toUpperCase()+\'</span><span class="pv-text-info">文本文件</span></div><div class="pv-text-body"><pre>加载中...</pre></div></div>\';\n    fetch(u).then(function(r){if(!r.ok)throw Error(r.status);return r.text();}).then(function(tx){\n      var ls=tx.split(\'\\n\'),h=\'\',maxL=Math.min(ls.length,20000);\n      for(var i=0;i<maxL;i++)h+=\'<span class="tl">\'+(i+1)+\'</span><span class="tc">\'+he(ls[i])+\'</span>\\n\';\n      if(ls.length>20000)h+=\'<span class="tl">...</span><span class="tc" style="color:var(--amber)">⚠ 文件过大，前20000行</span>\';\n      var pre=b.querySelector(\'pre\');if(pre)pre.innerHTML=h;\n    }).catch(function(e){\n      var pre=b.querySelector(\'pre\');if(pre)pre.textContent=\'加载失败: \'+e.message;\n    });\n  }else if(t===\'pdf\'){\n    b.innerHTML=\'<iframe class="pv-pdf" src="\'+u+\'#toolbar=1&navpanes=1"></iframe>\';\n  }else{\n    b.innerHTML=\'<div class="pv-error"><div class="pv-err-icon">📄</div><p>不支持预览此类型</p><p style="font-size:10px;opacity:.5;margin-top:4px">\'+n.split(\'.\').pop().toUpperCase()+\' 文件</p><button onclick="location.href=\\\'\'+d+\'\\\'">⬇ 下载文件</button></div>\';\n  }\n  document.getElementById(\'pv\').classList.add(\'show\');\n  document.body.style.overflow=\'hidden\';\n}\n\nfunction closePreview(){\n  document.getElementById(\'pv\').classList.remove(\'show\');\n  document.body.style.overflow=\'\';\n  var v=document.querySelector(\'#pv video,#pv audio,#pv iframe\');\n  if(v){if(v.tagName===\'IFRAME\')v.src=\'about:blank\';else{v.pause();v.currentTime=0;}}\n  document.getElementById(\'pv-body\').innerHTML=\'\';\n}\n';
function mainPage(uname,rel,files,sort,order,page,limit,total,hasMore,hasPrev,users){
  let isAdmin=uname===ADMIN,ulist=users||[],ufree='-',uused='-',uperc=0,utotals='-';
  try{let s=fs.statfsSync(ROOT),t=s.bsize*s.blocks;ufree=F(s.bsize*s.bfree);uused=F(t-s.bsize*s.bfree);utotals=F(t);uperc=Math.round((1-s.bfree/s.blocks)*100)}catch(e){}
  let uhtml=ulist.map(function(u){
    let sz='-';try{sz=F(dirSize(rootFor(u)))}catch(e){}
    return'<div class="us-item'+(u===uname?' cur':'')+'" onclick="nav(\'/'+u+'\')"><span>▸</span><span>'+u+'</span>'+(u===ADMIN?'<span class="adm">管</span>':'')+'<span style="margin-left:auto;font-size:10px;color:var(--text3)">'+sz+'</span></div>';
  }).join('');
  let t=rel==='/'?'根目录':path.basename(rel);
  let b=rel.split('/').filter(Boolean);
  let bcHtml='<a href="/">📂 根目录</a>';
  for(let i=0;i<b.length;i++){let fp='/'+b.slice(0,i+1).join('/');bcHtml+='<span class="sep">/</span><a href="/?path='+encodeURIComponent(fp)+'">'+b[i]+'</a>'}
  bcHtml+='<span class="cur">'+(rel==='/'?'根目录':path.basename(rel))+'</span>';
  let rows='';
  files.forEach(f=>{
    let fp=rel==='/'?'/'+f.name:rel+'/'+f.name;
    let lk=f.isDir?'/?path='+encodeURIComponent(fp):'/dl?path='+encodeURIComponent(fp);
    let fn=esc(f.name),efp=encodeURIComponent(fp);
    let pv=!f.isDir?' onclick="event.stopPropagation();previewFile(\''+efp+'\',\''+fn+'\')"':'';
    let rowClick=f.isDir?"location.href='"+lk+"'":"previewFile('"+efp+"','"+fn+"')";
    let actBtns='<button onclick="event.stopPropagation();rn(\''+fn+'\')" title="重命名">✎</button><button class="btn-del" onclick="event.stopPropagation();dl(\''+fn+'\','+f.isDir+')" title="删除">✕</button>';
    if(f.isDir)actBtns='<button onclick="event.stopPropagation();dlzip(\''+fn+'\')" title="打包下载">⬇</button>'+actBtns;
    rows+='<tr class="row" data-n="'+fn+'" onclick="'+rowClick+'"><td onclick="event.stopPropagation()"><input type="checkbox" class="cb" onchange="ts(\''+fn+'\',this)"></td><td><span class="fi">'+f.ico+'</span><a href="'+lk+'"'+pv+' class="lk" data-t="'+(f.isDir?'dir':'file')+'" data-p="'+efp+'" onclick="event.stopPropagation()">'+fn+'</a></td><td class="sz">'+f.size+'</td><td class="tm">'+(f.mtime||'')+'</td><td class="ac">'+actBtns+'</td></tr>'
  });
  if(!rows)rows='<tr><td colspan="5" class="no"><div style="font-size:48px;opacity:.12;margin-bottom:12px">⬡</div><div style="font-size:14px;color:var(--text3)">暂无文件</div><div style="font-size:11px;color:var(--text3);margin-top:6px;opacity:.6">拖拽文件到上方区域上传</div></td></tr>';
  let pgHtml='';
  if(hasPrev||hasMore){
    let pages=Math.ceil(total/limit);
    pgHtml='<div class="pg"><span style="font-size:11px;color:var(--text3);margin-right:10px">共 '+total+' 项 / '+pages+' 页</span>';
    if(hasPrev)pgHtml+='<button onclick="gp('+(page-1)+')">◂ 上一页</button>';else pgHtml+='<button disabled>◂</button>';
    pgHtml+='<span class="pgi">第 '+page+' 页</span>';
    if(hasMore)pgHtml+='<button onclick="gp('+(page+1)+')">下一页 ▸</button>';else pgHtml+='<button disabled>▸</button>';
    pgHtml+='</div>';
  }
  let sa=k=>{if(sort!==k)return'↕';return order==='asc'?'↑':'↓'};
  let sc1=sort==='name'?' ac':'',sc2=sort==='size'?' ac':'',sc3=sort==='time'?' ac':'';
  let adminPanel='';
  if(isAdmin){
    let uListHtml=Object.keys(USERS).map(function(u){
      return'<div class="ad-user"><span>▸ '+u+'</span>'+(u===ADMIN?'<span class="adm">管</span>':'')+'<div style="margin-left:auto;display:flex;gap:3px"><button onclick="adEdit(\''+u+'\')" title="改密" style="font-size:11px;padding:3px 6px;background:rgba(255,255,255,.03);border:1px solid var(--bdr);border-radius:2px;color:var(--text2);cursor:pointer">🔑</button>'+(u!==ADMIN?'<button onclick="adDel(\''+u+'\')" title="删除用户" style="font-size:11px;padding:3px 6px;background:rgba(255,255,255,.03);border:1px solid var(--bdr);border-radius:2px;color:var(--text2);cursor:pointer">✕</button>':'')+'</div></div>';
    }).join('');
    adminPanel='<div class="rbar"><div class="sbar-t">⚙ 管理面板</div><div class="rbar-list">'+uListHtml+'</div><div class="ad-add"><input id="adNewUser" placeholder="新用户名"><input id="adNewPass" type="text" placeholder="密码"><button onclick="adAdd()" class="ripple">+ 添加用户</button></div><div class="proc-panel"><div class="proc-title">⚡ 进程监控</div><div class="proc-stats" id="procStats"><div class="proc-stat"><span class="ps-label">PID</span><span class="ps-val" id="psPid">-</span></div><div class="proc-stat"><span class="ps-label">运行时间</span><span class="ps-val" id="psUp">-</span></div><div class="proc-stat"><span class="ps-label">内存占用</span><span class="ps-val" id="psMem">-</span></div><div class="proc-bar"><div class="proc-fill mem" id="psMemBar" style="width:0%"></div></div><div class="proc-stat"><span class="ps-label">活跃连接</span><span class="ps-val" id="psConn">-</span></div><div class="proc-stat"><span class="ps-label">CPU</span><span class="ps-val" id="psCpu">-</span></div><div class="proc-refresh" id="psRefresh">⏳ 刷新中...</div></div><button class="proc-btn" id="procBtn" onclick="procRestart()">🔄 重启服务</button><button class="pslist-toggle" id="pslistToggle" onclick="psToggle()">📡 活跃传输 ▾</button><div class="pslist" id="pslist"><div style="padding:12px;text-align:center;color:var(--text3);font-size:10px">加载中...</div></div></div></div>';
  }
  let scr="var path="+JSON.stringify(rel)+",sort="+JSON.stringify(sort)+",order="+JSON.stringify(order)+",page="+(page||1)+",limit="+(limit||50)+",sel={};"+
  "function tm(m){var c=document.getElementById('toast'),t=document.createElement('div');t.className='t';t.textContent=m;c.appendChild(t);setTimeout(function(){t.classList.add('out');setTimeout(function(){t.remove()},300)},2400)}"+
  "function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\\\"/g,'&quot;').replace(/'/g,'&#39;')}"+
  "function os(){document.getElementById('sr').classList.add('show');var i=document.getElementById('sr').querySelector('input');i.focus();i.value=''}"+
  "function cs(){document.getElementById('sr').classList.remove('show');fs('')}"+
  "function fs(q){var ql=(q||'').toLowerCase();document.querySelectorAll('.row').forEach(function(r){r.style.display=(!ql||(r.getAttribute('data-n')||'').toLowerCase().includes(ql))?'':'none'})}"+
  "function sa(v){sel={};if(v)document.querySelectorAll('.row').forEach(function(r){if(r.style.display!=='none')sel[r.getAttribute('data-n')]=1});ub()}"+
  "function ts(n,c){if(c.checked)sel[n]=1;else delete sel[n];ub()}"+
  "function ub(){var b=document.getElementById('bar'),k=Object.keys(sel);document.getElementById('bcnt').textContent=k.length;b.classList.toggle('show',k.length>0)}"+
  "function clr(){sel={};document.querySelectorAll('.cb').forEach(function(c){c.checked=false});ub()}"+
  "function bdl(){var k=Object.keys(sel);if(!k.length)return;mod('<h2>确认批量删除</h2><p>删除选中的 '+k.length+' 项？此操作不可恢复。</p><div class=\"mb\"><button class=\"bt2\" onclick=\"clm()\">取消</button><button class=\"bt3\" onclick=\"doBdl()\">确认删除</button></div>')}"+
  "function doBdl(){var k=Object.keys(sel);clm();fetch('/api/bdel',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:path,names:k})}).then(function(r){return r.json()}).then(function(d){if(d.ok){tm('✅ 已删除 '+d.count+' 项');sel={};ld()}else tm('❌ '+(d.err||'操作失败'))}).catch(function(){tm('❌ 操作失败')})}"+
  "function bzip(){var k=Object.keys(sel);if(!k.length)return;var names=k.join(',');location.href='/api/zip?path='+encodeURIComponent(path)+'&names='+encodeURIComponent(names);sel={};ub()}"+
  "function dlzip(n){var names=n;location.href='/api/zip?path='+encodeURIComponent(path)+'&names='+encodeURIComponent(names)}"+
  "function rn(o){mod('<h2>重命名</h2><input id=\"rni\" value=\"'+o+'\"><div class=\"mb\"><button class=\"bt2\" onclick=\"clm()\">取消</button><button class=\"bt1\" id=\"rn-btn\">确定</button></div>');setTimeout(function(){var e=document.getElementById('rni');if(e)e.select()},50);setTimeout(function(){var b=document.getElementById('rn-btn');if(b)b.onclick=function(){doRn(o)}},10)}"+
  "function doRn(o){var n=document.getElementById('rni').value.trim();if(!n||n===o){clm();return}clm();fetch('/api/rename',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:path,old:o,new:n})}).then(function(r){return r.json()}).then(function(d){if(d.ok){tm('✅ 已重命名');ld()}else tm('❌ '+(d.err||'操作失败'))}).catch(function(){tm('❌ 操作失败')})}"+
  "function dl(n,D){mod('<h2>确认删除</h2><p>删除'+(D?'文件夹':'文件')+' <b style=\"color:var(--red)\">'+n+'</b>？不可恢复。</p><div class=\"mb\"><button class=\"bt2\" onclick=\"clm()\">取消</button><button class=\"bt3\" id=\"dl-btn\">确认删除</button></div>');setTimeout(function(){var b=document.getElementById('dl-btn');if(b)b.onclick=function(){doDl(n)}},10)}"+
  "function doDl(n){clm();fetch('/api/del',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:path+'/'+n})}).then(function(r){return r.json()}).then(function(d){if(d.ok){tm('✅ 已删除');ld()}else tm('❌ '+(d.err||'操作失败'))}).catch(function(){tm('❌ 操作失败')})}"+
  "function mkd(i){var n=i.value.trim();if(!n)return;fetch('/api/mkdir',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:path,name:n})}).then(function(r){return r.json()}).then(function(d){if(d.ok){i.value='';tm('✅ 已创建文件夹 '+n);ld()}else tm('❌ '+(d.err||'操作失败'))})}"+
  "function so(k){if(sort===k)order=order==='asc'?'desc':'asc';else{sort=k;order='asc'}page=1;ld()}"+
  "function gp(p){page=p;ld()}"+
  "function ld(){fetch('/api/ls?path='+encodeURIComponent(path)+'&sort='+sort+'&order='+order+'&page='+page+'&limit='+limit).then(function(r){return r.json()}).then(function(d){if(!d.ok)return tm('❌ '+(d.err||'加载失败'));"+
    "var h='',pgH='';d.files.forEach(function(f){var en=esc(f.name);var fp=d.path==='/'?'/'+f.name:d.path+'/'+f.name;var lk=f.isDir?'/?path='+encodeURIComponent(fp):'/dl?path='+encodeURIComponent(fp);var efp=encodeURIComponent(fp);var pv=!f.isDir?' onclick=\"event.stopPropagation();previewFile(\\''+efp+'\\',\\''+en+'\\')\"':'';"+
    "var rowClick=f.isDir?'location.href=\\\''+lk+'\\\'':'previewFile(\\\''+efp+'\\\',\\\''+en+'\\\')';var btns='<button onclick=\"event.stopPropagation();rn(\\''+en+'\\')\">✎</button><button class=\"btn-del\" onclick=\"event.stopPropagation();dl(\\''+en+'\\','+f.isDir+')\">✕</button>';"+
    "if(f.isDir)btns='<button onclick=\"event.stopPropagation();dlzip(\\''+en+'\\')\">⬇</button>'+btns;"+
    "h+='<tr class=\"row\" data-n=\"'+en+'\" onclick=\"'+rowClick+'\"><td onclick=\"event.stopPropagation()\"><input type=\"checkbox\" class=\"cb\" onchange=\"ts(\\''+en+'\\',this)\" '+(sel[f.name]?'checked':'')+'></td><td><span class=\"fi\">'+f.ico+'</span><a href=\"'+lk+'\"'+pv+' onclick=\"event.stopPropagation()\" class=\"lk\">'+en+'</a></td><td class=\"sz\">'+f.size+'</td><td class=\"tm\">'+(f.mtime||'')+'</td><td class=\"ac\">'+btns+'</td></tr>'});"+
    "if(!h)h='<tr><td colspan=\"5\" class=\"no\"><div style=\"font-size:48px;opacity:.12;margin-bottom:12px\">⬡</div><div style=\"font-size:14px;color:var(--text3)\">暂无文件</div></td></tr>';"+
    "if(d.hasMore||d.hasPrev){var pages=Math.ceil(d.total/d.limit)||1;pgH='<div class=\"pg\"><span style=\"font-size:11px;color:var(--text3);margin-right:10px\">共 '+d.total+' 项 / '+pages+' 页</span>';if(d.hasPrev)pgH+='<button onclick=\"gp('+(d.page-1)+')\">◂ 上一页</button>';else pgH+='<button disabled>◂</button>';pgH+='<span class=\"pgi\">第 '+d.page+' 页</span>';if(d.hasMore)pgH+='<button onclick=\"gp('+(d.page+1)+')\">下一页 ▸</button>';else pgH+='<button disabled>▸</button>';pgH+='</div>'}"+
    "document.querySelector('.tbl table').innerHTML='<thead><tr><th style=\"width:30px\"><input type=\"checkbox\" onchange=\"sa(this.checked)\"></th><th class=\"sb\" onclick=\"so(\\'name\\')\">名称 <span class=\"ar"+(sort==='name'?' ac':'')+"\">"+("'+(sort==='name'?(order==='asc'?'↑':'↓'):'↕')+'")+"</span></th><th class=\"sb\" onclick=\"so(\\'size\\')\">大小 <span class=\"ar"+(sort==='size'?' ac':'')+"\">"+("'+(sort==='size'?(order==='asc'?'↑':'↓'):'↕')+'")+"</span></th><th class=\"sb\" onclick=\"so(\\'time\\')\">日期 <span class=\"ar"+(sort==='time'?' ac':'')+"\">"+("'+(sort==='time'?(order==='asc'?'↑':'↓'):'↕')+'")+"</span></th><th style=\"width:110px\">操作</th></tr></thead>'+h;"+
    "var bc=document.getElementById('bc');var parts=d.path.split('/').filter(Boolean);var bhtml='<a href=\"/\">📂 根目录</a>';for(var i=0;i<parts.length;i++){var fp='/'+parts.slice(0,i+1).join('/');bhtml+='<span class=\"sep\">/</span><a href=\"#\" onclick=\"event.preventDefault();nav(\\''+fp+'\\')\">'+parts[i]+'</a>'}bhtml+='<span class=\"cur\">'+(d.path==='/'?'根目录':parts[parts.length-1]||'根目录')+'</span>';bc.innerHTML=bhtml;"+
    "path=d.path;page=d.page||1;var app=document.getElementById('app');if(app){app.dataset.pg=page;}"+
    "var oldPg=document.querySelector('.pg');if(oldPg)oldPg.remove();if(pgH){var tbl=document.querySelector('.tbl');var dv=document.createElement('div');dv.innerHTML=pgH;tbl.parentNode.insertBefore(dv.firstChild,tbl.nextSibling)}"+
    "var sr=document.getElementById('sr').querySelector('input');if(sr)fs(sr.value)})};"+
  "function nav(p){path=p;page=1;ld()}"+
  "function previewFile(p,n){if(typeof _previewFile==='function')_previewFile(p,n)}"+
  "function closePreview(){if(typeof _closePreview==='function')_closePreview()}"+
  "function clb(){closePreview()}"+
  "function mod(h){document.getElementById('mkc').innerHTML=h;document.getElementById('mk').classList.add('show')}"+
  "function clm(){document.getElementById('mk').classList.remove('show')}"+
  "function upx(f){if(!f||!f.length)return;var fm=new FormData();fm.set('path',path);for(var j=0;j<f.length;j++)fm.append('files',f[j],f[j].webkitRelativePath||f[j].name);document.getElementById('pb').classList.add('show');var x=new XMLHttpRequest();x.open('POST','/upload');x.upload.onprogress=function(e){if(e.lengthComputable){document.getElementById('pbr').style.width=(e.loaded/e.total*100)+'%';document.getElementById('pbs').textContent='上传中... '+(e.loaded/1e6).toFixed(1)+'/'+(e.total/1e6).toFixed(1)+' MB'}};x.onload=function(){document.getElementById('pb').classList.remove('show');document.getElementById('pbr').style.width='0';var d=JSON.parse(x.responseText);if(d.ok){tm('✅ 上传完成，共 '+d.count+' 个文件');ld()}else tm('❌ '+(d.err||'上传失败'))};x.onerror=function(){document.getElementById('pb').classList.remove('show');tm('❌ 上传失败')};x.send(fm)}"+
  "var upq=[];function qf(f){for(var i=0;i<f.length;i++)upq.push(f[i]);document.getElementById('upfile').value='';document.getElementById('upfolder').value='';ruq()}function ruq(){var q=document.getElementById('qa');if(!upq.length){q.style.display='none';return}q.classList.add('show');for(var i=0,s=0;i<upq.length;i++)s+=upq[i].size;document.getElementById('qai').textContent='已选 '+upq.length+' 个文件 ('+(s/1e6).toFixed(1)+' MB)'}function qup(){if(!upq.length)return;upx(upq);upq=[];ruq()}function qclr(){upq=[];ruq()}"+
  "function adAdd(){var u=document.getElementById('adNewUser').value.trim();var p=document.getElementById('adNewPass').value.trim();if(!u){tm('❌ 请输入用户名');return}if(!p){tm('❌ 请输入密码');return}fetch('/api/users/add',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user:u,pass:p})}).then(function(r){return r.json()}).then(function(d){if(d.ok){tm('✅ 已添加用户 '+u);document.getElementById('adNewUser').value='';document.getElementById('adNewPass').value='';setTimeout(function(){location.reload()},500)}else tm('❌ '+(d.err||'操作失败'))}).catch(function(){tm('❌ 操作失败')})}"+
  "function adDel(u){mod('<h2>删除用户</h2><p>确定删除用户 <b style=\"color:var(--red)\">'+u+'</b>？</p><div class=\"mb\"><button class=\"bt2\" onclick=\"clm()\">取消</button><button class=\"bt3\" onclick=\\'doAdDel('+JSON.stringify(u)+')\\'>确认删除</button></div>')}"+
  "function doAdDel(u){clm();fetch('/api/users/del',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user:u})}).then(function(r){return r.json()}).then(function(d){if(d.ok){tm('✅ 已删除用户 '+u);setTimeout(function(){location.reload()},500)}else tm('❌ '+(d.err||'操作失败'))}).catch(function(){tm('❌ 操作失败')})}"+
  "function adEdit(u){mod('<h2>修改密码 - '+u+'</h2><input id=\"adep\" placeholder=\"新密码\"><div class=\"mb\"><button class=\"bt2\" onclick=\"clm()\">取消</button><button class=\"bt1\" onclick=\\'doAdEdit('+JSON.stringify(u)+')\\'>确定</button></div>')}"+
  "function doAdEdit(u){var p=document.getElementById('adep').value.trim();if(!p){clm();return}clm();fetch('/api/users/add',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user:u,pass:p})}).then(function(r){return r.json()}).then(function(d){if(d.ok){tm('✅ 密码已更新');setTimeout(function(){location.reload()},500)}else tm('❌ '+(d.err||'操作失败'))}).catch(function(){tm('❌ 操作失败')})}"+
  "var procTimer=0;function procPoll(){var s=document.getElementById('procStats');if(!s)return;fetch('/api/proc').then(function(r){return r.json()}).then(function(d){var cl='ok';if(parseFloat(d.memPercent)>50)cl='warn';if(parseFloat(d.memPercent)>80)cl='danger';document.getElementById('psPid').textContent=d.pid;document.getElementById('psPid').className='ps-val';document.getElementById('psUp').textContent=d.uptime;document.getElementById('psUp').className='ps-val';document.getElementById('psMem').textContent=d.memRSS;document.getElementById('psMem').className='ps-val '+cl;document.getElementById('psMemBar').style.width=d.memPercent+'%';document.getElementById('psMemBar').className='proc-fill mem '+(parseFloat(d.memPercent)>50?'warn':'')+(parseFloat(d.memPercent)>80?'danger':'');document.getElementById('psConn').textContent=d.conns;document.getElementById('psConn').className='ps-val';document.getElementById('psCpu').textContent=d.cpu+'%';document.getElementById('psCpu').className='ps-val';document.getElementById('psRefresh').textContent='🟢 实时监控中 · '+(new Date()).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit'})}).catch(function(){document.getElementById('psRefresh').textContent='🔴 连接失败'})}"+
  "function procRestart(){var b=document.getElementById('procBtn');if(b.classList.contains('restarting'))return;b.classList.add('restarting');b.textContent='⏳ 重启中...';tm('🔄 正在重启服务，请等待...');fetch('/api/restart').then(function(){return null}).catch(function(){});setTimeout(function(){location.reload()},3500)}"+
  "var psOpen=false;function psToggle(){psOpen=!psOpen;var l=document.getElementById('pslist'),t=document.getElementById('pslistToggle');l.classList.toggle('show',psOpen);t.textContent=psOpen?'📡 隐藏传输列表 ▴':'📡 活跃传输 ▾';if(psOpen)psLoad()}function psLoad(){var l=document.getElementById('pslist');if(!l)return;fetch('/api/ps').then(function(r){return r.json()}).then(function(d){if(!d||!d.length){l.innerHTML='<div style=\"padding:16px;text-align:center;color:var(--text3);font-size:10px\">🟢 暂无活跃传输</div>';return}var h='<div style=\"display:flex;gap:6px;padding:3px 8px;font-size:8px;color:var(--text3);letter-spacing:1px;border-bottom:1px solid var(--bdr);position:sticky;top:0;background:rgba(10,11,20,.95)\"><span style=\"flex:1;min-width:0\">来源地址</span><span style=\"width:55px;text-align:right;flex-shrink:0\">在线时长</span><span style=\"width:20px;flex-shrink:0\"></span></div>';for(var i=0;i<d.length;i++){var c=d[i];h+='<div class=\"psrow\"><span class=\"pscomm\" title=\"'+c.client+'\">'+c.client+'</span><span class=\"psmem\" style=\"width:55px\">'+c.duration+'</span><span class=\"pskill\" onclick=\"psKillConn(\\''+c.client+'\\')\" title=\"断开 '+c.client+'\">✕</span></div>'}l.innerHTML=h}).catch(function(){l.innerHTML='<div style=\"padding:12px;text-align:center;color:var(--red);font-size:10px\">加载失败</div>'})}function psKillConn(client){if(!confirm('断开连接 '+client+'？'))return;fetch('/api/kill',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({client:client})}).then(function(r){return r.json()}).then(function(d){if(d.ok){tm('✅ 已断开: '+client);psLoad()}else tm('❌ '+(d.err||'操作失败'))}).catch(function(){tm('❌ 操作失败')})}"+
  "procPoll();procTimer=setInterval(procPoll,5000);"+
  "document.getElementById('uz').addEventListener('dragover',function(e){e.preventDefault();e.currentTarget.classList.add('drag')});document.getElementById('uz').addEventListener('dragleave',function(e){e.currentTarget.classList.remove('drag')});document.getElementById('uz').addEventListener('drop',function(e){e.preventDefault();e.currentTarget.classList.remove('drag');if(e.dataTransfer.files.length)qf(e.dataTransfer.files)});"+
  "document.addEventListener('keydown',function(e){if(e.key==='Escape'){clm();clb();cs()}if(e.key==='/'&&['INPUT','TEXTAREA'].indexOf(e.target.tagName)<0){e.preventDefault();os()}});document.getElementById('mk').addEventListener('click',function(e){if(e.target===e.currentTarget)clm()})";
  return'<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate"><meta http-equiv="Pragma" content="no-cache"><meta http-equiv="Expires" content="0"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+t+' · FIG云盘</title><style>'+OCEAN_CSS+'</style></head><body>'+
  '<div class="hd"><div class="hd-logo"><div class="hd-icon">⬡</div><h1>FIG 云盘</h1></div><span class="hd-ver">V6A</span>'+
  '<span class="hd-user">▸ '+uname+'</span>'+(isAdmin?'<span class="hd-admin">⚡管理</span>':'')+
  '<div class="hd-sp"></div><a href="/logout" class="hd-out">退出</a></div>'+
  '<div class="wrap"><div class="sbar"><div class="sbar-t">▸ 用户列表</div>'+uhtml+
  '<div class="us-item" style="cursor:pointer" onclick="nav(\'/\u516c\u5171\u6587\u4ef6\u5939\')"><span>▸</span><span>公共文件夹</span></div>'+
  '<div class="sbar-st"><div class="st-h">▸ 存储空间</div><div class="st-info"><div>已用 '+uused+' / 总计 '+utotals+'</div>'+
  '<div class="st-bar"><div class="st-fill" style="width:'+uperc+'%"></div></div>'+
  '<span style="font-size:9px">'+uperc+'% 已用 · 可用 '+ufree+'</span></div></div></div>'+
  '<div class="mn" id="app" data-p="'+rel+'" data-s="'+sort+'" data-o="'+order+'" data-pg="'+page+'" data-lm="'+limit+'">'+
  '<div class="sr" id="sr"><input placeholder="搜索文件..." oninput="fs(this.value)" autocomplete="off"><button style="background:rgba(255,255,255,.03);border:1px solid var(--bdr);border-radius:2px;padding:5px 12px;font-size:11px;color:var(--text2);cursor:pointer" onclick="cs()">取消</button></div>'+
  '<div class="tb"><div class="bc" id="bc">'+bcHtml+'</div><button onclick="os()" style="background:none;border:none;font-size:16px;cursor:pointer;color:var(--text2);padding:3px 6px;border-radius:2px" title="搜索 /">⌕</button></div>'+
  '<div class="bar" id="bar"><span>已选 <span id="bcnt">0</span> 项</span><div class="sp"></div><button onclick="clr()">取消</button><button onclick="bdl()">批量删除</button><button onclick="bzip()">打包下载</button></div>'+
  '<div class="up" id="uz"><div class="ur">'+
  '<input type="file" id="upfile" multiple onchange="qf(this.files)" style="display:none">'+
  '<button onclick="document.getElementById(\'upfile\').click()" class="up-btn uf ripple">⬆ 上传文件</button>'+
  '<span style="color:var(--text3);font-size:10px;margin:0 3px">|</span>'+
  '<input type="file" id="upfolder" style="display:none" webkitdirectory onchange="qf(this.files)">'+
  '<button onclick="document.getElementById(\'upfolder\').click()" class="up-btn ud">📁 上传文件夹</button>'+
  '<span style="flex:1"></span>'+
  '<span style="color:var(--text3);font-size:11px">拖拽文件到此处上传</span></div>'+
  '<div class="qa" id="qa"><span class="qa-info" id="qai"></span><span style="flex:1"></span><button class="qa-up ripple" onclick="qup()">⬆ 开始上传</button><button class="qa-cl" onclick="qclr()">清空</button></div>'+
  '<div class="pb" id="pb"><div class="pw"><div class="pbi" id="pbr"></div></div><div class="ps" id="pbs"></div></div></div>'+
  '<div class="fp"><input placeholder="新建文件夹名称" onkeydown="if(event.key===\'Enter\')mkd(this)"><button class="fp-btn ripple" onclick="mkd(this.parentElement.querySelector(\'input\'))">📁 创建</button></div>'+
  '<div class="tbl"><table><thead><tr><th style="width:30px"><input type="checkbox" onchange="sa(this.checked)"></th>'+
  '<th class="sb" onclick="so(\'name\')">名称 <span class="ar'+sc1+'">'+sa('name')+'</span></th>'+
  '<th class="sb" onclick="so(\'size\')">大小 <span class="ar'+sc2+'">'+sa('size')+'</span></th>'+
  '<th class="sb" onclick="so(\'time\')">日期 <span class="ar'+sc3+'">'+sa('time')+'</span></th>'+
  '<th style="width:110px">操作</th></tr></thead>'+rows+'</table></div>'+pgHtml+'</div>'+
  adminPanel+'</div>'+
  '<div class="mk" id="mk"><div class="mc" id="mkc"></div></div>'+
  '<div class="pv-overlay" id="pv" onclick="closePreview()">'+
  '<div class="pv-hd" onclick="event.stopPropagation()">'+
  '<span class="pv-icon">📄</span>'+
  '<span class="pv-title"></span>'+
  '<span class="pv-meta"></span>'+
  '<div class="pv-sp"></div>'+
  '<a class="pv-btn" id="pv-dl" download>⬇ 下载</a>'+
  '<button class="pv-close" onclick="closePreview()">×</button>'+
  '</div>'+
  '<div class="pv-body" id="pv-body" onclick="event.stopPropagation()"></div>'+
  '</div>'+
  '<div class="toast" id="toast"></div><script>'+scr+'</script><script>'+PREVIEW_JS+'</script></body></html>';
}

// ═══════════ SERVER ROUTING ═══════════

const ACTIVE=new Map();
const server=http.createServer((req,res)=>{
  let sock=req.socket;if(sock){let k=(sock.remoteAddress||'').replace(/^::ffff:/,'')+':'+(sock.remotePort||0);if(!ACTIVE.has(k)){ACTIVE.set(k,{client:k,start:Date.now(),sock:sock});sock.once('close',()=>ACTIVE.delete(k))}}
  let pn=url.parse(req.url,true).pathname,q=url.parse(req.url,true).query,uname=auth(req);
  if(!uname && req.headers['authorization']){
    let m = req.headers['authorization'].match(/Basic\s+(.+)/);
    if(m){
      let dec = Buffer.from(m[1],'base64').toString();
      let [user,pass] = dec.split(':');
      if(USERS[user] && pass === USERS[user]) uname = user;
    }
  }
  // /pub/ → 代理到 pub-server (9099)
  if(pn==='/pub'||pn.startsWith('/pub/')){
    let pr=http.request({hostname:'127.0.0.1',port:9099,path:req.url,method:req.method,headers:req.headers},prr=>{
      res.writeHead(prr.statusCode,prr.headers);prr.pipe(res)
    });
    pr.on('error',()=>{res.writeHead(502);res.end('502')});
    req.pipe(pr);return
  }
  if(pn!=='/login'&&!uname){
    if(pn.startsWith('/api/')||pn==='/upload'||pn.startsWith('/api/zip')){res.writeHead(401,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'未登录'}))}
    if(pn.startsWith('/dl')||pn.startsWith('/preview')){res.writeHead(302,{Location:'/login'});return res.end()}
    res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-cache, no-store, must-revalidate','Pragma':'no-cache','Expires':'0'});return res.end(loginPage())
  }
  try{
  if(pn==='/login'){
    if(req.method==='GET'){res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-cache, no-store, must-revalidate','Pragma':'no-cache','Expires':'0'});return res.end(loginPage())}
    let b='';req.on('data',c=>{b+=c;if(b.length>1e4)req.destroy()});req.on('end',()=>{let p=new URLSearchParams(b),u=p.get('user'),pw=p.get('password');if(USERS[u]&&pw===USERS[u]){let t=addSession(u);res.writeHead(302,{Location:'/',"Set-Cookie":"session="+t+"; Path=/; HttpOnly; SameSite=Lax; Max-Age="+(TTL/1000)});res.end()}else{res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-cache, no-store, must-revalidate','Pragma':'no-cache','Expires':'0'});res.end(loginPage('用户名或密码错误'))}});return
  }
  if(pn==='/logout'){let c=(req.headers.cookie||'').split(';').map(s=>s.trim());for(let s of c)if(s.startsWith('session=')){delete SESS[s.slice(8)];break};res.writeHead(302,{Location:'/login'});return res.end()}

  // WebDAV
  if (pn.startsWith('/dav/') || pn === '/dav') {
    let davPath = pn === '/dav' ? '/' : pn.slice(4);
    let abs = sp(decodeURIComponent(davPath), uname);
    if (!abs) { res.writeHead(400); return res.end() }
    let parentDir = path.dirname(abs);
    if (!fs.existsSync(parentDir)) fs.mkdirSync(parentDir, { recursive: true });
    if (req.method === 'PROPFIND') {
      let depth = req.headers['depth'] || '1';
      let result = '<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">';
      try {
        if (!fs.existsSync(abs)) { res.writeHead(404); return res.end() }
        let stat = fs.statSync(abs);
        let href = encodeURI('/dav' + davPath);
        result += '<D:response><D:href>' + href + '</D:href><D:propstat><D:prop>';
        if (stat.isDirectory()) {
          result += '<D:resourcetype><D:collection/></D:resourcetype>';
          result += '</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
          if (depth !== '0') {
            let entries = fs.readdirSync(abs, { withFileTypes: true });
            for (let e of entries) {
              let ep = encodeURI('/dav' + (davPath === '/' ? '' : davPath) + '/' + e.name);
              let es = fs.statSync(path.join(abs, e.name));
              result += '<D:response><D:href>' + ep + '</D:href><D:propstat><D:prop>';
              if (e.isDirectory()) result += '<D:resourcetype><D:collection/></D:resourcetype>';
              result += '<D:getcontentlength>' + (es.size || 0) + '</D:getcontentlength>';
              result += '<D:getlastmodified>' + es.mtime.toUTCString() + '</D:getlastmodified>';
              result += '</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
            }
          }
        } else {
          result += '<D:resourcetype></D:resourcetype>';
          result += '<D:getcontentlength>' + stat.size + '</D:getcontentlength>';
          result += '<D:getlastmodified>' + stat.mtime.toUTCString() + '</D:getlastmodified>';
          result += '</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
        }
      } catch(e) {}
      result += '</D:multistatus>';
      res.writeHead(207, { 'Content-Type': 'application/xml; charset=utf-8' });
      return res.end(result);
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) { res.writeHead(404); return res.end() }
      let stat = fs.statSync(abs);
      let headers = {'Content-Type': mime(path.extname(abs).toLowerCase().slice(1)),'Content-Length': stat.size,'Last-Modified': stat.mtime.toUTCString(),'Cache-Control': 'no-cache'};
      if (req.method === 'HEAD') { res.writeHead(200, headers); return res.end() }
      res.writeHead(200, headers);
      if(res.socket)res.socket.setNoDelay(true);
      return fs.createReadStream(abs,{highWaterMark:1024*1024}).pipe(res);
    }
    if (req.method === 'PUT') {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      let tmpPath = abs + '.tmp_' + Date.now();
      let fd = fs.openSync(tmpPath, 'w');let bytes = 0;
      req.on('data', c => { try { bytes += fs.writeSync(fd, c); } catch(e) {} });
      req.on('end', () => {try { fs.closeSync(fd); } catch(e) {}try { fs.renameSync(tmpPath, abs); } catch(e) { fs.copyFileSync(tmpPath, abs); fs.unlinkSync(tmpPath); }res.writeHead(201); res.end();});
      req.on('error', () => { try { fs.closeSync(fd); } catch(e) {} try { fs.unlinkSync(tmpPath); } catch(e) {} });return;
    }
    if (req.method === 'DELETE') {
      if (!fs.existsSync(abs)) { res.writeHead(404); return res.end() }
      let s = fs.statSync(abs);
      if (s.isDirectory()) fs.rmSync(abs, { recursive: true }); else fs.unlinkSync(abs);
      res.writeHead(204); return res.end();
    }
    if (req.method === 'MKCOL') {if (fs.existsSync(abs)) { res.writeHead(405); return res.end() }fs.mkdirSync(abs, { recursive: true }); res.writeHead(201); return res.end();}
    if (req.method === 'OPTIONS') {res.writeHead(200, { 'Allow': 'OPTIONS,PROPFIND,GET,HEAD,PUT,DELETE,MKCOL', 'DAV': '1,2', 'MS-Author-Via': 'DAV' });return res.end();}
    res.writeHead(405); return res.end();
  }

  // ZIP download (streaming — zip stdout → response, no temp file)
  if(pn==='/api/zip'){
    let r=sr(q.path||'/'),a=sp(r,uname);
    if(!a){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'无效路径'}))}
    let names=(q.names||'').split(',').map(decodeURIComponent).filter(Boolean);
    if(!names.length&&fs.existsSync(a)&&fs.statSync(a).isDirectory())names=[path.basename(a)];
    if(!names.length){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'未指定文件/文件夹'}))}
    let zipName=(names.length===1?names[0]:'download')+'.zip';
    try{
      let args=['-r','-'].concat(names);
      let zip=cp.spawn('zip',args,{cwd:a,stdio:['ignore','pipe','pipe']});
      let stderr='',done=false,headersSent=false;
      let softTimer=setTimeout(()=>{if(!done){done=true;zip.kill('SIGKILL');if(!headersSent){res.writeHead(413,{'Content-Type':'application/json'});res.end(JSON.stringify({err:'内容过大，建议分多次打包下载'}))}else{res.destroy()}}},300000);
      let hardTimer=setTimeout(()=>{if(!done){done=true;zip.kill('SIGKILL');if(!headersSent){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:'压缩超时(10分钟)'}))}else{res.destroy()}}},600000);
      zip.stderr.on('data',c=>{stderr+=c.toString();if(stderr.length>4096)stderr=stderr.slice(-2048)});
      zip.on('error',e=>{if(done)return;done=true;clearTimeout(softTimer);clearTimeout(hardTimer);if(!headersSent){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:'压缩失败: '+e.message}))}});
      zip.stdout.on('data',chunk=>{
        if(done)return;
        if(!headersSent){
          headersSent=true;
          res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="'+encodeURIComponent(zipName)+'"','Transfer-Encoding':'chunked'});
        }
        res.write(chunk);
      });
      zip.on('close',code=>{
        if(done)return;done=true;clearTimeout(softTimer);clearTimeout(hardTimer);
        if(!headersSent){
          if(code!==0){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:'压缩失败: '+(stderr.trim()||'退出码 '+code)}));return}
          res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="'+encodeURIComponent(zipName)+'"','Transfer-Encoding':'chunked'});
        }
        res.end();
      });
      req.on('close',()=>{if(!done){done=true;clearTimeout(softTimer);clearTimeout(hardTimer);zip.kill('SIGKILL')}});
    }catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:safeErr(e)}))}
    return;
  }

  function serveFile(res,filePath,mime,extraHeaders){
    let stat=fs.statSync(filePath),size=stat.size;
    if(res.socket)res.socket.setNoDelay(true);
    let range=req.headers['range'],stream;
    if(range){
      let m=range.match(/bytes=(\d+)-(\d*)/);
      if(!m){res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end()}
      let start=parseInt(m[1],10),end=m[2]?parseInt(m[2],10):size-1;
      if(start>=size||start>end){res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end()}
      if(end>=size)end=size-1;
      let chunk=end-start+1;
      let h={'Content-Range':'bytes '+start+'-'+end+'/'+size,'Accept-Ranges':'bytes','Content-Length':chunk,'Content-Type':mime};
      if(extraHeaders)for(let k in extraHeaders)h[k]=extraHeaders[k];
      res.writeHead(206,h);
      stream=fs.createReadStream(filePath,{start,end,highWaterMark:1024*1024});
    } else {
      if(res.socket)res.socket.setNoDelay(true);
      let h={'Content-Type':mime,'Content-Length':size,'Accept-Ranges':'bytes'};
      if(extraHeaders)for(let k in extraHeaders)h[k]=extraHeaders[k];
      res.writeHead(200,h);
      stream=fs.createReadStream(filePath,{highWaterMark:1024*1024});
    }
    stream.on('error',e=>{try{if(!res.headersSent)res.writeHead(500);res.end()}catch(e2){}});
    res.on('close',()=>{if(!stream.destroyed)stream.destroy()});
    return stream.pipe(res);
  }

  // User management API
  if(pn==='/api/users/add'&&uname===ADMIN){
    let b='';req.on('data',c=>{b+=c});req.on('end',()=>{try{
      let o=JSON.parse(b);if(!o.user||!o.pass){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'缺少参数'}))}
      if(o.user===ADMIN&&o.pass){USERS[ADMIN]=o.pass;saveUsers();res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:true,msg:'管理员密码已更新'}))}
      USERS[o.user]=o.pass;saveUsers();
      let ud=rootFor(o.user);if(!fs.existsSync(ud))fs.mkdirSync(ud,{recursive:true});
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}))
    }catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:safeErr(e)}))}});return
  }
  if(pn==='/api/users/del'&&uname===ADMIN){
    let b='';req.on('data',c=>{b+=c});req.on('end',()=>{try{
      let o=JSON.parse(b);if(!o.user||o.user===ADMIN){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'不能删除管理员'}))}
      if(!USERS[o.user]){res.writeHead(404,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'用户不存在'}))}
      delete USERS[o.user];saveUsers();res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}))
    }catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:safeErr(e)}))}});return
  }
  if(pn==='/api/users'&&uname===ADMIN){
    let ulist=Object.keys(USERS).map(function(u){let sz='-';try{sz=F(dirSize(rootFor(u)))}catch(e){};return{user:u,isAdmin:u===ADMIN,size:sz}});
    res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify(ulist))
  }

  // File operations API
  if(pn==='/api/ls'){let r=sr(q.path||'/'),a=sp(r,uname);if(!a||!fs.existsSync(a)){res.writeHead(404,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'不存在'}))}let pg=parseInt(q.page)||1,lm=parseInt(q.limit)||50;let d=listDir(a,r,q.sort||'name',q.order||'asc',pg,lm);res.writeHead(200,{'Content-Type':'application/json'});if(r==='/'&&uname!=='zh208522')d.files.unshift({name:'公共文件夹',isDir:true,size:'-',mtime:'',ico:'📂',mime:'',sSize:0,sTime:0});return res.end(JSON.stringify({ok:true,...d}))}
  if(pn==='/api/rename'){let b='';req.on('data',c=>{b+=c});req.on('end',()=>{try{let o=JSON.parse(b),a=sp(o.path||'/',uname);if(!a){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'无效路径'}))}let old=path.join(a,path.basename(o.old||'')),nw=path.join(a,path.basename(o.new||''));if(!old.startsWith(rootFor(uname))){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'越权'}))}if(!fs.existsSync(old)){res.writeHead(404,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'不存在'}))}if(fs.existsSync(nw)){res.writeHead(409,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'已存在'}))}fs.renameSync(old,nw);res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}))}catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:safeErr(e)}))}});return}
  if(pn==='/api/mkdir'){let b='';req.on('data',c=>{b+=c});req.on('end',()=>{try{let o=JSON.parse(b),a=sp(o.path||'/',uname);if(!a){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'无效路径'}))}let nd=path.join(a,path.basename(o.name||''));if(!nd.startsWith(rootFor(uname))){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'越权'}))}if(fs.existsSync(nd)){res.writeHead(409,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'已存在'}))}fs.mkdirSync(nd,{recursive:true});res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}))}catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:safeErr(e)}))}});return}
  if(pn==='/api/del'){let b='';req.on('data',c=>{b+=c});req.on('end',()=>{try{let o=JSON.parse(b),a=sp(o.path,uname);if(!a||!fs.existsSync(a)){res.writeHead(404,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'不存在'}))}let s=fs.statSync(a);if(s.isDirectory())fs.rmSync(a,{recursive:true});else fs.unlinkSync(a);res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}))}catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:safeErr(e)}))}});return}
  if(pn==='/api/bdel'){let b='';req.on('data',c=>{b+=c});req.on('end',()=>{try{let o=JSON.parse(b),a=sp(o.path||'/',uname);if(!a){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'无效路径'}))}let cnt=0;for(let n of o.names||[]){let f=path.join(a,path.basename(n));if(f.startsWith(rootFor(uname))&&fs.existsSync(f)){try{let s=fs.statSync(f);if(s.isDirectory())fs.rmSync(f,{recursive:true});else fs.unlinkSync(f);cnt++}catch(e){}}}res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true,count:cnt}))}catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:safeErr(e)}))}});return}
  if(pn==='/upload'&&req.method==='POST'){req.socket.setTimeout(0);parseMultipart(req,(err,parts)=>{try{if(err||!parts||!parts.length){res.writeHead(500,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:(err&&err.message)||'上传连接中断，请重试'}))}let base='/';for(let p of parts)if(p.name==='path'&&p.data)base=p.data.toString().trim()||'/';let safe=sp(base,uname);if(!safe){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'无效路径'}))}let cnt=0,diskErr=null;for(let p of parts){if(p.name==='files'&&p.filename){if(p.fdError){diskErr='磁盘写入失败: '+p.fdError;break}let d=path.dirname(p.filename),n=path.basename(p.filename),destD=safe;if(d&&d!=='.'){destD=path.join(safe,d);if(!fs.existsSync(destD))fs.mkdirSync(destD,{recursive:true})}let dest=path.join(destD,n);if(dest.startsWith(rootFor(uname))){if(p.tmpPath&&p.tmpWritten){fs.copyFileSync(p.tmpPath,dest);cnt++}else if(p.data&&p.data.length>0){fs.writeFileSync(dest,p.data);cnt++}}}}if(diskErr){res.writeHead(507,{'Content-Type':'application/json'});res.end(JSON.stringify({err:diskErr}))}else{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true,count:cnt,path:base}))}}catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:safeErr(e)}))}finally{for(let p of parts){if(p.tmpPath)try{fs.unlinkSync(p.tmpPath)}catch(e){}}}});return}
  if(pn==='/preview'){let r=sr(q.path||'/'),a=sp(r,uname);if(!a||!fs.existsSync(a)){res.writeHead(404);return res.end()}let s=fs.statSync(a);if(s.isDirectory()){res.writeHead(302,{Location:'/?path='+encodeURIComponent(r)});return res.end()}return serveFile(res,a,mime(path.extname(a).toLowerCase().slice(1)),{'Cache-Control':'private,max-age=3600'})}
  if(pn==='/dl'){let r=sr(q.path||'/'),a=sp(r,uname);if(!a||!fs.existsSync(a)){res.writeHead(404);return res.end()}let s=fs.statSync(a);if(s.isDirectory()){res.writeHead(302,{Location:'/?path='+encodeURIComponent(r)});return res.end()}return serveFile(res,a,mime(path.extname(a).toLowerCase().slice(1)),{'Content-Disposition':'attachment; filename="'+encodeURIComponent(path.basename(a))+'"','Cache-Control':'private,max-age=3600'})}
  if(pn==='/'||pn===''){
    let r=sr(q.path||'/'),a=sp(r,uname);if(!a){res.writeHead(400,{'Content-Type':'text/html;charset=utf-8'});return res.end('<h1>无效路径</h1>')}if(!fs.existsSync(a)){res.writeHead(404,{'Content-Type':'text/html;charset=utf-8'});return res.end('<h1>不存在</h1>')}
    let sk=q.sort||'name',so=q.order||'asc',pg=parseInt(q.page)||1,lm=parseInt(q.limit)||50;
    let d=listDir(a,r,sk,so,pg,lm);
    res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-cache, no-store, must-revalidate','Pragma':'no-cache','Expires':'0'});
    return res.end(mainPage(uname,r,d.files,sk,so,d.page,d.limit,d.total,d.hasMore,d.hasPrev,Object.keys(USERS)))
  }
  // Process monitoring API (admin only)
  if(pn==='/api/proc'&&uname===ADMIN){
    let mem=process.memoryUsage(),uptime=process.uptime();
    let d=Math.floor(uptime/86400),h=Math.floor((uptime%86400)/3600),m=Math.floor((uptime%3600)/60);
    let upStr=(d>0?d+'天 ':'')+(h>0?h+'时 ':'')+m+'分';
    let totalMem=require('os').totalmem(),usedPercent=(mem.rss/totalMem*100).toFixed(1);
    let conns=0;for(let[k,info]of ACTIVE)if(info.sock&&!info.sock.destroyed)conns++;
    let cpu=0;
    try{
      let pid=process.pid;
      let out=require('child_process').execSync('ps -o %cpu= -p '+pid).toString().trim();
      cpu=parseFloat(out)||0;
    }catch(e){}
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-cache'});
    return res.end(JSON.stringify({pid:process.pid,uptime:upStr,memRSS:F(mem.rss),memHeap:F(mem.heapUsed),memPercent:usedPercent,conns:conns,cpu:cpu}))
  }
  // Restart API (admin only)
  if(pn==='/api/restart'&&uname===ADMIN){
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({ok:true,msg:'重启中...3秒后刷新页面'}));
    setTimeout(()=>{process.exit(0)},500);
    return
  }
  // Active connections API (admin only)
  if(pn==='/api/ps'&&uname===ADMIN){
    let conns=[];
    for(let[k,info]of ACTIVE){
      if(info.sock&&info.sock.destroyed)continue;
      let dur=Math.floor((Date.now()-info.start)/1000);
      let durStr=dur<60?dur+'秒':dur<3600?Math.floor(dur/60)+'分'+(dur%60)+'秒':Math.floor(dur/3600)+'时'+Math.floor((dur%3600)/60)+'分';
      conns.push({client:k,duration:durStr,durSec:dur});
    }
    conns.sort((a,b)=>b.durSec-a.durSec);
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-cache'});
    return res.end(JSON.stringify(conns))
  }
  // Kill connection API (admin only)
  if(pn==='/api/kill'&&uname===ADMIN&&req.method==='POST'){
    let b='';req.on('data',c=>{b+=c});req.on('end',()=>{
      try{
        let o=JSON.parse(b),target=o.client;
        if(!target){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'未指定连接'}))}
        let info=ACTIVE.get(target);
        if(!info||!info.sock||info.sock.destroyed){res.writeHead(404,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'连接不存在或已断开'}))}
        // 不能杀自己（当前请求的socket）
        if(info.sock===req.socket){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'不能断开当前管理页面的连接，请用退出登录'}))}
        info.sock.destroy();
        res.writeHead(200,{'Content-Type':'application/json'});
        res.end(JSON.stringify({ok:true,msg:'已断开 '+target}))
      }catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:safeErr(e)}))}
    });
    return
  }
  res.writeHead(404,{'Content-Type':'application/json'});res.end(JSON.stringify({err:'Not Found'}))
  }catch(e){console.error(e);try{res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:'Server Error'}))}catch(e2){}}
});
server.timeout=120000;server.headersTimeout=70000;server.requestTimeout=0;
let t0=Date.now();try{let fs2=require('fs'),p2=require('path'),cleaned=0;for(let f of fs2.readdirSync(TMPDIR)){if(f.startsWith('cloud_')||f.startsWith('cloudzip_')){let fp=p2.join(TMPDIR,f);try{fs2.unlinkSync(fp);cleaned++}catch(e){}}}if(cleaned>0)console.log('🧹 清理旧临时文件:'+cleaned+'个 ('+(Date.now()-t0)+'ms)')}catch(e){}
server.timeout=300000;
server.keepAliveTimeout=65000;
server.headersTimeout=66000;
server.listen(PORT,'0.0.0.0',()=>{console.log('☁️ 云盘 V6A 已启动,端口:'+PORT+',管理员:'+ADMIN+',账号:'+Object.keys(USERS).join(','))})
