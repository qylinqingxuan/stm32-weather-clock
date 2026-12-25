'use strict';
const $=id=>document.getElementById(id);
const show=(id,on=true)=>$(id).hidden=!on;
const data=JSON.parse($('data').textContent);
const workerURL=URL.createObjectURL(new Blob([$('cpu-code').textContent],{type:'text/javascript'}));
const sim=new Worker(workerURL);
const names=['','V1.0 · 固定配置','V2.0 · 手机配网','V2.1 · 自填天气密钥'];
let version=3,fwName=names[3],fileHandle=null,generation=0,state=null,panel='events',env={},busy=false;
let log=[],toastTimer,token=0,requestMap=new Map(),session=0,lastLCD=null;
let manual=false,visiting=false,loaded=false,ack=false,prevAP='',activeFrame=null;
let functions=[];
const fmt=new Intl.NumberFormat('en-US');
const number=n=>fmt.format(n);
const kb=n=>(n/1024).toFixed(2)+' KB';
const pad=n=>String(n).padStart(2,'0');
const elapsed=(ms,prec=1)=>pad(Math.floor(ms/3600000))+':'+pad(Math.floor(ms/60000)%60)+':'+pad(Math.floor(ms/1000)%60)+'.'+String(Math.floor(ms%1000)).padStart(3,'0').slice(0,prec);
const city=id=>Object.hasOwn(data.cities,id)?data.cities[id]:(new Map([['xuzhou','徐州'],['beijing','北京'],['shanghai','上海']]).get(id)||id||'');
const activeSlot=s=>s.slots.filter(q=>q.valid).sort((a,b)=>b.seq-a.seq)[0];
function toast(s,timeout=3200){
  clearTimeout(toastTimer);$('toast').textContent=s;show('toast');
  toastTimer=setTimeout(()=>show('toast',false),timeout);
}
function send(cmd,fields={}){sim.postMessage({cmd,generation,...fields})}
/* 给 Worker 请求加编号，把异步响应交回对应调用者。 */
function ask(cmd,fields){
  return new Promise((resolve,reject)=>{
    const key=++token;
    const timeout=setTimeout(()=>{requestMap.delete(key);reject(Error('等待超时，请确认固件正在运行'))},26000);
    requestMap.set(key,{resolve,reject,timeout});
    send(cmd,{token:key,...fields});
  });
}
function clearSession(){
  ++session;
  for(const item of requestMap.values()){clearTimeout(item.timeout);item.reject(Error('连接已重置'))}
  requestMap.clear();
  visiting=loaded=false;
  activeFrame=null;$('portalBox').replaceChildren();show('browser',false);show('home');
  $('homeErr').textContent='';$('apKey').value='';setManual(false);
}
function clean(){
  clearSession();ack=false;prevAP='';log=[];state=null;lastLCD=null;
  $('events').replaceChildren();
  $('lcd').getContext('2d').clearRect(0,0,128,160);
}
/* 向 Worker 加载所选固件，对应界面上的烧录操作。 */
function flash(bytes,v=0,name='',handle=null) {
  const format=name.split('.').pop().toLowerCase();
  const img=decodeImage(bytes,format);
  functions=v?data.symbols[v]:thumbSymbols(bytes);
  const old=state;
  const keep=$('keep').checked;
  if(keep && old && (old.length>0xf800 || img.length>0xf800))
    toast('镜像覆盖配置区，本次将按镜像内容烧录。');
  ++generation;clean();fwName=names[v]||name;version=v;fileHandle=handle;
  $('fw').textContent=fwName;$('fw').title=fwName;
  for(const i of [3]){
    $('v'+i).classList.toggle('selected',i===v);
    $('v'+i).setAttribute('aria-pressed',String(i===v));
  }
  show('reread',!v);
  send('load',{bytes,format,keep,env,speed:+$('speed').value});
  if(document.hidden)send('visible',{visible:false});
}
function preset(v){flash(from64(data.images[v]),v)}
/* 从头运行当前镜像，可按所选方式保留配置页。 */
function reset(clear=false,breakpoint=state?.breakpoint||0){
  if(generation===0)return;
  clean();send('reset',{next:generation+1,clear,breakpoint});++generation;
  if(clear)toast('已还原当前镜像，清除虚拟配置');
}
async function loadFile(f,handle=null) {
  if(!f)return;
  if(f.size>8388608)throw Error('文件超过 8 MB');
  const bytes=new Uint8Array(await f.arrayBuffer());
  flash(bytes,0,f.name,handle);toast('已烧录 '+f.name+' · 仅在本机运行');
}
/* 优先打开可重复读取的文件选择器，浏览器不支持时用普通文件输入。 */
async function chooseFile() {
  if(busy)return;
  if(!window.showOpenFilePicker){$('file').click();return}
  busy=true;
  try {
    let handles;
    try{
      handles=await window.showOpenFilePicker({multiple:false,types:[{description:'STM32 固件',accept:{'application/octet-stream':['.hex','.axf','.bin','.elf']}}]});
    }catch(e){if(e.name!=='AbortError')$('file').click();return}
    await loadFile(await handles[0].getFile(),handles[0]);
  }catch(e){toast(e.message)}finally{busy=false}
}
$('file').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';
  try{await loadFile(f)}catch(err){toast(err.message)}
};
$('pick').onclick=chooseFile;
$('reread').onclick=async()=>{
  if(!fileHandle)return chooseFile();
  try{await loadFile(await fileHandle.getFile(),fileHandle)}
  catch(e){if(['NotFoundError','NotAllowedError'].includes(e.name))return chooseFile();toast(e.message)}
};
let drag=0;
window.addEventListener('dragenter',e=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();++drag;show('drop')}})
window.addEventListener('dragleave',()=>{if(--drag<=0){drag=0;show('drop',false)}});
window.addEventListener('dragover',e=>{e.preventDefault()});
window.addEventListener('drop',async e=>{
  e.preventDefault();drag=0;show('drop',false);
  try{
    const f=e.dataTransfer.files[0];let handle;
    try{handle=await e.dataTransfer.items[0]?.getAsFileSystemHandle?.()}catch{}
    await loadFile(f,handle);
  }catch(err){toast(err.message)}
});
$('v3').onclick=()=>preset(3);
$('reset').onclick=$('recover').onclick=()=>reset();
$('pause').onclick=()=>send('pause');$('step').onclick=()=>send('step');
$('skip').onclick=()=>send('fast',{ms:10000});
$('speed').onchange=()=>send('speed',{value:+$('speed').value});
document.addEventListener('visibilitychange',()=>send('visible',{visible:!document.hidden}));
$('fullscreen').onclick=async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
  catch{toast('浏览器暂不支持全屏，可按 F11。')}
};
function download(blob,name){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
const chNames={at:'AT',net:'联网',phone:'手机',error:'错误',core:'CPU',flash:'Flash',io:'外设'};
function addRows(events,force=false) {
  const view=$('events'), filter=$('filter').value;
  const stick=force||view.scrollTop+view.clientHeight>=view.scrollHeight-28||view.hidden;
  if(force)view.replaceChildren();
  const frag=document.createDocumentFragment();
  for(const e of events) {
    if(filter&&e.channel!==filter)continue;
    const row=document.createElement('div');row.className='logrow '+e.channel;
    for(const [tag,msg] of [['time',elapsed(e.ms,3)],['b',chNames[e.channel]||'—'],['span',e.message]]){
      const el=document.createElement(tag);el.textContent=msg;row.append(el);
    }
    frag.append(row);
  }
  view.append(frag);
  while(view.childElementCount>600)view.firstElementChild.remove();
  if(stick)view.scrollTop=view.scrollHeight;
}
$('clearLog').onclick=()=>{log=[];addRows([],true)};
$('filter').onchange=()=>addRows(log,true);
$('saveLog').onclick=()=>download(new Blob(['\uFEFF',log.map(e=>elapsed(e.ms,3)+'   '+chNames[e.channel]+'   '+e.message).join('\r\n')],{type:'text/plain;charset=utf-8'}),'ClockLab-log.txt');
function tab(id) {
  panel=id;
  document.querySelectorAll('.panel').forEach(el=>el.hidden=el.id!==id);
  document.querySelectorAll('[data-tab]').forEach(el=>el.classList.toggle('active',el.dataset.tab===id));
  show('logActions',id==='events');
  show('breakBtn',id==='core');
  if(id==='events')addRows(log,true);
  else if(state)detail(state);
}
document.querySelectorAll('[data-tab]').forEach(el=>el.onclick=()=>tab(el.dataset.tab));
/* 把当前指令地址对应到已导入的函数符号。 */
function atPC(pc) {
  const found=functions.find(a=>pc>=a[0]&&pc<a[0]+Math.max(a[1],1));
  return found?found[2]+' + 0x'+(pc-found[0]).toString(16):'0x'+hex(pc);
}
$('breakBtn').onclick=()=>{
  if(!state)return;
  const sel=$('func'),sorted=functions.slice().sort((a,b)=>a[2].localeCompare(b[2]));
  sel.replaceChildren(new Option('手动输入地址',''));
  for(const [pc,len,name] of sorted)if(len||name==='Reset_Handler')sel.add(new Option(name,'0x'+hex(pc)));
  const start=state.breakpoint||functions.find(row=>row[2]==='main')?.[0]||state.pc;
  $('addr').value='0x'+hex(start);
  sel.value=$('addr').value;if(sel.selectedIndex<0)sel.selectedIndex=0;
  show('funcRow',sel.length>1);
  $('brError').textContent='';
  $('where').textContent='PC 0x'+hex(state.pc)+'   '+(functions.length?atPC(state.pc):'');
  $('brHint').textContent=functions.length?'可选函数，也可输入指令首地址。Thumb 地址末位会自动清零。':'当前镜像没有函数名。可改用带符号的 AXF，或填写本次编译 MAP 中的 Thumb 地址。';
  openDialog('break','一次性断点');
};
$('func').onchange=()=>{$('addr').value=$('func').value};
$('addr').oninput=()=>{$('func').selectedIndex=0};
function arm(reboot){
  const raw=$('addr').value.trim(),addr=parseInt(raw,16)&~1;
  if(!/^(?:0x)?[0-9a-f]{7,8}$/i.test(raw)||addr<ROM||addr>=ROM+state.length){
    $('brError').textContent='请输入本次固件范围内的十六进制地址。';return;
  }
  $('dialog').close();
  if(reboot)reset(false,addr);
  else {send('breakpoint',{addr});toast(state.paused?'已设断点，点击继续后运行。':'已设一次性断点 0x'+hex(addr))}
}
$('setBreak').onclick=()=>arm(false);
$('onReboot').onclick=()=>arm(true);
$('clearBreak').onclick=()=>{send('breakpoint',{addr:0});$('dialog').close()};
function detail(s) {
  if(panel==='events')return;
  if(panel==='core'){
    $('core').innerHTML='<div class="metrics">'+s.regs.map((v,i)=>'<div><span>'+(['SP','LR','PC'][i-13]||'R'+i)+'</span>'+hex(v)+'</div>').join('')+
      '</div><div class="meta"><span>xPSR <strong>'+hex(s.psr)+'</strong></span><span>指令 <strong>'+number(s.steps)+'</strong></span><span>中断 <strong>'+number(s.irq)+'</strong></span><strong class="whereCode"></strong></div>';
    $('core').querySelector('.whereCode').textContent=atPC(s.pc);
    $('breakBtn').textContent=s.breakpoint?'● '+hex(s.breakpoint):'设置断点';
    $('breakBtn').classList.toggle('armed',!!s.breakpoint);
  } else if(panel==='memory'){
    const key=[generation,s.flash,s.erased,s.id].join(',');
    if($('memory').dataset.key===key)return;
    $('memory').dataset.key=key;
    const active=activeSlot(s);
    $('memory').innerHTML='<div class="memline"><span>固件占用 <b>'+kb(s.size)+'</b> / 64 KB</span><button id="manageFlash">烧录设置</button></div>'+
      '<div class="memorybar"><i style="width:'+100*s.length/65536+'%"></i>'+(s.length<=0xf800?'<span style="width:3.125%"></span>':'')+'</div>'+
      '<div class="slots">'+s.slots.map(q=>'<div><b>'+q.name+' · 0x'+q.addr+'</b><span>'+(q.valid?((q===active?'当前':'备份')+' #'+q.seq):q.empty?'空白':'非有效配置')+'</span></div>').join('')+'</div>'+
      '<div class="meta"><span>固件标识 <strong>'+s.id+'</strong></span><span>擦除 '+s.erased+' 页</span><span>写入 '+s.flash+' 个半字</span><span id="savedCity"></span></div>';
    $('savedCity').textContent=active?'保存地点 '+city(active.city):'V2 配置位于最后两页';
    $('manageFlash').onclick=()=>$('policy').click();
  } else if(panel==='io'){
    const rows=[['SPI1 · LCD','PA4 CS · PA5 SCK · PA7 MOSI',number(s.spi)+' B · '+number(s.writes)+' 像素'],
      ['USART2 · ESP','PA2 TX · PA3 RX','发送 '+number(s.tx)+' B · 接收 '+number(s.rx)+' B'],
      ['DHT11','PA6','已响应 '+s.dht+' 次'],
      ['LCD 控制','PB0 RST · PB1 DC · PB10 PWM','TIM2 CH3 · 背光 '+Math.round(s.brightness*100)+'%']];
    $('io').innerHTML=rows.map(r=>'<div class="busrow"><b>'+r[0]+'</b><span>'+r[1]+'</span><span>'+r[2]+'</span></div>').join('');
  }
}
/* 把仿真的 RGB565 屏幕像素转换为浏览器画布像素。 */
function draw(pixels,invert) {
  const ctx=$('lcd').getContext('2d'),img=ctx.createImageData(128,160),out=img.data;
  for(let i=0;i<pixels.length;i++) {
    const v=invert?pixels[i]^65535:pixels[i], j=i<<2;
    out[j]=(v>>>11)*255/31;out[j+1]=((v>>>5)&63)*255/63;out[j+2]=(v&31)*255/31;out[j+3]=255;
  }
  ctx.putImageData(img,0,0);$('large').getContext('2d').putImageData(img,0,0);
}
function pulse(key) {
  const el=$('devices');
  el.classList.add(key);
  clearTimeout(pulse[key]);pulse[key]=setTimeout(()=>el.classList.remove(key),420);
}
/* 同步当前 CPU、外设和 LCD 状态到网页。 */
function render(s,pixels){
  const before=state;state=s;
  if(pixels)lastLCD=pixels;
  if(lastLCD && (pixels||before?.invert!==s.invert))draw(lastLCD,s.invert);
  if(before?.brightness!==s.brightness)$('lcd').style.filter=$('large').style.filter='brightness('+s.brightness+')';
  if(before?.spi!==s.spi)pulse('spi');
  if(before?.dht!==s.dht)pulse('sensor');
  if(before?.tx!==s.tx||before?.rx!==s.rx)pulse('serial');
  const stop=s.err||s.stuck;
  $('run').className='run'+(stop?' fail':s.paused?' warn':'');
  $('run').querySelector('span').textContent=s.err?'仿真中止':s.stuck?'原地循环':s.hit?'命中断点':s.paused?'已暂停':s.advance?'快进中':'运行中';
  if(s.hit && !before?.hit){tab('core');toast('已在 '+atPC(s.hit)+' 暂停。')}
  if(s.paused!==before?.paused || s.stuck!==before?.stuck || s.err!==before?.err){
    icon($('pause').querySelector('i'),s.paused?'play':'pause');
    $('pause').querySelector('span').textContent=s.paused?'继续':'暂停';
    show('step',s.paused&&!stop);
  }
  $('pause').disabled=$('skip').disabled=!!stop;
  $('time').textContent=elapsed(s.ms);
  $('cpuBadge').textContent='PC 0x'+hex(s.pc);
  $('netBadge').textContent=s.ap?'AP · 192.168.4.1':s.joined?'STA · 已连接':s.at?'ESP-01S · AT':'等待模块';
  if(s.unknown && !before?.unknown)toast('固件使用了未建模的外设，详见运行日志。',5500);
  $('dhtBadge').textContent=s.env.failure==='dht'?'DHT11 无响应':s.env.temp+' °C · '+s.env.rh+'%';
  $('lightBadge').textContent='背光 '+Math.round(s.brightness*100)+'%';
  $('fileLine').textContent=fwName+'　·　'+(version?'示例固件':s.kind)+'　·　'+kb(s.size)+' / 64 KB　·　'+s.id;
  $('errorMsg').textContent=s.err||(s.stuck?'固件停在 0x'+hex(s.stuck)+'，请查看 LCD 上的提示。':'');
  show('banner',!!stop);show('faultDot',s.env.failure!=='normal');
  detail(s);phone(s);
}
function openDialog(id,title){
  Array.from($('dlgBody').children).forEach(el=>el.hidden=el.id!==id+'Content');
  $('dlgTitle').textContent=title;
  $('dialog').showModal();$('dialog').scrollTop=0;
}
$('close').onclick=()=>$('dialog').close();
$('dialog').onclick=e=>{
  const r=$('dialog').getBoundingClientRect();
  if(e.target===$('dialog')&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))$('dialog').close();
};
$('help').onclick=()=>openDialog('help','使用说明');
$('policy').onclick=()=>openDialog('policy','烧录设置');
$('policyDone').onclick=()=>$('dialog').close();
$('erase').onclick=()=>{$('dialog').close();reset(true)};
$('zoom').onclick=$('lcd').onclick=()=>openDialog('zoom','ST7735 实时屏幕');
$('screenshot').onclick=()=>$('lcd').toBlob(blob=>download(blob,'ClockLab-LCD.png'));
document.querySelectorAll('.part').forEach(el=>{
  const select=()=>{
    switch(el.dataset.part){
      case 'lcd':$('zoom').click();break;
      case 'mcu':tab('core');break;
      case 'dht':$('env').click();break;
      case 'esp':tab('events');$('filter').value='at';$('filter').onchange();break;
    }
  };
  el.onclick=select;el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select()}};
});
function updateValues(values) {
  for(const key of ['temp','rh','outside','sky','hour','failure']){
    const el=$(key);
    el.value=values[key];if(el.type==='range')el.oninput();
  }
}
function applyValues(){
  for(const key of ['temp','rh','outside','sky','hour','failure'])env[key]=key==='failure'?$(key).value:+$(key).value;
  send('env',{values:env});
}
document.querySelectorAll('.range input').forEach(el=>el.oninput=()=>el.nextElementSibling.textContent=el.value+(el.id==='rh'?' %':' °C'));
$('env').onclick=()=>{
  updateValues(state?.env||{temp:24,rh:56,outside:22,sky:0,hour:-1,failure:'normal'});
  document.querySelectorAll('#rtcTools button').forEach(el=>el.disabled=!state||state.rtc<1600000000||!!state.err);
  openDialog('env','仿真环境');
};
$('defaultEnv').onclick=()=>updateValues({temp:24,rh:56,outside:22,sky:0,hour:-1,failure:'normal'});
$('applyReset').onclick=()=>{applyValues();$('dialog').close();reset()};
$('applyEnv').onclick=()=>{applyValues();$('dialog').close();toast('环境已更新，等待固件下一次采样或请求')};
document.querySelectorAll('#rtcTools button').forEach(el=>el.onclick=()=>{
  applyValues();$('dialog').close();
  send('rtc',el.dataset.rtc?{seconds:+el.dataset.rtc}:{hour:+el.dataset.hour});env.hour=-1;
  toast('RTC 已调整，等待固件读取新时间');
});
function setManual(on){
  manual=on;show('manualJoin',on);$('joinMode').textContent=on?'使用一键连接':'手动输入热点密码';
}
$('joinMode').onclick=()=>{setManual(!manual);if(manual)$('apKey').focus()};
$('apKey').onkeydown=e=>{if(e.key==='Enter')$('connect').click()};
function home(title,sub,note=''){
  $('homeTitle').textContent=title;$('homeSub').textContent=sub;$('homeNote').textContent=note;show('homeNote',!!note);
}
/* 根据热点与手机连接状态更新手机界面。 */
function phone(s) {
  const hasAP=!!s.ap;
  if(prevAP && !hasAP)clearSession();
  if(!prevAP&&hasAP){ack=false;$('homeErr').textContent=''}
  prevAP=s.ap;
  const online=s.client&&hasAP;
  $('phoneStatus').textContent=online?'已连接':hasAP?'发现热点':'未连接';
  $('phoneStatus').className=online?'on':'';
  show('pWifi',online);show('back',online);
  const dt=new Date();$('phoneTime').textContent=pad(dt.getHours())+':'+pad(dt.getMinutes());
  if(loaded && hasAP && online)return;
  show('join',hasAP&&!visiting&&!s.err&&!s.stuck);
  $('connect').disabled=visiting||s.paused;
  const selected=city(s.location),slot=activeSlot(s);
  if(s.err||s.stuck)home('等待时钟复位','请查看左侧 LCD 和运行日志');
  else if(visiting)home('正在打开网页','等待 STM32 返回配网内容…');
  else if(hasAP){
    $('apName').textContent=s.ap;
    const hint=s.failed?'上次未成功，请检查 LCD 提示':slot?'连接可修改时钟设置':'一键加入或输入 LCD 上的热点密码';
    home('发现配网热点',s.paused?'继续仿真后即可连接':hint);
  } else if(s.joined && s.dht){
    const status=(selected?'天气地点　'+selected+'\n':'')+'联网方式　STA · 2.4 GHz';
    home('时钟已联网',s.hosted?'复位后可重新连接热点':'当前固件直接连接 Wi-Fi',status);
  } else if(s.failed && !hasAP)home('正在处理异常',s.failed,'请看 LCD 上的提示。若固件重新开放热点，可再次尝试。');
  else if(ack || s.submitted){
    if(s.latest)home('配置已写入','热点已经关闭，时钟继续启动',slot?'已保存地点　'+city(slot.city)+'\nFlash　0x'+hex(s.latest):'');
    else home('设置已提交','热点已关闭，请看 LCD 确认结果','固件正在检查 Wi-Fi 和天气服务。显示 Saved 后配置才会保存。');
  } else if(s.joined)home('时钟正在联网','固件会自行校时并请求天气');
  else if(s.mode===1 && !s.hosted)home('无需手机配网','当前固件使用固定的 Wi-Fi 设置');
  else if(s.hosted)home('配网热点已关闭','请观察 LCD 上的连接状态');
  else home('正在查找热点',s.paused?'仿真已暂停':'等待时钟开启配网服务');
}
// 虚拟手机只向本机模型转发配网请求；嵌入页与真实网络隔离。
/* 给虚拟手机中的配网页提供本地请求桥，转交给 Worker 中的 ESP 模型。 */
function phoneBridge(){
  const waiting=new Map();let seq=0;
  const fit=()=>document.documentElement.style.zoom=Math.min(1,innerWidth/347,innerHeight/681);
  addEventListener('DOMContentLoaded',fit);addEventListener('resize',fit);
  addEventListener('message',e=>{
    if(e.source!==parent || e.data?.event!=='clock-answer')return;
    const job=waiting.get(e.data.id);if(!job)return;
    waiting.delete(e.data.id);
    if(e.data.error)job.reject(Error(e.data.error));
    else job.resolve(new Response(e.data.text,{status:e.data.status}));
  });
  window.fetch=(url,options={})=>new Promise((resolve,reject)=>{
    const path=String(url).replace(/^http:\/\/192\.168\.4\.1(?::80)?/,'');
    if(!['/scan','/save'].includes(path))return reject(Error('未开放此路径'));
    const id=++seq;waiting.set(id,{resolve,reject});
    options.signal?.addEventListener('abort',()=>{waiting.delete(id);reject(Error('请求已取消'))},{once:true});
    const header=new Headers(options.headers).get('X-Clock');
    parent.postMessage({event:'clock-query',id,path,body:String(options.body||''),header,method:options.method||'GET'},'*');
  });
}
/* 通过桥请求 MCU 上的 HTTP 服务，处理返回值和等待状态。 */
async function request(path,body='',header=''){
  const result=await ask('http',{path,body,header});
  const data=result.data;
  if(path==='dns')return {data};
  let at=-1;
  for(let i=0;i+3<data.length;i++)if(data[i]===13&&data[i+1]===10&&data[i+2]===13&&data[i+3]===10){at=i;break}
  if(at<0)throw Error('固件未返回完整的 HTTP 头');
  const head=str.decode(data.subarray(0,at)),code=Number(head.match(/^HTTP\/1\.[01] (\d{3})/)?.[1]);
  const len=Number(head.match(/Content-Length:\s*(\d+)/i)?.[1]);
  let content=data.slice(at+4);
  if(!code || (Number.isFinite(len)&&content.length!==len))throw Error('固件返回的 HTTP 数据不完整');
  if(/Content-Encoding:\s*gzip/i.test(head)) {
    if(!window.DecompressionStream)throw Error('请用新版 Chrome 或 Edge 打开此文件');
    const stream=new Blob([content]).stream().pipeThrough(new DecompressionStream('gzip'));
    const reader=stream.getReader(), chunks=[];
    let n=0;
    for(;;) {
      const {value,done}=await reader.read();if(done)break;
      n+=value.length;
      if(n>524288){await reader.cancel();throw Error('配网页面解压后过大')}
      chunks.push(value);
    }
    content=new Uint8Array(await new Blob(chunks).arrayBuffer());
  }
  return {status:code,text:str.decode(content),head};
}
window.addEventListener('message',async event=>{
  const q=event.data, frame=activeFrame;
  if(!frame || event.source!==frame.contentWindow || event.origin!=='null' || q?.event!=='clock-query')return;
  if(!Number.isSafeInteger(q.id)||typeof q.body!=='string'||q.body.length>300)return;
  if(!(q.path==='/scan'&&q.method==='GET'||q.path==='/save'&&q.method==='POST'))return;
  const reply=values=>{if(frame===activeFrame)frame.contentWindow.postMessage({event:'clock-answer',id:q.id,...values},'*')};
  try{
    const res=await request(q.path,q.body,q.header);
    if(frame!==activeFrame)return;
    if(q.path==='/save' && res.status===200 && res.text==='OK')ack=true;
    reply({text:res.text,status:res.status});
  }catch(e){reply({error:e.message})}
});
/* 在虚拟手机上发起热点连接及门户探测。 */
async function join(reload=false){
  if(visiting||!state?.ap)return;
  if(state.paused){toast('请先继续仿真');return}
  const sid=++session;visiting=true;loaded=false;
  show('browser',false);show('home');$('homeErr').textContent='';
  phone(state);
  try{
    if(!reload) {
      await ask('connect',{password:$('apKey').value,quick:!manual});
      if(sid!==session)return;
      $('apKey').value='';
      if(state.udp) {
        const {data}=await request('dns');
        if(sid!==session)return;
        if(data.length<16||data.slice(-4).join('.')!=='192.168.4.1')throw Error('DNS 响应与热点地址不符');
        const probe=await request('/generate_204');
        if(sid!==session)return;
        if(probe.status!==302 || !/Location: http:\/\/192\.168\.4\.1\//i.test(probe.head))
          throw Error('未收到跳转，请手动打开网页');
      }
    }
    const page=await request('/');
    if(sid!==session)return;
    if(page.status!==200)throw Error('配网首页返回 HTTP '+page.status);
    const frame=document.createElement('iframe');
    frame.setAttribute('sandbox','allow-scripts');
    frame.setAttribute('referrerpolicy','no-referrer');frame.title='STM32 提供的配网页面';
    // 嵌入文档的 location.hostname 是只读属性。这里只替换配网页的主机名判断。
    const html=page.text.replace(/<!doctype html>/i,'').replace(/\b(?:(?:window|document|self)\.)?location\.hostname\b/g,"'192.168.4.1'");
    const csp="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'";
    frame.srcdoc='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><script>('+phoneBridge.toString()+')();<\/script>'+html;
    activeFrame=frame;loaded=true;visiting=false;
    $('portalBox').replaceChildren(frame);show('home',false);show('browser');
  }catch(e){
    if(sid!==session)return;
    visiting=false;loaded=false;$('homeErr').textContent=e.message;phone(state);
  }
}
$('connect').onclick=()=>join(state?.client);
$('refresh').onclick=()=>join(true);
$('back').onclick=()=>{clearSession();send('disconnect')};
sim.onmessage=({data:p})=>{
  if(p.generation!==generation)return;
  if(p.type==='state'){
    if(p.logs?.length){
      log.push(...p.logs);if(log.length>600)log=log.slice(-600);
      addRows(p.logs);
    }
    render(p.state,p.pixels);
  } else if(p.type==='response'){
    const item=requestMap.get(p.token);
    if(item){
      clearTimeout(item.timeout);requestMap.delete(p.token);
      if(p.error)item.reject(Error(p.error));else item.resolve(p);
    }else if(p.error && !p.token)toast(p.error);
  }
};
sim.onerror=e=>{
  $('errorMsg').textContent='运行线程出错，建议使用新版 Chrome 或 Edge。'+e.message;show('banner');
};
preset(3);
