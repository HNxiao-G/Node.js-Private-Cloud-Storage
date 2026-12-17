#!/usr/bin/env node
// ═══════════════════════════════════════════════════════
// ☁️ FIG 云盘 V6A — Windows 兼容版
// 纯 Node.js · 零外部依赖
// ═══════════════════════════════════════════════════════
const http=require('http'),fs=require('fs'),path=require('path'),url=require('url'),crypto=require('crypto'),cp=require('child_process'),os=require('os');
const IS_WIN=process.platform==='win32';
const PORT=process.env.CLOUD_PORT||8080;
const ROOT=process.env.CLOUD_ROOT||(IS_WIN?path.join(os.homedir(),'clouddrive-data'):'/media/hn/64dcc80a-24ff-4c2a-9c8a-a4168130a266/clouddrive');
const ADMIN=process.env.CLOUD_ADMIN||'zh208522';
const ADMIN_TOKEN=process.env.CLOUD_ADMIN_TOKEN||'';  // GUI 本地管理密钥
const USERFILE=path.join(ROOT,'.users.json');
let USERS={zh208522:(process.env.CLOUD_PASS||'123456')};
try{if(fs.existsSync(USERFILE))USERS=JSON.parse(fs.readFileSync(USERFILE,'utf8'));}catch(e){}
function saveUsers(){try{fs.mkdirSync(ROOT,{recursive:true});fs.writeFileSync(USERFILE,JSON.stringify(USERS,null,2))}catch(e){}}
const SESS={},TTL=864e5,SESS_MAX=1000;
function addSession(u){let k=Object.keys(SESS);if(k.length>=SESS_MAX){k.sort((a,b)=>SESS[a].t-SESS[b].t);delete SESS[k[0]]}let t=crypto.randomBytes(24).toString('hex');SESS[t]={u,t:Date.now()};return t}
setInterval(()=>{let n=Date.now();for(let k in SESS)if(n-SESS[k].t>TTL)delete SESS[k]},9e4);

function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')}
function safeErr(e){let m={'ENOENT':'文件不存在','EACCES':'权限不足','ENOSPC':'磁盘空间不足','EEXIST':'已存在','EISDIR':'是目录','ENOTDIR':'不是目录','ENAMETOOLONG':'文件名过长'};return m[e&&e.code]||'操作失败'}
function mime(e){let m={'jpg':'image/jpeg','png':'image/png','gif':'image/gif','webp':'image/webp','mp4':'video/mp4','mp3':'audio/mpeg','pdf':'application/pdf','txt':'text/plain','zip':'application/zip'}[e];return m||'application/octet-stream'}
function F(s){if(!s)return'0B';let u=['B','KB','MB','GB','TB'],i=Math.floor(Math.log(s)/Math.log(1024));return(s/Math.pow(1024,i)).toFixed(i?1:0)+u[i]}
function I(n,d){if(d)return'📁';let e=path.extname(n).toLowerCase(),m={'jpg':'🖼️','png':'🖼️','gif':'🖼️','mp4':'🎬','mp3':'🎵','pdf':'📄','txt':'📝','zip':'📦','js':'⚡','py':'🐍','html':'🌐','css':'🎨'};return m[e]||'📄'}
function rootFor(u){return u===ADMIN?ROOT:path.join(ROOT,u)}
function sp(p,u){let b=rootFor(u||ADMIN);let raw=path.normalize('/'+(p||'/')).replace(/\\/g,'/');let pub=raw==='/公共文件夹'||raw.startsWith('/公共文件夹/');
  if(pub){let sub=raw==='/公共文件夹'?'':raw.slice('/公共文件夹'.length);let pubBase=path.join(ROOT,'公共文件夹');let resolved=path.resolve(pubBase,'.'+path.normalize(sub||'/'));if(resolved!==pubBase&&!resolved.startsWith(pubBase+path.sep))return null;return resolved}
  let resolved=path.resolve(b,'.'+raw.replace(/\//g,path.sep));if(resolved!==b&&!resolved.startsWith(b+path.sep))return null;if(!fs.existsSync(b))fs.mkdirSync(b,{recursive:true});return resolved}
// 校验 name 拼接到 base 后仍位于 base 内，防止 ../ 路径穿越
function safeJoin(base,name){let p=path.resolve(base,name);if(p!==base&&!p.startsWith(base+path.sep))return null;return p}
function sr(p){let r=('/'+(p||'/')).replace(/\\/g,'/').replace(/^(?:\.\.(\/|$))+/g,'/');if(!r.startsWith('/'))r='/'+r;return r}

function auth(req){let c=(req.headers.cookie||'').split(';').map(s=>s.trim());for(let s of c){if(s.startsWith('session=')){let t=s.slice(8);if(SESS[t]){SESS[t].t=Date.now();return SESS[t].u}}}return null}
// 本地管理密钥鉴权：仅限 loopback 请求，用于 GUI 监控
function isAdminReq(req,uname){
  if(ADMIN_TOKEN && req.socket.remoteAddress && req.socket.remoteAddress.replace(/^::ffff:/,'')==='127.0.0.1'
     && req.headers['x-admin-token']===ADMIN_TOKEN) return true;
  return uname===ADMIN;
}

const TMPDIR=os.tmpdir();
const ACTIVE=new Map();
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
  let e,emptyList={ok:true,files:[],path:rel,total:0,page:1,limit:limit||50,hasMore:false,hasPrev:false};
  try{e=fs.readdirSync(abs,{withFileTypes:true})}catch(err){return emptyList}
  let f=e.map(d=>{let n=d.name,a=path.join(abs,n),D=d.isDirectory(),sz=0,mt='';
    try{let s=fs.statSync(a);sz=s.size;mt=s.mtime.toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})}catch(e){}
    return{name:n,isDir:D,size:D?'-':F(sz),mtime:mt,ico:I(n,D),mime:D?'':mime(path.extname(n).toLowerCase().slice(1)),sSize:sz,sTime:(()=>{try{return fs.statSync(a).mtimeMs}catch(e){return 0}})()}});
  f.sort((a,b)=>{if(a.isDir!==b.isDir)return a.isDir?-1:1;let c=0;if(sort==='size')c=a.sSize-b.sSize;else if(sort==='time')c=a.sTime-b.sTime;else c=a.name.localeCompare(b.name,'zh');return order==='desc'?-c:c});
  let total=f.length,pg=page||1,lm=limit||50;if(lm<1)lm=50;
  let start=(pg-1)*lm,end=start+lm,paged=f.slice(start,end);
  return{ok:true,files:paged,path:rel,total:total,page:pg,limit:lm,hasMore:end<total,hasPrev:pg>1};
}

