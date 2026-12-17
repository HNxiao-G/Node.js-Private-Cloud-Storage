#!/usr/bin/env node
const http=require('http'),fs=require('fs'),path=require('path'),cp=require('child_process'),os=require('os'),url=require('url');
const PORT=9090, ROOT='/media/hn/64dcc80a-24ff-4c2a-9c8a-a4168130a266/clouddrive';
const USERFILE=path.join(ROOT,'.users.json');
let USERS={zh208522:'123456',wcz:'12345678'};
try{if(fs.existsSync(USERFILE))USERS=JSON.parse(fs.readFileSync(USERFILE,'utf8'))}catch(e){}
function saveUsers(){try{fs.writeFileSync(USERFILE,JSON.stringify(USERS,null,2))}catch(e){}}
function F(s){if(!s)return'0B';let u=['B','KB','MB','GB','TB'],i=Math.floor(Math.log(s)/Math.log(1024));return(s/Math.pow(1024,i)).toFixed(i?1:0)+u[i]}

function dirSize(dir){let s=0;try{let e=fs.readdirSync(dir,{withFileTypes:true});for(let d of e){let p=path.join(dir,d.name);if(d.isDirectory())s+=dirSize(p);else try{s+=fs.statSync(p).size}catch(e){}}}catch(e){}return s}

