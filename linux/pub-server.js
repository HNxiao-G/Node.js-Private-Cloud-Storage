#!/usr/bin/env node
// HN的作品档 - 只读文件服务器，独立运行
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=process.env.CLOUD_ROOT||'/media/hn/64dcc80a-24ff-4c2a-9c8a-a4168130a266/clouddrive';
const PORT=parseInt(process.env.PUB_PORT||'9099');
const RATE=10*1024*1024;
const PUB=path.join(ROOT,'public');

function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
function F(s){if(!s)return'0B';let u=['B','KB','MB','GB','TB'],i=Math.floor(Math.log(s)/Math.log(1024));return(s/Math.pow(1024,i)).toFixed(i?1:0)+u[i]}
function mime(e){let m={'jpg':'image/jpeg','png':'image/png','gif':'image/gif','webp':'image/webp','mp4':'video/mp4','mp3':'audio/mpeg','pdf':'application/pdf','txt':'text/plain','zip':'application/zip','7z':'application/x-7z-compressed','rar':'application/vnd.rar','tar':'application/x-tar','gz':'application/gzip','exe':'application/octet-stream','msi':'application/octet-stream','iso':'application/octet-stream','ps1':'text/plain'};return m[e]||'application/octet-stream'}
function I(n,d){if(d)return'📁';let e=path.extname(n).toLowerCase(),m={'jpg':'🖼','jpeg':'🖼','png':'🖼','gif':'🖼','webp':'🖼','svg':'🖼','mp4':'🎬','mkv':'🎬','mov':'🎬','avi':'🎬','mp3':'🎵','wav':'🎵','flac':'🎵','zip':'📦','rar':'📦','7z':'📦','tar':'📦','gz':'📦','pdf':'📕','txt':'📝','md':'📝','js':'💛','py':'🐍','html':'🌐','css':'🎨','json':'📋','exe':'⚙','msi':'⚙','iso':'💿','ps1':'🪟','sh':'🐚'};return m[e]||'📄'}

function dirPage(reqPath){
  let sub=reqPath==='/pub'?'':reqPath.slice(4);
  let dirPath=sub?path.join(PUB,sub):PUB;
  let items;
  try{items=fs.readdirSync(dirPath,{withFileTypes:true}).filter(d=>!d.name.startsWith('.'))}catch(e){return null}
  let rows=items.map(d=>{
    let u=encodeURI('/pub/'+(sub?sub+'/':'')+d.name);
    let s=d.isFile()?F(fs.statSync(path.join(dirPath,d.name)).size):'-';
    return`<div><a href="${u}">${I(d.name,d.isDirectory())} ${esc(d.name)}${d.isDirectory()?'/':''}</a><span>${s}</span></div>`;
  }).join('');

  let bread='<a href="/pub">/pub</a>';
  if(sub){let acc='';bread+=sub.split('/').filter(Boolean).map((p,i,a)=>{acc+='/'+p;return' <span>/</span> '+(i===a.length-1?`<span>${esc(p)}</span>`:`<a href="/pub${acc}">${esc(p)}</a>`)})}

  return`<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>HN的作品档</title><style>
*,*::after,*::before{box-sizing:border-box;margin:0;padding:0}
body{background:#0d1117;color:#c9d1d9;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;min-height:100vh}
.h{background:#161b22;border-bottom:1px solid #30363d;padding:16px 24px;position:sticky;top:0;z-index:10}
.h h1{font-size:20px;color:#e6edf3}.h s{font-size:12px;color:#8b949e}
.br{padding:12px 24px;font-size:13px}.br a{color:#58a6ff;text-decoration:none}.br a:hover{text-decoration:underline}.br span{color:#8b949e}
.g{padding:8px 24px 24px;display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:8px}
.g div{display:flex;align-items:center;gap:10px;padding:12px 14px;border:1px solid #21262d;border-radius:8px;background:#161b22;transition:all .15s}
.g div:hover{border-color:#58a6ff;background:#1c2333}
.g div a{flex:1;color:#c9d1d9;text-decoration:none;font-size:14px;word-break:break-all}
.g div span{font-size:11px;color:#8b949e;flex-shrink:0}
.e{text-align:center;padding:60px 20px;color:#484f58}.e span{font-size:48px;display:block;margin-bottom:16px}.e p{font-size:15px}
.f{text-align:center;padding:20px;font-size:11px;color:#30363d;border-top:1px solid #21262d}
</style></head><body>
<div class="h"><h1>HN的作品档</h1><s>只读浏览 · 限速 10MB/s</s></div>
<div class="br">${bread}</div>
${items.length?`<div class="g">${rows}</div>`:'<div class="e"><span>📭</span><p>暂无内容</p></div>'}
<div class="f">${new Date().toLocaleString('zh-CN')}</div>
</body></html>`}

const server=http.createServer((req,res)=>{
  let pn=req.url.split('?')[0];
  if(!pn.startsWith('/pub')||(pn!=='/pub'&&!pn.startsWith('/pub/'))){res.writeHead(404);res.end('404');return}
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);res.end('405 Read-Only');return}

  let sub=decodeURIComponent(pn.slice(4)).replace(/\/+$/,'')||'';
  let safe=path.normalize(sub).replace(/^(\.\.[\/\\])+/,'');
  let full=path.join(PUB,safe);
  if(!full.startsWith(PUB)){res.writeHead(403);res.end('403');return}

  let st;try{st=fs.statSync(full)}catch(e){res.writeHead(404);res.end('404');return}
  if(st.isDirectory()){
    let html=dirPage(pn);
    if(!html){res.writeHead(500);res.end('500');return}
    res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});res.end(html);return
  }

  let sz=st.size;
  res.writeHead(200,{'Content-Type':mime(path.extname(full).slice(1)),'Content-Length':sz,'Accept-Ranges':'bytes'});
  if(req.method==='HEAD'){res.end();return}

  let rs=fs.createReadStream(full),remain=sz,ts=Date.now();
  rs.on('data',c=>{remain-=c.length;let e=Date.now()-ts;if(e>100&&remain>0){let g=sz/RATE*1000*(remain/sz);if(g>e+50){let d=Math.min(200,g-e);rs.pause();setTimeout(()=>{ts=Date.now();rs.resume()},d)}}});
  rs.pipe(res);
});

server.listen(PORT,'::',()=>{
  console.log('HN的作品档 http://127.0.0.1:'+PORT+'/pub');
});