// ═══════ ZIP — 跨平台实现 ═══════
function createZip(files,callback){
  let zipName='cloudzip_'+Date.now()+'_'+Math.random().toString(36).slice(2)+'.zip';
  let zipPath=path.join(TMPDIR,zipName);
  if(IS_WIN){
    // 将文件路径写入临时列表文件，避免用户文件名注入到 PowerShell 命令中
    let listFile=path.join(TMPDIR,'cloudzip_list_'+Date.now()+'.txt');
    try{fs.writeFileSync(listFile,files.join('\r\n'),{encoding:'utf8'})}
    catch(e){return callback(e)}
    // 路径由我们生成（tmpdir + 时间戳），单引号转义以防万一
    let lf=listFile.replace(/'/g,"''"),zp=zipPath.replace(/'/g,"''");
    let cmd='powershell -NoProfile -Command "$ErrorActionPreference=\'Stop\';$p=Get-Content -LiteralPath \''+lf+'\';Compress-Archive -LiteralPath $p -DestinationPath \''+zp+'\' -Force"';
    cp.exec(cmd,{timeout:300000,shell:true,windowsHide:true},(err)=>{
      try{fs.unlinkSync(listFile)}catch(e){}
      if(err){try{fs.unlinkSync(zipPath)}catch(e){};return callback(err)}
      callback(null,zipPath,zipName);
    });
  }else{
    // Linux: use zip command
    let args=['-j',zipPath,...files];
    cp.execFile('zip',args,{timeout:300000},(err,stdout,stderr)=>{
      if(err){try{fs.unlinkSync(zipPath)}catch(e){};return callback(err)}
      callback(null,zipPath,zipName);
    });
  }
}

// ═══════ 磁盘信息 — 跨平台 ═══════
function _winDiskInfo(){
  let total=0,free=0;
  try{
    let out=cp.execSync('powershell -NoProfile -Command "Get-CimInstance Win32_LogicalDisk | ForEach-Object { Write-Output ($_.Size); Write-Output ($_.FreeSpace) }"',{timeout:8000,encoding:'utf8',windowsHide:true});
    let nums=out.trim().split(/\r?\n/).map(s=>parseInt(s)).filter(n=>!isNaN(n)&&n>0);
    for(let i=0;i+1<nums.length;i+=2){total+=nums[i];free+=nums[i+1]}
  }catch(e){}
  return{total,free,used:total-free};
}
function getDiskInfo(callback){
  if(IS_WIN){
    try{let d=_winDiskInfo();callback(null,{total:F(d.total),free:F(d.free),used:F(d.used),pct:d.total>0?Math.round(d.used/d.total*100):0})}catch(e){callback(null,{used:'-',free:'-',total:'-',pct:0})}
  }else{
    try{let s=fs.statfsSync(ROOT);let t=s.bsize*s.blocks,f=s.bsize*s.bfree;callback(null,{total:F(t),free:F(f),used:F(t-f),pct:Math.round((1-f/t)*100)})}catch(e){callback(null,{total:'-',free:'-',used:'-',pct:0})}
  }
}

// ═══════ 磁盘信息 — 同步版本(供页面使用) ═══════
function getDiskInfoSync(){
  if(IS_WIN){
    try{
      let d=_winDiskInfo();
      if(d.total>0)return{total:d.total,free:d.free,usedStr:F(d.used),freeStr:F(d.free),totalStr:F(d.total),pct:Math.round(d.used/d.total*100)};
    }catch(e){}
    return{total:0,free:0,usedStr:'-',freeStr:'-',totalStr:'-',pct:0};
  }
  try{let s=fs.statfsSync(ROOT);let t=s.bsize*s.blocks,f=s.bsize*s.bfree;return{total:t,free:f,usedStr:F(t-f),freeStr:F(f),totalStr:F(t),pct:Math.round((1-f/t)*100)}}catch(e){return{total:0,free:0,usedStr:'-',freeStr:'-',totalStr:'-',pct:0}}
}

// ═══════ CYBER TECH THEME V6A — CSS ═══════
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