const CSS=`*{margin:0;padding:0;box-sizing:border-box}
@import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&display=swap');
:root{--bg0:#07080c;--bg1:#0c0d15;--bg2:#11131f;--card:rgba(12,14,24,.92);--card2:rgba(16,18,30,.94);--card-h:rgba(20,22,38,.96);--green:#00ff88;--green2:#33ff9f;--green-dim:rgba(0,255,136,.15);--green-g:linear-gradient(135deg,#00cc6a,#00ff88);--cyan:#00e5ff;--cyan-g:linear-gradient(135deg,#00b8d4,#00e5ff);--amber:#ffaa00;--red:#ff4466;--red-g:linear-gradient(135deg,#ff4466,#ff6688);--text:#e0e0e0;--text2:#999;--text3:#555;--bdr:rgba(0,255,136,.08);--bdr2:rgba(0,255,136,.12);--r:3px;--rr:6px;--glow:0 0 30px rgba(0,255,136,.03);--font-base:'JetBrains Mono',monospace;--font-mono:'JetBrains Mono',monospace}
body{background:var(--bg0);color:var(--text);font-family:var(--font-base);font-size:13px;line-height:1.6;min-height:100vh}
::selection{background:rgba(0,255,136,.2);color:#fff}
::-webkit-scrollbar{width:4px}::-webkit-scrollbar-track{background:transparent}::-webkit-scrollbar-thumb{background:rgba(0,255,136,.12);border-radius:0}::-webkit-scrollbar-thumb:hover{background:rgba(0,255,136,.25)}

.hd{position:sticky;top:0;z-index:100;background:rgba(10,11,20,.92);backdrop-filter:blur(16px);border-bottom:1px solid var(--bdr);padding:0 28px;display:flex;align-items:center;gap:14px;height:54px}
.hd-l{display:flex;align-items:center;gap:10px}.hd-l .hi{width:30px;height:30px;background:var(--green-g);border-radius:3px;display:flex;align-items:center;justify-content:center;font-size:16px;box-shadow:0 0 16px rgba(0,255,136,.12)}.hd-l h1{font-size:14px;font-weight:700;letter-spacing:2px;color:var(--green);font-family:var(--font-mono)}
.hd-ver{background:rgba(0,255,136,.1);color:var(--green);font-size:9px;padding:2px 7px;border-radius:2px;font-weight:700;letter-spacing:1px;border:1px solid rgba(0,255,136,.15);font-family:var(--font-mono)}
.hd-sp{flex:1}.hd-time{color:var(--text3);font-size:11px;font-family:var(--font-mono)}

.wrap{max-width:1400px;margin:0 auto;padding:20px 28px;display:grid;grid-template-columns:1fr 1fr;gap:20px}
@media(max-width:900px){.wrap{grid-template-columns:1fr}.hd{padding:0 14px}}
.card{background:var(--card);backdrop-filter:blur(12px);border-radius:var(--rr);padding:20px;border:1px solid var(--bdr);box-shadow:var(--glow)}
.card.full{grid-column:1/-1}
.card-title{font-size:10px;color:var(--green);letter-spacing:2px;text-transform:uppercase;font-weight:700;margin-bottom:16px;padding-bottom:10px;border-bottom:1px solid var(--bdr);display:flex;align-items:center;gap:8px}
.card-title .ct-icon{font-size:14px}

.stat-row{display:flex;justify-content:space-between;align-items:center;padding:6px 0;font-size:11px}
.stat-row .sl{color:var(--text3);font-family:var(--font-mono);font-size:10px}
.stat-row .sv{font-family:var(--font-mono);font-weight:600;font-size:11px}
.stat-row .sv.g{color:var(--green)}.stat-row .sv.y{color:var(--amber)}.stat-row .sv.r{color:var(--red)}.stat-row .sv.c{color:var(--cyan)}
.bar{height:3px;background:var(--bdr);border-radius:1px;margin:4px 0 10px;overflow:hidden}
.bar .bf{height:100%;border-radius:1px;transition:width .5s}
.bar .bf.g{background:var(--green-g)}.bar .bf.c{background:var(--cyan-g)}.bar .bf.y{background:linear-gradient(90deg,#ff9800,#ffc107)}.bar .bf.r{background:linear-gradient(90deg,#f44336,#ff5722)}

.tbl{width:100%;border-collapse:collapse;font-size:11px}
.tbl th{background:rgba(0,0,0,.2);padding:8px 12px;text-align:left;font-size:9px;color:var(--text3);font-weight:700;border-bottom:1px solid var(--bdr);letter-spacing:1px;text-transform:uppercase}
.tbl td{padding:8px 12px;border-bottom:1px solid rgba(0,255,136,.03);font-family:var(--font-mono);font-size:10px}
.tbl tr:hover{background:rgba(0,255,136,.02)}
.tbl .kill-btn{background:none;border:none;color:var(--text3);cursor:pointer;font-size:12px;padding:2px 6px;border-radius:2px;transition:all .15s}
.tbl .kill-btn:hover{color:var(--red);background:rgba(255,68,102,.08)}

.fs-list{display:flex;flex-direction:column;gap:14px}
.fs-item{display:flex;align-items:center;gap:12px}
.fs-icon{font-size:20px;width:36px;text-align:center;flex-shrink:0}
.fs-info{flex:1;min-width:0}.fs-info .fsn{font-size:12px;font-weight:600;margin-bottom:2px}.fs-info .fsd{font-size:10px;color:var(--text3)}
.fs-bar{height:4px;background:var(--bdr);border-radius:2px;margin-top:4px;overflow:hidden}.fs-bar .fsf{height:100%;border-radius:2px;transition:width .5s}
.fs-pct{font-size:11px;font-weight:700;font-family:var(--font-mono);text-align:right;width:50px;flex-shrink:0}

.btn{padding:8px 16px;border-radius:var(--r);font-size:11px;font-weight:600;letter-spacing:.5px;cursor:pointer;transition:all .2s;font-family:var(--font-mono);border:none}
.btn.g{background:var(--green-g);color:#07080c}.btn.g:hover{box-shadow:0 0 18px rgba(0,255,136,.2);transform:translateY(-1px)}
.btn.c{background:rgba(0,229,255,.08);color:var(--cyan);border:1px solid rgba(0,229,255,.15)}.btn.c:hover{background:rgba(0,229,255,.15);box-shadow:0 0 16px rgba(0,229,255,.1)}
.btn.r{background:rgba(255,68,102,.08);color:var(--red);border:1px solid rgba(255,68,102,.15)}.btn.r:hover{background:rgba(255,68,102,.15);box-shadow:0 0 16px rgba(255,68,102,.1)}

.usr-row{display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:3px;font-size:11px;margin-bottom:2px;color:var(--text2);border-left:2px solid transparent;transition:all .15s}
.usr-row:hover{background:rgba(0,255,136,.03);border-left-color:rgba(0,255,136,.3)}.usr-row .adm-tag{background:var(--green);color:#07080c;font-size:8px;padding:1px 5px;border-radius:2px;font-weight:700}.usr-row .sp{flex:1}
.usr-row .usr-btn{background:none;border:none;font-size:12px;padding:2px 6px;border-radius:2px;color:var(--text3);cursor:pointer;transition:all .15s}
.usr-row .usr-btn:hover{color:var(--red);background:rgba(255,68,102,.08)}
.add-user{margin-top:14px;padding-top:12px;border-top:1px solid var(--bdr);display:flex;gap:8px}
.add-user input{flex:1;padding:8px 10px;background:rgba(0,0,0,.3);border:1px solid var(--bdr);border-radius:var(--r);font-size:11px;color:var(--text);font-family:var(--font-mono);transition:all .2s}
.add-user input:focus{border-color:var(--green);box-shadow:0 0 0 3px rgba(0,255,136,.05);outline:none}
.add-user input::placeholder{color:var(--text3)}

/* Process stats */
.ps-row{display:flex;justify-content:space-between;align-items:center;padding:5px 0;font-size:10px;color:var(--text2)}
.ps-row .psl{color:var(--text3);font-family:var(--font-mono);font-size:9px}
.ps-row .psv{font-family:var(--font-mono);font-weight:600;font-size:10px}
.ps-row .psv.g{color:var(--green)}.ps-row .psv.y{color:var(--amber)}.ps-row .psv.r{color:var(--red)}
.ps-bar{height:3px;background:var(--bdr);border-radius:1px;margin:4px 0 10px;overflow:hidden}
.ps-bar .psf{height:100%;border-radius:1px;transition:width .5s;background:var(--green-g)}
.ps-bar .psf.warn{background:linear-gradient(90deg,#ff9800,#ffc107)}
.ps-bar .psf.danger{background:linear-gradient(90deg,#f44336,#ff5722)}
.ps-refresh{font-size:9px;color:var(--text3);text-align:center;margin-top:8px;font-family:var(--font-mono);opacity:.5}
.pslist-toggle{width:100%;margin-top:10px;padding:8px;background:rgba(0,0,0,.2);border:1px solid var(--bdr);border-radius:var(--r);font-size:10px;color:var(--text3);cursor:pointer;text-align:center;letter-spacing:1px;transition:all .2s;font-family:var(--font-mono)}
.pslist-toggle:hover{background:rgba(0,255,136,.04);color:var(--green);border-color:rgba(0,255,136,.15)}
.pslist{display:none;margin-top:6px;max-height:280px;overflow-y:auto;background:rgba(0,0,0,.15);border:1px solid var(--bdr);border-radius:var(--r)}
.pslist.show{display:block;animation:fadeUp .2s ease}
@keyframes fadeUp{from{opacity:0;transform:translateY(4px)}}
.pslist .psrow{display:flex;align-items:center;gap:8px;padding:5px 8px;font-size:10px;border-bottom:1px solid rgba(0,255,136,.03);color:var(--text2);font-family:var(--font-mono)}
.pslist .psrow:hover{background:rgba(0,255,136,.03)}
.pslist .psrow .psaddr{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.pslist .psrow .psdur{width:64px;text-align:right;color:var(--text3);flex-shrink:0}
.pslist .psrow .pskill{width:20px;text-align:center;cursor:pointer;color:var(--text3);font-size:11px;flex-shrink:0;transition:all .15s;background:none;border:none}
.pslist .psrow .pskill:hover{color:var(--red);transform:scale(1.3)}
.pslist::-webkit-scrollbar{width:3px}
.pslist::-webkit-scrollbar-thumb{background:rgba(0,255,136,.08)}

.toast{position:fixed;bottom:24px;right:24px;z-index:400;display:flex;flex-direction:column;gap:6px;pointer-events:none}
.toast .t{background:var(--card2);color:var(--text);padding:12px 20px;border-radius:var(--r);font-size:12px;box-shadow:0 8px 24px rgba(0,0,0,.6);border:1px solid var(--bdr2);animation:tIn .3s cubic-bezier(.22,1,.36,1);font-weight:500;border-left:3px solid var(--green);pointer-events:auto}
.toast .t.out{animation:tOut .25s forwards}
@keyframes tIn{from{opacity:0;transform:translateX(20px) scale(.95)}to{opacity:1;transform:translateX(0) scale(1)}}
@keyframes tOut{from{opacity:1;transform:translateX(0) scale(1)}to{opacity:0;transform:translateX(20px) scale(.95)}}

.grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
@media(max-width:900px){.grid2{grid-template-columns:1fr}}

.pie-wrap{display:flex;align-items:center;gap:20px}
.pie-svg{flex-shrink:0}
.pie-legend{flex:1;font-size:10px}
.pie-legend .pl-item{display:flex;align-items:center;gap:6px;padding:3px 0}
.pie-legend .pl-dot{width:8px;height:8px;border-radius:2px;flex-shrink:0}
.pie-legend .pl-name{flex:1;color:var(--text2)}.pie-legend .pl-size{color:var(--text3);font-family:var(--font-mono)}.pie-legend .pl-pct{color:var(--green);font-family:var(--font-mono);width:36px;text-align:right}`;

