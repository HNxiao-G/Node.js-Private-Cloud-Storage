var BASE='/FIG%20cloud%20drive';
// ═══════ PREVIEW JS — loaded in separate script tag to avoid escaping hell ═══════
function getFT(n){
  var e=n.split('.').pop().toLowerCase();
  var img=['jpg','jpeg','png','gif','webp','svg','bmp','ico','tiff','tif','heic','heif','avif'];
  var vid=['mp4','webm','mov','avi','mkv','flv','wmv','m4v','3gp','ogv'];
  var aud=['mp3','wav','ogg','flac','aac','m4a','wma','opus','weba','mid','midi'];
  var txt=['txt','log','md','json','xml','yaml','yml','toml','ini','cfg','conf','env','csv','tsv','properties','editorconfig','gitignore','dockerignore','lock','gradle'];
  var code=['js','ts','jsx','tsx','mjs','cjs','py','java','c','cpp','cc','cxx','h','hpp','cs','go','rs','rb','php','swift','kt','kts','scala','lua','r','sql','sh','bash','zsh','bat','cmd','ps1','pl','pm','dart','vue','svelte','css','scss','less','html','htm','xhtml','sass','styl'];
  if(img.indexOf(e)>=0)return'image';
  if(vid.indexOf(e)>=0)return'video';
  if(aud.indexOf(e)>=0)return'audio';
  if(txt.indexOf(e)>=0||code.indexOf(e)>=0)return'text';
  if(e==='pdf')return'pdf';
  return'other';
}
function fIco(t){return t==='image'?'🖼️':t==='video'?'🎬':t==='audio'?'🎵':t==='text'?'📝':t==='pdf'?'📄':'📎';}
function he(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function clb(){closePreview();}

function previewFile(p,n){
  var t=getFT(n),u=BASE+'/preview?path='+p,d=BASE+'/dl?path='+p;
  document.getElementById('pv').querySelector('.pv-icon').textContent=fIco(t);
  document.getElementById('pv').querySelector('.pv-title').textContent=n;
  var b=document.getElementById('pv-body'),l=document.getElementById('pv-dl');
  l.href=d;l.setAttribute('download',n);

  if(t==='image'){
    b.innerHTML='<img src="'+u+'" alt="">';
  }else if(t==='video'){
    b.innerHTML='<video controls autoplay playsinline><source src="'+u+'">浏览器不支持</video>';
  }else if(t==='audio'){
    b.innerHTML='<div class="pv-audio-wrap"><div class="pv-audio-icon">🎵</div><div class="pv-audio-name">'+he(n)+'</div><div class="pv-audio-meta">音频文件</div><audio controls autoplay><source src="'+u+'"></audio></div>';
  }else if(t==='text'){
    b.innerHTML='<div class="pv-text-wrap"><div class="pv-text-hd"><span class="pv-text-lang">'+n.split('.').pop().toUpperCase()+'</span><span class="pv-text-info">文本文件</span></div><div class="pv-text-body"><pre>加载中...</pre></div></div>';
    fetch(u).then(function(r){if(!r.ok)throw Error(r.status);return r.text();}).then(function(tx){
      var ls=tx.split('\n'),h='',maxL=Math.min(ls.length,20000);
      for(var i=0;i<maxL;i++)h+='<span class="tl">'+(i+1)+'</span><span class="tc">'+he(ls[i])+'</span>\n';
      if(ls.length>20000)h+='<span class="tl">...</span><span class="tc" style="color:var(--amber)">⚠ 文件过大，前20000行</span>';
      var pre=b.querySelector('pre');if(pre)pre.innerHTML=h;
    }).catch(function(e){
      var pre=b.querySelector('pre');if(pre)pre.textContent='加载失败: '+e.message;
    });
  }else if(t==='pdf'){
    b.innerHTML='<iframe class="pv-pdf" src="'+u+'#toolbar=1&navpanes=1"></iframe>';
  }else{
    b.innerHTML='<div class="pv-error"><div class="pv-err-icon">📄</div><p>不支持预览此类型</p><p style="font-size:10px;opacity:.5;margin-top:4px">'+n.split('.').pop().toUpperCase()+' 文件</p><button onclick="location.href=\''+d+'\'">⬇ 下载文件</button></div>';
  }
  document.getElementById('pv').classList.add('show');
  document.body.style.overflow='hidden';
}

function closePreview(){
  document.getElementById('pv').classList.remove('show');
  document.body.style.overflow='';
  var v=document.querySelector('#pv video,#pv audio,#pv iframe');
  if(v){if(v.tagName==='IFRAME')v.src='about:blank';else{v.pause();v.currentTime=0;}}
  document.getElementById('pv-body').innerHTML='';
}