/* ─── Responsive ─── */
@media(max-width:768px){
  .wrap{flex-direction:column;padding:12px;gap:12px}.sbar,.rbar{width:100%!important;min-width:0!important;position:static}.mn{padding:0}td,th{padding:9px 10px}.sz{display:none}.ac button{display:none}.row:hover .ac button{display:inline;opacity:1}.fp input{width:130px}.lp-card{width:90%;padding:32px 24px}.hd{padding:0 14px}
}`;

// ── HTML 模板 ──
function loginPage(err){
  return'<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate"><meta http-equiv="Pragma" content="no-cache"><meta http-equiv="Expires" content="0"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FIG云盘 · V6A</title><style>'+OCEAN_CSS+'</style></head><body class="lp-body"><div class="lp-grid"></div><div class="lp-scan"></div><div class="lp-dots"><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div></div><div class="lp-card"><div class="lp-logo"><div class="lp-icon">⬡</div><h1>FIG 云盘</h1><div class="lp-sub">[ V6A ]</div></div><form method="post" action="/login"><div class="lp-fg"><label>用户名</label><input name="user" placeholder="输入用户名" autofocus></div><div class="lp-fg"><label>密码</label><input type="password" name="password" placeholder="输入密码"></div><button type="submit" class="lp-btn ripple">登 录 系 统</button><div class="lp-err">'+(err||'')+'</div></form></div></body></html>';
}

function mainPage(uname,rel,files,sort,order,page,limit,total,hasMore,hasPrev,users){
  let isAdmin=uname===ADMIN,ulist=users||[];
  let di=getDiskInfoSync();
  let uhtml=ulist.map(function(u){
    let sz='-';try{sz=F(dirSize(rootFor(u)))}catch(e){}
    return'<div class="us-item'+(u===uname?' cur':'')+'" onclick="nav(\'/'+u+'\')"><span>▸</span><span>'+u+'</span>'+(u===ADMIN?'<span class="adm">管</span>':'')+'<span style="margin-left:auto;font-size:10px;color:var(--text3)">'+sz+'</span></div>';
  }).join('');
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
  let adminPanel='';
  if(isAdmin){
    let uListHtml=Object.keys(USERS).map(function(u){
      return'<div class="ad-user"><span>▸ '+u+'</span>'+(u===ADMIN?'<span class="adm">管</span>':'')+'<div style="margin-left:auto;display:flex;gap:3px"><button onclick="adEdit(\''+u+'\')" title="改密" style="font-size:11px;padding:3px 6px;background:rgba(255,255,255,.03);border:1px solid var(--bdr);border-radius:2px;color:var(--text2);cursor:pointer">🔑</button>'+(u!==ADMIN?'<button onclick="adDel(\''+u+'\')" title="删除用户" style="font-size:11px;padding:3px 6px;background:rgba(255,255,255,.03);border:1px solid var(--bdr);border-radius:2px;color:var(--text2);cursor:pointer">✕</button>':'')+'</div></div>';
    }).join('');
    adminPanel='<div class="rbar"><div class="sbar-t">⚙ 管理面板</div><div class="rbar-list">'+uListHtml+'</div><div class="ad-add"><input id="adNewUser" placeholder="新用户名"><input id="adNewPass" type="text" placeholder="密码"><button onclick="adAdd()" class="ripple">+ 添加用户</button></div></div>';
  }

  // 内联 JS
  let scr="var path="+JSON.stringify(rel)+",sort="+JSON.stringify(sort)+",order="+JSON.stringify(order)+",page="+(page||1)+",limit="+(limit||50)+",sel={};"+
  "function tm(m){var c=document.getElementById('toast'),t=document.createElement('div');t.className='t';t.textContent=m;c.appendChild(t);setTimeout(function(){t.classList.add('out');setTimeout(function(){t.remove()},300)},2400)}"+
  "function os(){document.getElementById('sr').classList.add('show');var i=document.getElementById('sr').querySelector('input');i.focus();i.value=''}"+
  "function cs(){document.getElementById('sr').classList.remove('show');fs('')}"+
  "function fs(q){var ql=(q||'').toLowerCase();document.querySelectorAll('.row').forEach(function(r){r.style.display=(!ql||(r.getAttribute('data-n')||'').toLowerCase().includes(ql))?'':'none'})}"+
  "function sa(v){sel={};if(v)document.querySelectorAll('.row').forEach(function(r){if(r.style.display!=='none')sel[r.getAttribute('data-n')]=1});ub()}"+
  "function ts(n,c){if(c.checked)sel[n]=1;else delete sel[n];ub()}"+
  "function ub(){var b=document.getElementById('bar'),k=Object.keys(sel);document.getElementById('bcnt').textContent=k.length;b.classList.toggle('show',k.length>0)}"+
  "function clr(){sel={};document.querySelectorAll('.cb').forEach(function(c){c.checked=false});ub()}"+
  "function bdl(){var k=Object.keys(sel);if(!k.length)return;mod('<h2>确认批量删除</h2><p>删除选中的 '+k.length+' 项？此操作不可恢复。</p><div class=\"mb\"><button class=\"bt2\" onclick=\"clm()\">取消</button><button class=\"bt3\" onclick=\"doBdl()\">确认删除</button></div>')}"+
  "function doBdl(){var k=Object.keys(sel);clm();fetch('/api/bdel',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:path,names:k})}).then(function(r){return r.json()}).then(function(d){if(d.ok){tm('✅ 已删除 '+d.count+' 项');sel={};ld()}else tm('❌ '+(d.err||'操作失败'))}).catch(function(){tm('❌ 操作失败')})}"+
  "function bzip(){var k=Object.keys(sel);if(!k.length)return;var names=k.join('\\n');location.href='/api/zip?path='+encodeURIComponent(path)+'&names='+encodeURIComponent(names);sel={};ub()}"+
  "function dlzip(n){var names=n;location.href='/api/zip?path='+encodeURIComponent(path)+'&names='+encodeURIComponent(names)}"+
  "function rn(o){mod('<h2>重命名</h2><input id=\"rni\" value=\"'+o+'\"><div class=\"mb\"><button class=\"bt2\" onclick=\"clm()\">取消</button><button class=\"bt1\" id=\"rn-btn\">确定</button></div>');setTimeout(function(){var e=document.getElementById('rni');if(e)e.select()},50);setTimeout(function(){var b=document.getElementById('rn-btn');if(b)b.onclick=function(){doRn(o)}},10)}"+
  "function doRn(o){var n=document.getElementById('rni').value.trim();if(!n||n===o){clm();return}clm();fetch('/api/rename',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:path,old:o,new:n})}).then(function(r){return r.json()}).then(function(d){if(d.ok){tm('✅ 已重命名');ld()}else tm('❌ '+(d.err||'操作失败'))}).catch(function(){tm('❌ 操作失败')})}"+
  "function dl(n,D){mod('<h2>确认删除</h2><p>删除'+(D?'文件夹':'文件')+' <b style=\"color:var(--red)\">'+n+'</b>？不可恢复。</p><div class=\"mb\"><button class=\"bt2\" onclick=\"clm()\">取消</button><button class=\"bt3\" id=\"dl-btn\">确认删除</button></div>');setTimeout(function(){var b=document.getElementById('dl-btn');if(b)b.onclick=function(){doDl(n)}},10)}"+
  "function doDl(n){clm();fetch('/api/del',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:path+'/'+n})}).then(function(r){return r.json()}).then(function(d){if(d.ok){tm('✅ 已删除');ld()}else tm('❌ '+(d.err||'操作失败'))}).catch(function(){tm('❌ 操作失败')})}"+
  "function mkd(i){var n=i.value.trim();if(!n)return;fetch('/api/mkdir',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:path,name:n})}).then(function(r){return r.json()}).then(function(d){if(d.ok){i.value='';tm('✅ 已创建文件夹 '+n);ld()}else tm('❌ '+(d.err||'操作失败'))}).catch(function(){tm('❌ 操作失败')})}"+
  "function so(k){if(sort===k)order=order==='asc'?'desc':'asc';else{sort=k;order='asc'}page=1;ld()}"+
  "function gp(p){page=p;ld()}"+
  "function ld(){fetch('/api/ls?path='+encodeURIComponent(path)+'&sort='+sort+'&order='+order+'&page='+page+'&limit='+limit).then(function(r){if(r.status===401){location.href='/login';return null}if(!r.ok)throw new Error('HTTP '+r.status);return r.json()}).then(function(d){if(!d)return;if(!d.ok){tm('❌ '+(d.err||'加载失败'));return};"+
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
    "var sr=document.getElementById('sr').querySelector('input');if(sr)fs(sr.value)}).catch(function(e){tm('❌ 加载失败：'+(e&&e.message?e.message:'网络错误'));console.error(e)})};"+
  "function nav(p){path=p;page=1;ld()}"+
  // ── 预览（lightbox） ──
  "function _previewFile(p,n){var u='/preview?path='+p;var lb=document.getElementById('lbdiv');if(!lb){lb=document.createElement('div');lb.id='lbdiv';lb.className='lb';lb.innerHTML='<button class=\"lc\" onclick=\"_closePreview()\">✕</button><div id=\"lbc\"></div>';document.body.appendChild(lb)}"+
  "var c=document.getElementById('lbc'),e=n.split('.').pop().toLowerCase();"+
  "if(/^(jpg|jpeg|png|gif|webp|svg|bmp|ico)$/i.test(e))c.innerHTML='<img src=\"'+u+'\" style=\"max-width:90vw;max-height:85vh\">';"+
  "else if(/^(mp4|webm|ogg)$/i.test(e))c.innerHTML='<video src=\"'+u+'\" controls style=\"max-width:90vw;max-height:85vh\" autoplay></video>';"+
  "else if(/^(mp3|wav|aac|flac)$/i.test(e))c.innerHTML='<div style=\"text-align:center;padding:40px;color:var(--text2)\"><div style=\"font-size:48px\">🎵</div><div style=\"margin:12px 0\">'+esc(n)+'</div><audio src=\"'+u+'\" controls autoplay></audio></div>';"+
  "else if(e==='pdf')c.innerHTML='<iframe src=\"'+u+'\" style=\"width:90vw;height:85vh;border:none;background:#fff\"></iframe>';"+
  "else if(/^(txt|md|json|js|css|html|xml|py|log|csv|yaml|yml|ini|cfg|conf|sh|bat|c|cpp|h|java|go|rs|ts|jsx|tsx)$/i.test(e)){fetch(u).then(function(r){return r.text()}).then(function(t){c.innerHTML='<pre style=\"max-width:85vw;max-height:80vh;overflow:auto;background:var(--bg2);color:var(--text);padding:20px 24px;font-size:12px;white-space:pre-wrap;word-break:break-all;border:1px solid var(--bdr);border-radius:3px;line-height:1.6;font-family:var(--font-mono)\">'+esc(t).substring(0,200000)+'</pre>'}).catch(function(){c.innerHTML='<div style=\"color:var(--text3);padding:40px\">⚠ 加载失败</div>'})}"+
  "else c.innerHTML='<div style=\"text-align:center;color:var(--text2);padding:40px\"><div style=\"font-size:48px\">📄</div><div style=\"margin:12px 0\">'+esc(n)+'</div><div style=\"color:var(--text3);font-size:11px\">不支持预览此类型</div><a href=\"/dl?path='+p+'\" style=\"margin-top:14px;display:inline-block;color:var(--green);text-decoration:underline\">⬇ 下载文件</a></div>';"+
  "lb.classList.add('show')}function _closePreview(){var lb=document.getElementById('lbdiv');if(lb)lb.classList.remove('show')}function previewFile(p,n){_previewFile(p,n)}function closePreview(){_closePreview()}function clb(){_closePreview()}"+
  "function mod(h){document.getElementById('mkc').innerHTML=h;document.getElementById('mk').classList.add('show')}"+
  "function clm(){document.getElementById('mk').classList.remove('show')}"+
  "function upx(f){if(!f||!f.length)return;var fm=new FormData();for(var j=0;j<f.length;j++)fm.append('files',f[j],f[j].webkitRelativePath||f[j].name);document.getElementById('pb').classList.add('show');var x=new XMLHttpRequest();x.open('POST','/upload?path='+encodeURIComponent(path));x.upload.onprogress=function(e){if(e.lengthComputable){document.getElementById('pbr').style.width=(e.loaded/e.total*100)+'%';document.getElementById('pbs').textContent='上传中... '+(e.loaded/1e6).toFixed(1)+'/'+(e.total/1e6).toFixed(1)+' MB'}};x.onload=function(){document.getElementById('pb').classList.remove('show');document.getElementById('pbr').style.width='0';var d=JSON.parse(x.responseText);if(d.ok){tm('✅ 上传完成，共 '+d.count+' 个文件');ld()}else tm('❌ '+(d.err||'上传失败'))};x.onerror=function(){document.getElementById('pb').classList.remove('show');tm('❌ 上传失败')};x.send(fm)}"+
  "var upq=[];function qf(f){for(var i=0;i<f.length;i++)upq.push(f[i]);document.getElementById('upfile').value='';document.getElementById('upfolder').value='';ruq()}function ruq(){var q=document.getElementById('qa');if(!upq.length){q.style.display='none';return}q.classList.add('show');for(var i=0,s=0;i<upq.length;i++)s+=upq[i].size;document.getElementById('qai').textContent='已选 '+upq.length+' 个文件 ('+(s/1e6).toFixed(1)+' MB)'}function qup(){if(!upq.length)return;upx(upq);upq=[];ruq()}function qclr(){upq=[];ruq()}"+
  "function adEdit(u){var p=prompt('修改 '+u+' 的密码：');if(!p)return;fetch('/api/admin/chpass',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user:u,pass:p})}).then(function(r){return r.json()}).then(function(d){if(d.ok){tm('✅ 密码已修改');setTimeout(function(){location.reload()},600)}else tm('❌ '+(d.err||'操作失败'))}).catch(function(){tm('❌ 操作失败')})}"+
  "function adDel(u){if(!confirm('确定删除用户 '+u+'？'))return;fetch('/api/admin/deluser',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user:u})}).then(function(r){return r.json()}).then(function(d){if(d.ok){tm('✅ 用户已删除');setTimeout(function(){location.reload()},600)}else tm('❌ '+(d.err||'操作失败'))}).catch(function(){tm('❌ 操作失败')})}"+
  "function adAdd(){var u=document.getElementById('adNewUser').value.trim(),p=document.getElementById('adNewPass').value.trim();if(!u||!p){tm('❌ 请填写用户名和密码');return}fetch('/api/admin/adduser',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user:u,pass:p})}).then(function(r){return r.json()}).then(function(d){if(d.ok){tm('✅ 已添加用户 '+u);setTimeout(function(){location.reload()},600)}else tm('❌ '+(d.err||'操作失败'))}).catch(function(){tm('❌ 操作失败')})};";

  return `<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate"><meta http-equiv="Pragma" content="no-cache"><meta http-equiv="Expires" content="0"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FIG云盘 · V6A</title><style>${OCEAN_CSS}</style></head><body>