function page(){
  let host=os.hostname(),ver='V1.0';
  return `<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>🖥️ ${host} · 管理面板</title><style>${CSS}</style></head><body>
<div class="hd"><div class="hd-l"><div class="hi">⬡</div><h1>${host}</h1></div><span class="hd-ver">${ver}</span><span class="hd-time" id="clock"></span></div>
<div class="wrap">

<div class="card" id="sysCard"><div class="card-title"><span class="ct-icon">📊</span> 系统概览</div><div id="sysInfo">加载中...</div></div>

<div class="card" id="memCard"><div class="card-title"><span class="ct-icon">🧠</span> 内存 & 负载</div><div id="memInfo">加载中...</div></div>

<div class="card full" id="diskCard"><div class="card-title"><span class="ct-icon">💾</span> 存储空间</div><div id="diskInfo">加载中...</div></div>

<div class="card full" id="procCard"><div class="card-title"><span class="ct-icon">⚡</span> 云盘进程</div><div id="procStats"><div class="ps-row"><span class="psl">PID</span><span class="psv g" id="psPid">-</span></div><div class="ps-row"><span class="psl">运行时间</span><span class="psv" id="psUp">-</span></div><div class="ps-row"><span class="psl">内存占用</span><span class="psv" id="psMem">-</span></div><div class="ps-bar"><div class="psf" id="psMemBar" style="width:0%"></div></div><div class="ps-row"><span class="psl">活跃连接</span><span class="psv g" id="psConn">-</span></div><div class="ps-row"><span class="psl">CPU</span><span class="psv" id="psCpu">-</span></div><div class="ps-refresh" id="psRefresh">⏳ 刷新中...</div></div><button class="pslist-toggle" id="pslistToggle" onclick="psToggle()">📡 活跃传输 ▾</button><div class="pslist" id="pslist"><div style="padding:12px;text-align:center;color:var(--text3);font-size:10px">加载中...</div></div></div>

<div class="card full" id="userCard"><div class="card-title"><span class="ct-icon">👥</span> 账号管理 <span style="font-weight:400;font-size:9px;color:var(--text3)">(云盘用户)</span></div><div id="userInfo">加载中...</div></div>

<div class="card full"><div class="card-title"><span class="ct-icon">⚡</span> 服务控制</div>
<div style="display:flex;gap:10px;flex-wrap:wrap">
<button class="btn c" onclick="srvRestart('clouddrive')">🔄 重启云盘</button>
<button class="btn c" onclick="srvStatus('clouddrive')">📋 云盘状态</button>
<button class="btn r" onclick="if(confirm('确定重启服务器？所有连接将断开。'))srvRestart('openclaw-gateway')">⚠ 重启 OpenClaw</button>
</div>
<div id="srvLog" style="margin-top:12px;font-size:10px;color:var(--text3);max-height:120px;overflow-y:auto;font-family:var(--font-mono)"></div>
</div>

</div>
<div class="toast" id="toast"></div>
<script>
function tm(m){var c=document.getElementById('toast'),t=document.createElement('div');t.className='t';t.textContent=m;c.appendChild(t);setTimeout(function(){t.classList.add('out');setTimeout(function(){t.remove()},300)},2400)}
function $(id){return document.getElementById(id)}
function clr(c,val){if(val<50)return'g';if(val<80)return'y';return'r'}

function F(s){if(!s||s===0)return'0B';var u=['B','KB','MB','GB','TB'],i=Math.floor(Math.log(s)/Math.log(1024));return(s/Math.pow(1024,i)).toFixed(i?1:0)+' '+u[i]}

// Clock
function tick(){var d=new Date();$('clock').textContent=d.toLocaleString('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short'})}
setInterval(tick,1000);tick();

// System
function loadSys(){fetch('/api/sys').then(r=>r.json()).then(d=>{
  var h='<div class="stat-row"><span class="sl">系统</span><span class="sv g">'+d.os+'</span></div>';
  h+='<div class="stat-row"><span class="sl">内核</span><span class="sv">'+d.kernel+'</span></div>';
  h+='<div class="stat-row"><span class="sl">运行时间</span><span class="sv g">'+d.uptime+'</span></div>';
  h+='<div class="stat-row"><span class="sl">CPU型号</span><span class="sv" style="font-size:9px">'+d.cpuModel+'</span></div>';
  h+='<div class="stat-row"><span class="sl">CPU核心</span><span class="sv">'+d.cpuCores+' 核</span></div>';
  h+='<div class="stat-row"><span class="sl">CPU使用</span><span class="sv '+clr(d.cpuUsed)+'">'+d.cpuUsed+'%</span></div>';
  h+='<div class="bar"><div class="bf '+clr(d.cpuUsed)+'" style="width:'+d.cpuUsed+'%"></div></div>';
  h+='<div class="stat-row"><span class="sl">Node版本</span><span class="sv">'+d.nodeVer+'</span></div>';
  h+='<div class="stat-row"><span class="sl">进程PID</span><span class="sv g">'+d.pid+'</span></div>';
  $('sysInfo').innerHTML=h}).catch(function(){$('sysInfo').textContent='加载失败'})}

function loadMem(){fetch('/api/mem').then(r=>r.json()).then(d=>{
  var mp=d.memUsed/d.memTotal*100;
  var h='<div class="stat-row"><span class="sl">总内存</span><span class="sv">'+F(d.memTotal)+'</span></div>';
  h+='<div class="stat-row"><span class="sl">已用</span><span class="sv '+clr(mp)+'">'+F(d.memUsed)+' ('+mp.toFixed(1)+'%)</span></div>';
  h+='<div class="stat-row"><span class="sl">可用</span><span class="sv g">'+F(d.memAvail)+'</span></div>';
  h+='<div class="bar"><div class="bf '+clr(mp)+'" style="width:'+mp+'%"></div></div>';
  h+='<div class="stat-row"><span class="sl">交换</span><span class="sv">'+F(d.swapUsed)+' / '+F(d.swapTotal)+'</span></div>';
  h+='<div class="stat-row"><span class="sl">负载</span><span class="sv '+clr(d.load1*100)+'">'+d.load1.toFixed(2)+' / '+d.load5.toFixed(2)+' / '+d.load15.toFixed(2)+'</span></div>';
  $('memInfo').innerHTML=h}).catch(function(){$('memInfo').textContent='加载失败'})}

function loadDisk(){fetch('/api/disk').then(r=>r.json()).then(d=>{
  var h='<div class="fs-list">';
  for(var i=0;i<d.fs.length;i++){
    var f=d.fs[i],pct=f.used/f.total*100,cl=clr(pct);
    h+='<div class="fs-item"><div class="fs-icon">💿</div><div class="fs-info"><div class="fsn">'+f.mount+' <span style="font-size:9px;color:var(--text3)">'+f.dev+'</span></div><div class="fsd">'+F(f.used)+' / '+F(f.total)+'</div><div class="fs-bar"><div class="fsf '+cl+'" style="width:'+pct+'%"></div></div></div><div class="fs-pct '+cl+'">'+pct.toFixed(1)+'%</div></div>';
  }
  h+='</div>';
  if(d.users&&d.users.length){
    h+='<div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--bdr)"><div style="font-size:10px;color:var(--green);letter-spacing:1px;margin-bottom:12px;font-weight:600">📂 用户目录占用</div>';
    h+=pieChart(d.users);
    h+='</div>';
  }
  $('diskInfo').innerHTML=h}).catch(function(){$('diskInfo').textContent='加载失败'})}

function pieChart(users){
  var colors=['#00ff88','#00e5ff','#ffaa00','#ff4466','#ab47bc','#42a5f5','#66bb6a','#ff7043','#78909c','#8d6e63'];
  var total=0;for(var i=0;i<users.length;i++)total+=users[i].size;
  var cx=70,cy=70,r=60,sw=0,paths='',legend='';
  for(var i=0;i<users.length;i++){
    if(users[i].size===0)continue;
    var a=users[i].size/total*Math.PI*2,la=sw;
    var x1=cx+r*Math.sin(la),y1=cy-r*Math.cos(la);
    sw+=a;var x2=cx+r*Math.sin(sw),y2=cy-r*Math.cos(sw);
    var large=a>Math.PI?1:0;
    paths+='<path d="M'+cx+','+cy+' L'+x1+','+y1+' A'+r+','+r+' 0 '+large+' 1 '+x2+','+y2+' Z" fill="'+colors[i%colors.length]+'" opacity=".85"><title>'+users[i].name+': '+F(users[i].size)+'</title></path>';
    legend+='<div class="pl-item"><div class="pl-dot" style="background:'+colors[i%colors.length]+'"></div><div class="pl-name">'+users[i].name+'</div><div class="pl-size">'+F(users[i].size)+'</div><div class="pl-pct">'+(users[i].size/total*100).toFixed(1)+'%</div></div>';
  }
  return '<div class="pie-wrap"><svg class="pie-svg" width="140" height="140" viewBox="0 0 140 140">'+paths+'</svg><div class="pie-legend">'+legend+'</div></div>';
}

var procTimer=0;
function procPoll(){
  var s=document.getElementById('procStats');if(!s)return;
  fetch('/api/proc').then(function(r){return r.json()}).then(function(d){
    if(!d.pid){document.getElementById('psRefresh').textContent='⚠ 云盘未运行';return}
    var cl='ok',mp=parseFloat(d.memPercent);if(mp>50)cl='warn';if(mp>80)cl='danger';
    document.getElementById('psPid').textContent=d.pid;document.getElementById('psPid').className='psv g';
    document.getElementById('psUp').textContent=d.uptime;document.getElementById('psUp').className='psv';
    document.getElementById('psMem').textContent=d.memRSS;document.getElementById('psMem').className='psv '+cl;
    document.getElementById('psMemBar').style.width=d.memPercent+'%';
    var bc='psf'+(mp>50?' warn':'')+(mp>80?' danger':'');document.getElementById('psMemBar').className=bc;
    document.getElementById('psConn').textContent=d.conns;document.getElementById('psConn').className='psv g';
    document.getElementById('psCpu').textContent=d.cpu+'%';document.getElementById('psCpu').className='psv';
    document.getElementById('psRefresh').textContent='🟢 实时监控中 · '+(new Date()).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit'})
  }).catch(function(){document.getElementById('psRefresh').textContent='🔴 连接失败'})
}

var psOpen=false;
function psToggle(){
  psOpen=!psOpen;var l=document.getElementById('pslist'),t=document.getElementById('pslistToggle');
  l.classList.toggle('show',psOpen);t.textContent=psOpen?'📡 隐藏传输列表 ▴':'📡 活跃传输 ▾';if(psOpen)psLoad()
}
function psLoad(){
  var l=document.getElementById('pslist');if(!l)return;
  fetch('/api/ps').then(function(r){return r.json()}).then(function(d){
    if(!d||!d.length){l.innerHTML='<div style="padding:16px;text-align:center;color:var(--text3);font-size:10px">🟢 暂无活跃传输</div>';return}
    var h='<div style="display:flex;gap:6px;padding:3px 8px;font-size:8px;color:var(--text3);letter-spacing:1px;border-bottom:1px solid var(--bdr);position:sticky;top:0;background:rgba(10,11,20,.95)"><span style="flex:1;min-width:0">来源地址</span><span style="width:68px;text-align:right;flex-shrink:0">在线时长</span><span style="width:20px;flex-shrink:0"></span></div>';
    for(var i=0;i<d.length;i++){var c=d[i];h+='<div class="psrow"><span class="psaddr" title="'+c.client+'">'+c.client+'</span><span class="psdur">'+c.duration+'</span><span class="pskill" onclick="psKillConn(\\''+c.client+'\\')">✕</span></div>'}
    l.innerHTML=h
  }).catch(function(){l.innerHTML='<div style="padding:12px;text-align:center;color:var(--red);font-size:10px">加载失败</div>'})
}
function psKillConn(client){if(!confirm('断开连接 '+client+'？'))return;
  fetch('/api/killconn',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({client:client})}).then(function(r){return r.json()}).then(function(d){
    if(d.ok){tm('✅ 已断开: '+client);psLoad()}else tm('❌ '+(d.err||'操作失败'))
  }).catch(function(){tm('❌ 操作失败')})
}

function loadUsers(){fetch('/api/users').then(r=>r.json()).then(d=>{
  var h='<div class="grid2">';
  for(var i=0;i<d.length;i++){
    var u=d[i];
    h+='<div class="usr-row"><span>▸ '+u.name+'</span>'+(u.isAdmin?'<span class="adm-tag">管</span>':'')+'<span class="sp"></span><span style="font-size:9px;color:var(--text3);margin-right:8px">'+u.size+'</span>';
    if(!u.isAdmin)h+='<button class="usr-btn" onclick="delUser(\\''+u.name+'\\')" title="删除">✕</button>';
    h+='</div>';
  }
  h+='</div><div class="add-user"><input id="newUser" placeholder="用户名"><input id="newPass" placeholder="密码"><button class="btn g" onclick="addUser()">+ 添加</button></div>';
  $('userInfo').innerHTML=h}).catch(function(){$('userInfo').textContent='加载失败'})}
function addUser(){var u=$('newUser').value.trim(),p=$('newPass').value.trim();if(!u||!p){tm('❌ 请填写完整');return}
  fetch('/api/users/add',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user:u,pass:p})}).then(r=>r.json()).then(d=>{
    if(d.ok){tm('✅ 已添加 '+u);$('newUser').value='';$('newPass').value='';loadUsers()}else tm('❌ '+(d.err||'失败'))
  })}
function delUser(u){if(!confirm('删除用户 '+u+'？'))return;
  fetch('/api/users/del',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user:u})}).then(r=>r.json()).then(d=>{
    if(d.ok){tm('✅ 已删除 '+u);loadUsers()}else tm('❌ '+(d.err||'失败'))
  })}

function srvRestart(svc){if(!confirm('确定重启 '+svc+' 服务？'))return;
  $('srvLog').innerHTML+='<div>⏳ 正在重启 '+svc+'...</div>';
  fetch('/api/svc/restart',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({svc:svc})}).then(r=>r.json()).then(d=>{
    $('srvLog').innerHTML+='<div style="color:var(--green)">✅ '+svc+': '+d.msg+'</div>';
    if(d.needReload)setTimeout(function(){location.reload()},3000);
  }).catch(function(e){$('srvLog').innerHTML+='<div style="color:var(--red)">❌ '+svc+' 重启失败</div>'})}
function srvStatus(svc){
  $('srvLog').innerHTML='<div>⏳ 查询 '+svc+' 状态...</div>';
  fetch('/api/svc/status?svc='+svc).then(r=>r.json()).then(d=>{
    $('srvLog').innerHTML='<div style="color:var(--green)">📋 '+svc+': '+d.status+'</div>';
    if(d.log)$('srvLog').innerHTML+='<div style="white-space:pre-wrap;font-size:9px">'+d.log+'</div>';
  })}

// Init
loadSys();loadMem();loadDisk();loadUsers();
procPoll();procTimer=setInterval(procPoll,2000);
setInterval(function(){loadSys();loadMem()},5000);
setInterval(function(){loadDisk()},15000);
setInterval(function(){loadUsers()},30000);
</script></body></html>`;
}