<div class="hd"><div class="hd-logo"><div class="hd-icon">⬡</div><h1>FIG 云盘</h1></div><span class="hd-ver">V6A</span><div class="hd-sp"></div><span class="hd-user">👤 ${uname}${isAdmin?' <span class="hd-admin">管理</span>':''}</span><a href="/logout" class="hd-out">退出</a></div>
<div class="wrap">
<div class="sbar">
  <div class="sbar-t">📂 用户目录</div>
  <div class="us-item" onclick="nav('/公共文件夹')"><span>▸</span><span>🌐 公共文件夹</span></div>
  ${uhtml}
  <div class="sbar-st"><div class="st-h">💾 磁盘</div><div class="st-bar"><div class="st-fill" style="width:${di.pct}%"></div></div><div class="st-info">已用 ${di.usedStr} / ${di.totalStr}</div></div>
</div>
<div class="mn">
  <div class="tb"><div class="bc" id="bc">${bcHtml}</div><button onclick="os()" style="background:rgba(0,255,136,.06);color:var(--green);border:1px solid rgba(0,255,136,.15);border-radius:3px;padding:5px 12px;font-size:11px;cursor:pointer">🔍 搜索</button></div>
  <div class="sr" id="sr"><input placeholder="搜索当前目录..." oninput="fs(this.value)"><button onclick="cs()" style="background:none;border:none;color:var(--text3);font-size:14px;cursor:pointer">✕</button></div>
  <div class="bar" id="bar"><span>已选 <b id="bcnt">0</b> 项</span><div class="sp"></div><button onclick="bdl()">🗑 删除</button><button onclick="bzip()">📦 打包下载</button><button onclick="clr()">取消选择</button></div>
  <div class="up"><div class="ur"><label class="up-btn uf">📤 上传文件<input type="file" multiple onchange="qf(this.files)" style="display:none" id="upfile"></label><label class="up-btn ud">📂 上传文件夹<input type="file" webkitdirectory multiple onchange="qf(this.files)" style="display:none" id="upfolder"></label></div>
  <div class="qa" id="qa"><span class="qa-info" id="qai"></span><button class="qa-up" onclick="qup()">上传</button><button class="qa-cl" onclick="qclr()">取消</button></div>
  <div class="pb" id="pb"><div class="pw"><div class="pbi" id="pbr" style="width:0"></div></div><div class="ps" id="pbs"></div></div></div>
  <div class="fp"><input id="mkdi" placeholder="新建文件夹名称..." onkeydown="if(event.key==='Enter')mkd(this)"><button class="fp-btn" onclick="mkd(document.getElementById('mkdi'))">+ 创建</button></div>
  <div class="tbl"><table><thead><tr><th style="width:30px"><input type="checkbox" onchange="sa(this.checked)"></th><th class="sb" onclick="so('name')">名称 <span class="ar${sort==='name'?' ac':''}">${sort==='name'?(order==='asc'?'↑':'↓'):'↕'}</span></th><th class="sb" onclick="so('size')">大小 <span class="ar${sort==='size'?' ac':''}">${sort==='size'?(order==='asc'?'↑':'↓'):'↕'}</span></th><th class="sb" onclick="so('time')">日期 <span class="ar${sort==='time'?' ac':''}">${sort==='time'?(order==='asc'?'↑':'↓'):'↕'}</span></th><th style="width:110px">操作</th></tr></thead>${rows}</table></div>
  ${pgHtml}
</div>
${adminPanel}
</div>
<div class="mk" id="mk"><div class="mc" id="mkc"></div></div>
<div class="lb" id="lbdiv"><button class="lc" onclick="_closePreview()">✕</button><div id="lbc" style="max-width:92vw;max-height:92vh;display:flex;align-items:center;justify-content:center"></div></div>
<div class="toast" id="toast"></div>
<script>function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')}</script>
<script>${scr}</script>
</body></html>`;
}

// ═══════════════════════════════════════════════════
// HTTP Server
// ═══════════════════════════════════════════════════
const server=http.createServer((req,res)=>{
  let pn=url.parse(req.url,true).pathname,q=url.parse(req.url,true).query;
  let uname=auth(req);
  ACTIVE.set(req.socket.remoteAddress+':'+req.socket.remotePort,{sock:req.socket,start:Date.now()});
  req.on('close',()=>ACTIVE.delete(req.socket.remoteAddress+':'+req.socket.remotePort));

  function retJSON(code,data){res.writeHead(code,{'Content-Type':'application/json;charset=utf-8','Cache-Control':'no-cache'});res.end(JSON.stringify(data))}
  function retHTML(code,html){res.writeHead(code,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-cache, no-store, must-revalidate','Pragma':'no-cache','Expires':'0'});res.end(html)}

  try{
  // ── 登录 / 登出 ──
  if(pn==='/login'){
    if(req.method==='GET')return retHTML(200,loginPage(''));
    if(req.method==='POST'){let b='';req.on('data',c=>{b+=c});req.on('end',()=>{let p=new URLSearchParams(b);let u=p.get('user')||'',pw=p.get('password')||'';if(USERS[u]&&USERS[u]===pw){let t=addSession(u);res.writeHead(302,{'Set-Cookie':'session='+t+';Path=/;HttpOnly;Max-Age='+Math.floor(TTL/1000),'Location':'/'});res.end()}else retHTML(200,loginPage('用户名或密码错误'))});return}
  }
  if(pn==='/logout'){let c=req.headers.cookie||'',s=c.match(/session=([^;]+)/);if(s&&s[1])delete SESS[s[1]];res.writeHead(302,{'Location':'/login'});return res.end()}
  // 本地 loopback 监控请求（GUI 仪表盘/连接管理），无需登录
  let isLocalMon = req.socket.remoteAddress && req.socket.remoteAddress.replace(/^::ffff:/,'')==='127.0.0.1'
    && (pn==='/api/proc' || pn==='/api/ps');
  // 本地 admin token 请求（GUI 用户管理），无需登录 session
  let isLocalAdmin = isAdminReq(req,uname);
  if(!uname && !isLocalMon && !isLocalAdmin){
    // API/AJAX 请求返回 401 JSON，前端可识别并跳转登录；页面请求返回登录 HTML
    if(pn.startsWith('/api/')||pn==='/preview'||pn==='/dl'||pn==='/upload')
      return retJSON(401,{err:'未登录',login:true});
    return retHTML(200,loginPage('请登录'));
  }

  // ── WebDAV ──
  if(pn.startsWith('/dav/')){
    let rp=decodeURIComponent(pn.slice(4)),dp=sp(rp,uname);
    if(!dp)return retJSON(403,{err:'禁止访问'});
    if(req.method==='OPTIONS'){res.writeHead(200,{'Allow':'OPTIONS,PROPFIND,GET,PUT,DELETE,MKCOL','DAV':'1','Content-Length':'0'});return res.end()}
    if(req.method==='PROPFIND'){
      let depth=req.headers.depth||'1',xml='<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">';
      try{
        if(fs.existsSync(dp)){
          let s=fs.statSync(dp);xml+='<D:response><D:href>'+esc(pn)+'</D:href><D:propstat><D:prop>';
          if(s.isDirectory())xml+='<D:resourcetype><D:collection/></D:resourcetype>';
          else xml+='<D:resourcetype/><D:getcontentlength>'+s.size+'</D:getcontentlength><D:getcontenttype>'+mime(path.extname(dp).slice(1))+'</D:getcontenttype>';
          xml+='<D:getlastmodified>'+s.mtime.toISOString()+'</D:getlastmodified></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
          if(depth!=='0'&&s.isDirectory()){let e=fs.readdirSync(dp,{withFileTypes:true});for(let de of e){let cp=dp+path.sep+de.name,hp=pn.replace(/\/$/,'')+'/'+de.name;let cs=fs.statSync(cp);xml+='<D:response><D:href>'+esc(hp)+'</D:href><D:propstat><D:prop>';
            if(cs.isDirectory())xml+='<D:resourcetype><D:collection/></D:resourcetype>';
            else xml+='<D:resourcetype/><D:getcontentlength>'+cs.size+'</D:getcontentlength>';
            xml+='<D:getlastmodified>'+cs.mtime.toISOString()+'</D:getlastmodified></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>'}}
        }
      }catch(e){}
      xml+='</D:multistatus>';res.writeHead(207,{'Content-Type':'application/xml;charset=utf-8'});return res.end(xml)
    }
    if(req.method==='GET'){try{if(!fs.existsSync(dp))return retJSON(404,{err:'Not Found'});let s=fs.statSync(dp);if(s.isDirectory())return retJSON(404,{err:'Not Found'});let ext=path.extname(dp).slice(1);res.writeHead(200,{'Content-Type':mime(ext),'Content-Length':s.size});return fs.createReadStream(dp).pipe(res)}catch(e){retJSON(500,{err:safeErr(e)})}return}
    if(req.method==='PUT'){let chunks=[];req.on('data',c=>{chunks.push(c)});req.on('end',()=>{try{fs.writeFileSync(dp,Buffer.concat(chunks));retJSON(201,{ok:true})}catch(e){retJSON(500,{err:safeErr(e)})}});return}
    if(req.method==='DELETE'){try{let s=fs.statSync(dp);s.isDirectory()?fs.rmSync(dp,{recursive:true}):fs.unlinkSync(dp);retJSON(200,{ok:true})}catch(e){retJSON(500,{err:safeErr(e)})}return}
    if(req.method==='MKCOL'){try{fs.mkdirSync(dp,{recursive:true});retJSON(201,{ok:true})}catch(e){retJSON(500,{err:safeErr(e)})}return}
    return retJSON(405,{err:'Method Not Allowed'})
  }

  // ── 主页面 ──
  if(pn==='/'){
    let r=q.path||'/';if(!r.startsWith('/'))r='/'+r;
    let a=sp(r,uname);if(!a)return retJSON(403,{err:'禁止访问'});
    let sk=q.sort||'name',so=q.order||'asc',pg=parseInt(q.page)||1,lm=parseInt(q.limit)||50;
    let d=listDir(a,r,sk,so,pg,lm);
    // 空目录或不存在时自动创建
    if(d.total===0&&d.hasMore===false){try{fs.mkdirSync(a,{recursive:true})}catch(e){}}
    return retHTML(200,mainPage(uname,r,d.files,sk,so,d.page,d.limit,d.total,d.hasMore,d.hasPrev,Object.keys(USERS)));
  }

  // ── API: 文件列表 ──
  if(pn==='/api/ls'){
    let r=q.path||'/';if(!r.startsWith('/'))r='/'+r;
    let a=sp(r,uname);if(!a)return retJSON(403,{err:'禁止访问'});
    let sk=q.sort||'name',so=q.order||'asc',pg=parseInt(q.page)||1,lm=parseInt(q.limit)||50;
    // 自动创建不存在的目录
    if(!fs.existsSync(a))try{fs.mkdirSync(a,{recursive:true})}catch(e){}
    return retJSON(200,listDir(a,r,sk,so,pg,lm));
  }

  // ── API: 下载 ──
  if(pn==='/dl'){
    let r=q.path||'/';let a=sp(r,uname);if(!a)return retJSON(403,{err:'禁止访问'});
    try{let s=fs.statSync(a);if(s.isDirectory())return retJSON(400,{err:'不能直接下载文件夹'});
      let ext=path.extname(a).slice(1);res.writeHead(200,{'Content-Type':mime(ext),'Content-Length':s.size,'Content-Disposition':'attachment; filename="'+encodeURIComponent(path.basename(a))+'"'});return fs.createReadStream(a).pipe(res)}catch(e){retJSON(404,{err:safeErr(e)})}return
  }

  // ── API: 预览 ──
  if(pn==='/preview'){
    let r=q.path||'/';let a=sp(r,uname);if(!a)return retJSON(403,{err:'禁止访问'});
    try{let s=fs.statSync(a);if(s.isDirectory())return retJSON(400,{err:'不能预览文件夹'});
      let ext=path.extname(a).slice(1),ct=mime(ext),total=s.size;
      let range=req.headers['range'];
      if(range){
        let m=range.match(/bytes=(\d*)-(\d*)/),start=m[1]?parseInt(m[1]):0,end=m[2]?parseInt(m[2]):total-1;
        if(start>=total||end>=total){res.writeHead(416,{'Content-Range':'bytes */'+total});return res.end()}
        res.writeHead(206,{'Content-Type':ct,'Content-Length':end-start+1,'Content-Range':'bytes '+start+'-'+end+'/'+total,'Accept-Ranges':'bytes','Content-Disposition':'inline'});
        fs.createReadStream(a,{start:start,end:end}).pipe(res)
      }else{
        res.writeHead(200,{'Content-Type':ct,'Content-Length':total,'Accept-Ranges':'bytes','Content-Disposition':'inline'});
        fs.createReadStream(a).pipe(res)
      }
    }catch(e){retJSON(404,{err:safeErr(e)})}return
  }

  // ── API: 上传 ──
  if(pn==='/upload'&&req.method==='POST'){
    parseMultipart(req,(err,parts)=>{
      if(err)return retJSON(500,{err:err.message});
      let upPath=q.path||req.headers['x-path']||'/',a=sp(upPath,uname);
      if(!a)return retJSON(403,{err:'禁止访问'});
      let count=0,errors=[];
      let dropTmp=p=>{if(p&&p.tmpPath)try{fs.unlinkSync(p.tmpPath)}catch(e){}};
      for(let p of parts){
        if(!p.filename||p.name==='path'){dropTmp(p);continue}
        let fn=p.filename,rel='';
        // 支持文件夹上传（保留相对路径），同时把反斜杠统一处理
        if(fn.includes('/')||fn.includes('\\')){let n=fn.replace(/\\/g,'/');rel=path.dirname(n);fn=path.basename(n)}
        // 仅保留末段文件名，防止 .. 逃逸；过滤非法字符
        fn=fn.split('/').pop().replace(/[<>:"|?*\x00-\x1f]/g,'_').trim();
        if(!fn||fn==='.'||fn==='..'){dropTmp(p);continue}
        try{
          let td=a;
          if(rel){td=safeJoin(a,rel);if(!td){dropTmp(p);continue}fs.mkdirSync(td,{recursive:true})}
          let dp=safeJoin(td,fn);if(!dp){dropTmp(p);continue}
          if(p.tmpPath&&p.tmpWritten){
            try{fs.renameSync(p.tmpPath,dp)}
            catch(e){if(e.code==='EXDEV'){fs.copyFileSync(p.tmpPath,dp);fs.unlinkSync(p.tmpPath)}else throw e}
            count++
          }
          else if(p.data){fs.writeFileSync(dp,p.data);count++}
        }catch(e){errors.push(fn+': '+e.message);dropTmp(p)}
      }
      retJSON(200,{ok:true,count:count,errors:errors.length>0?errors:undefined})
    });return
  }

  // ── API: 新建文件夹 ──
  if(pn==='/api/mkdir'&&req.method==='POST'){let b='';req.on('data',c=>{b+=c});req.on('end',()=>{try{let o=JSON.parse(b);let a=sp(o.path||'/',uname);if(!a)return retJSON(403,{err:'禁止访问'});let dp=safeJoin(a,o.name);if(!dp)return retJSON(403,{err:'禁止访问'});fs.mkdirSync(dp,{recursive:true});retJSON(200,{ok:true})}catch(e){retJSON(500,{err:safeErr(e)})}});return}

  // ── API: 删除 ──
  if(pn==='/api/del'&&req.method==='POST'){let b='';req.on('data',c=>{b+=c});req.on('end',()=>{try{let o=JSON.parse(b);let a=sp(o.path,uname);if(!a)return retJSON(403,{err:'禁止访问'});if(!fs.existsSync(a))return retJSON(404,{err:'文件不存在'});let s=fs.statSync(a);s.isDirectory()?fs.rmSync(a,{recursive:true}):fs.unlinkSync(a);retJSON(200,{ok:true})}catch(e){retJSON(500,{err:safeErr(e)})}});return}

  // ── API: 批量删除 ──
  if(pn==='/api/bdel'&&req.method==='POST'){let b='';req.on('data',c=>{b+=c});req.on('end',()=>{try{let o=JSON.parse(b),a=sp(o.path||'/',uname);if(!a)return retJSON(403,{err:'禁止访问'});let cnt=0;for(let n of o.names||[]){try{let fp=safeJoin(a,n);if(!fp)continue;if(fs.existsSync(fp)){let s=fs.statSync(fp);s.isDirectory()?fs.rmSync(fp,{recursive:true}):fs.unlinkSync(fp);cnt++}}catch(e){}}retJSON(200,{ok:true,count:cnt})}catch(e){retJSON(500,{err:safeErr(e)})}});return}

  // ── API: 重命名 ──
  if(pn==='/api/rename'&&req.method==='POST'){let b='';req.on('data',c=>{b+=c});req.on('end',()=>{try{let o=JSON.parse(b),a=sp(o.path||'/',uname);if(!a)return retJSON(403,{err:'禁止访问'});let src=safeJoin(a,o.old),dst=safeJoin(a,o.new);if(!src||!dst)return retJSON(403,{err:'禁止访问'});fs.renameSync(src,dst);retJSON(200,{ok:true})}catch(e){retJSON(500,{err:safeErr(e)})}});return}

  // ── API: ZIP 打包下载 ──
  if(pn==='/api/zip'){
    let r=q.path||'/',a=sp(r,uname);
    if(!a)return retJSON(403,{err:'禁止访问'});
    let names=(q.names||'').split('\n').map(s=>s.trim()).filter(Boolean),files=[];
    for(let n of names){let fp=safeJoin(a,n);if(fp&&fs.existsSync(fp))files.push(fp)}
    if(!files.length)return retJSON(400,{err:'没有有效文件'});
    createZip(files,(err,zipPath,zipName)=>{
      if(err)return retJSON(500,{err:'打包失败: '+err.message});
      res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="cloud_'+Date.now()+'.zip"','Content-Length':fs.statSync(zipPath).size});
      let rs=fs.createReadStream(zipPath),cleaned=false;
      let cleanup=()=>{if(cleaned)return;cleaned=true;try{fs.unlinkSync(zipPath)}catch(e){}};
      rs.on('end',cleanup);res.on('close',cleanup);
      rs.pipe(res);
    });return
  }

  // ── API: 管理员—改密 ──
  if(pn==='/api/admin/chpass'&&req.method==='POST'){
    if(uname!==ADMIN&&!isAdminReq(req,uname))return retJSON(403,{err:'仅管理员可操作'});
    let b='';req.on('data',c=>{b+=c});req.on('end',()=>{try{let o=JSON.parse(b);if(!o.user||!o.pass)return retJSON(400,{err:'缺少参数'});USERS[o.user]=o.pass;saveUsers();retJSON(200,{ok:true})}catch(e){retJSON(500,{err:safeErr(e)})}});return
  }

  // ── API: 管理员—添加用户 ──
  if(pn==='/api/admin/adduser'&&req.method==='POST'){
    if(uname!==ADMIN&&!isAdminReq(req,uname))return retJSON(403,{err:'仅管理员可操作'});
    let b='';req.on('data',c=>{b+=c});req.on('end',()=>{try{let o=JSON.parse(b);if(!o.user||!o.pass)return retJSON(400,{err:'缺少参数'});if(USERS[o.user])return retJSON(400,{err:'用户已存在'});USERS[o.user]=o.pass;saveUsers();let ud=path.join(ROOT,o.user);if(!fs.existsSync(ud))fs.mkdirSync(ud,{recursive:true});retJSON(200,{ok:true})}catch(e){retJSON(500,{err:safeErr(e)})}});return
  }

  // ── API: 管理员—删除用户 ──
  if(pn==='/api/admin/deluser'&&req.method==='POST'){
    if(uname!==ADMIN&&!isAdminReq(req,uname))return retJSON(403,{err:'仅管理员可操作'});
    let b='';req.on('data',c=>{b+=c});req.on('end',()=>{try{let o=JSON.parse(b);if(!o.user||o.user===ADMIN)return retJSON(400,{err:'不能删除管理员'});delete USERS[o.user];saveUsers();retJSON(200,{ok:true})}catch(e){retJSON(500,{err:safeErr(e)})}});return
  }

  // ── API: 进程状态（管理员） ──
  // ── API: 服务器进程信息（管理员 或 本地 GUI） ──
  if(pn==='/api/proc'&&(uname===ADMIN||isLocalMon)){
    let mem=process.memoryUsage(),uptime=process.uptime();
    let d=Math.floor(uptime/86400),h=Math.floor((uptime%86400)/3600),m=Math.floor((uptime%3600)/60);
    let upStr=(d>0?d+'天 ':'')+(h>0?h+'时 ':'')+m+'分';
    let totalMem=os.totalmem(),usedPercent=(mem.rss/totalMem*100).toFixed(1);
    let conns=0;for(let[k,info]of ACTIVE)if(info.sock&&!info.sock.destroyed)conns++;
    return retJSON(200,{pid:process.pid,uptime:upStr,memRSS:F(mem.rss),memHeap:F(mem.heapUsed),memPercent:usedPercent,conns:conns})
  }

  // ── API: 连接列表（管理员 或 本地 GUI） ──
  if(pn==='/api/ps'&&(uname===ADMIN||isLocalMon)){
    let list=[];
    let now=Date.now();
    for(let[k,info]of ACTIVE){
      if(info.sock&&!info.sock.destroyed){
        let secs=Math.floor((now-info.start)/1000);
        let dur = secs>=3600 ? Math.floor(secs/3600)+'时'+Math.floor((secs%3600)/60)+'分'
                : secs>=60   ? Math.floor(secs/60)+'分'+(secs%60)+'秒'
                : secs+'秒';
        list.push({client:k,duration:dur});
      }
    }
    return retJSON(200,list)
  }

  // ── API: 重启（管理员） ──
  if(pn==='/api/restart'&&uname===ADMIN){
    retJSON(200,{ok:true,msg:'重启中...'});
    setTimeout(()=>{process.exit(0)},500);return
  }

  // ── 404 ──
  retJSON(404,{err:'Not Found'})
  }catch(e){console.error(e);try{retJSON(500,{err:'Server Error'})}catch(e2){}}
});

// ── 定时清理临时文件 ──
let t0=Date.now();try{let cleaned=0;for(let f of fs.readdirSync(TMPDIR)){if(f.startsWith('cloud_')||f.startsWith('cloudzip_')){let fp=path.join(TMPDIR,f);try{fs.unlinkSync(fp);cleaned++}catch(e){}}}if(cleaned>0)console.log('🧹 清理旧临时文件:'+cleaned+'个 ('+(Date.now()-t0)+'ms)')}catch(e){}

server.timeout=300000;
server.keepAliveTimeout=65000;
server.headersTimeout=66000;
server.listen(PORT,'0.0.0.0',()=>{
  console.log('☁️ FIG云盘 V6A (Win) 已启动');
  console.log('  端口: '+PORT);
  console.log('  管理员: '+ADMIN);
  console.log('  用户: '+Object.keys(USERS).join(', '));
  console.log('  数据目录: '+ROOT);
});