const server=http.createServer((req,res)=>{
  let pn=url.parse(req.url,true).pathname,q=url.parse(req.url,true).query;
  res.setHeader('Access-Control-Allow-Origin','*');
  try{
  if(pn==='/'){
    res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-cache'});
    return res.end(page());
  }

  // ── System Info ──
  if(pn==='/api/sys'){
    let cpu=0;try{let o=cp.execSync("top -bn1 | grep 'Cpu(s)' | awk '{print $2}'").toString();cpu=parseFloat(o)||0}catch(e){}
    let m=os.cpus()[0]||{};
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-cache'});
    return res.end(JSON.stringify({os:os.type()+' '+os.release(),kernel:os.version().split(' ')[0],uptime:Math.floor(os.uptime()/3600)+'时'+Math.floor((os.uptime()%3600)/60)+'分',cpuModel:m.model||'?',cpuCores:os.cpus().length,cpuUsed:cpu,nodeVer:process.version,pid:process.pid}))
  }

  // ── Memory ──
  if(pn==='/api/mem'){
    let t=os.totalmem(),f=os.freemem(),u=t-f;
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-cache'});
    return res.end(JSON.stringify({memTotal:t,memUsed:u,memAvail:f,swapTotal:os.totalmem()?0:0,swapUsed:0,load1:os.loadavg()[0],load5:os.loadavg()[1],load15:os.loadavg()[2]}))
  }

  // ── Disk & User Storage ──
  if(pn==='/api/disk'){
    let fsList=[];
    try{
      let out=cp.execSync("df -B1 --output=source,target,size,used,pcent 2>/dev/null | tail -n +2").toString().trim();
      let lines=out.split('\n');
      for(let l of lines){
        let f=l.trim().split(/\s+/);
        if(f.length>=5&&!f[0].startsWith('tmp')&&!f[0].startsWith('dev')&&!f[0].startsWith('run')&&!f[0].startsWith('snap')&&f[1]!=='/boot/efi'){
          fsList.push({dev:f[0],mount:f[1],total:parseInt(f[2]),used:parseInt(f[3]),pct:parseInt(f[4])});
        }
      }
    }catch(e){}
    // 云盘用户目录占用
    let users=[];
    for(let u of Object.keys(USERS)){
      let ud=path.join(ROOT,u);
      if(fs.existsSync(ud))users.push({name:u,size:dirSize(ud)});
    }
    users.sort((a,b)=>b.size-a.size);
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-cache'});
    return res.end(JSON.stringify({fs:fsList,users:users}))
  }

  // ── Cloud Drive Process Stats ──
  if(pn==='/api/proc'){
    let cdPid=0,cdMemRSS=0,cdCpu=0,cdUptime='-';
    try{
      let out=cp.execSync("ps -eo pid,%cpu,rss,etime,args --no-headers 2>/dev/null | grep 'clouddrive/server.js' | grep -v grep").toString().trim();
      let f=out.split(/\s+/);
      if(f.length>=5){cdPid=parseInt(f[0]);cdCpu=parseFloat(f[1]);cdMemRSS=parseInt(f[2])*1024;cdUptime=f[3]}
    }catch(e){}
    let totalMem=os.totalmem(),usedPercent=cdMemRSS?(cdMemRSS/totalMem*100).toFixed(1):'0.0';
    let conns=0;
    try{conns=parseInt(cp.execSync("ss -tn 2>/dev/null | grep ':8080' | grep ESTAB | wc -l").toString().trim())||0}catch(e){}
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-cache'});
    return res.end(JSON.stringify({pid:cdPid,uptime:cdUptime,memRSS:F(cdMemRSS),memPercent:usedPercent,conns:conns,cpu:cdCpu}))
  }
  // ── Active Connections ──
  if(pn==='/api/ps'){
    let conns=[];
    try{
      let out=cp.execSync("ss -tnp 2>/dev/null | grep ':8080'").toString().trim();
      if(out){let lines=out.split('\n');let now=Date.now();for(let l of lines){let m=l.match(/([0-9.]+:\d+)\s+([0-9.]+:\d+)\s+\S+\s+(\S+)/);if(m){let dur=0;try{let t=m[3];if(t.includes(':')){let p=t.split(':');dur=parseInt(p[0])*3600+parseInt(p[1])*60+parseInt(p[2]||0)}else dur=parseInt(t)||0}catch(e){}let durStr=dur<60?dur+'秒':Math.floor(dur/60)+'分'+(dur%60)+'秒';conns.push({client:m[1]+' → '+m[2],duration:durStr,durSec:dur})}}}
    }catch(e){}
    conns.sort((a,b)=>b.durSec-a.durSec);
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-cache'});
    return res.end(JSON.stringify(conns))
  }
  // Kill connection via ss
  if(pn==='/api/killconn'&&req.method==='POST'){
    let b='';req.on('data',c=>{b+=c});req.on('end',()=>{try{
      let o=JSON.parse(b),target=o.client;
      if(!target){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({err:'未指定连接'}));return}
      let ip=target.split(' → ')[0].split(':')[0],port=target.split(' → ')[0].split(':')[1];
      cp.exec('ss -K dst 192.168.2.28:8080 src '+ip+':'+port,()=>{});
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true,msg:'已断开 '+target}))
    }catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:e.message}))}});return
  }

  // ── Kill Process ──
  if(pn==='/api/kill'&&req.method==='POST'){
    let b='';req.on('data',c=>{b+=c});req.on('end',()=>{
      try{
        let o=JSON.parse(b),pid=parseInt(o.pid);
        if(!pid||pid===process.pid){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({err:'不能终止管理面板自身'}))}
        process.kill(pid,'SIGTERM');
        res.writeHead(200,{'Content-Type':'application/json'});
        res.end(JSON.stringify({ok:true,msg:'已终止 PID '+pid}))
      }catch(e){res.writeHead(403,{'Content-Type':'application/json'});res.end(JSON.stringify({err:e.code==='ESRCH'?'进程不存在':'无权限: '+e.message}))}
    });return
  }

  // ── Users ──
  if(pn==='/api/users'){
    let ulist=[];
    for(let u of Object.keys(USERS)){
      let ud=path.join(ROOT,u);
      ulist.push({name:u,isAdmin:u==='zh208522',size:F(dirSize(ud))});
    }
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-cache'});
    return res.end(JSON.stringify(ulist))
  }
  if(pn==='/api/users/add'&&req.method==='POST'){
    let b='';req.on('data',c=>{b+=c});req.on('end',()=>{try{
      let o=JSON.parse(b);if(!o.user||!o.pass){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({err:'缺少参数'}));return}
      USERS[o.user]=o.pass;saveUsers();
      let ud=path.join(ROOT,o.user);if(!fs.existsSync(ud))fs.mkdirSync(ud,{recursive:true});
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}))
    }catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:e.message}))}});return
  }
  if(pn==='/api/users/del'&&req.method==='POST'){
    let b='';req.on('data',c=>{b+=c});req.on('end',()=>{try{
      let o=JSON.parse(b);if(!o.user||o.user==='zh208522'){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({err:'不能删除管理员'}));return}
      delete USERS[o.user];saveUsers();res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}))
    }catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:e.message}))}});return
  }

  // ── Service Control ──
  if(pn==='/api/svc/restart'&&req.method==='POST'){
    let b='';req.on('data',c=>{b+=c});req.on('end',()=>{try{
      let o=JSON.parse(b),svc=o.svc||'clouddrive';
      if(svc==='clouddrive'){
        cp.exec('systemctl --user restart clouddrive',{env:{...process.env,XDG_RUNTIME_DIR:'/run/user/1000'}},(err,stdout,stderr)=>{
          if(err){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:stderr||err.message}))}
          else{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true,msg:'云盘已重启',needReload:true}))}
        });
      }else if(svc==='openclaw-gateway'){
        res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true,msg:'请在终端执行: systemctl --user restart openclaw-gateway'}))
      }else{
        res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({err:'未知服务'}))
      }
    }catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:e.message}))}});return
  }
  if(pn==='/api/svc/status'){
    let svc=q.svc||'clouddrive';
    try{
      let out=cp.execSync('systemctl --user status '+svc+' --no-pager -l 2>&1 | head -15').toString();
      let active=out.includes('active (running)')?'🟢 运行中':out.includes('inactive')?'🔴 已停止':out.includes('failed')?'💀 失败':'⚪ 未知';
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-cache'});
      res.end(JSON.stringify({status:active,log:out}))
    }catch(e){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({status:'❌ 查询失败',log:e.message}))}
    return
  }

  res.writeHead(404,{'Content-Type':'application/json'});res.end(JSON.stringify({err:'Not Found'}))
  }catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({err:'Error'}))}
});
server.timeout=0;server.listen(PORT,'127.0.0.1',()=>{console.log('🖥️ 管理面板已启动: http://127.0.0.1:'+PORT)})
