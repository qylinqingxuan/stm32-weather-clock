// 向页面发送状态摘要。Flash 随当前仿真会话保存，存储器内容和热点密码由模拟器内部维护。
/* 解读 Flash 末两页的配网记录，用于在界面显示保存状态。 */
function slotsOf(board) {
  return [0xf800,0xfc00].map((offset,i)=>{
    const view=new DataView(board.flash.buffer,offset,164);
    // 版本决定校验和、提交标志的位置，界面只显示地址、序号和城市。
    const version=view.getUint16(4,true);
    const crcOffset=version===0x5703?160:116;
    const commit=view.getUint16(crcOffset+2,true)===0xa53c, schema=version===0x5702||version===0x5703;
    const seq=view.getUint32(0,true);
    let crc=65535;
    for(let n=0;n<crcOffset;n++){
      crc^=view.getUint8(n);
      for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xa001:0);
    }
    const valid=schema&&commit&&view.getUint16(crcOffset,true)===crc;
    return {name:'AB'[i],addr:hex(ROM+offset),valid,
      city:valid?str.decode(board.flash.subarray(offset+103,offset+115)):'',
      seq:valid?seq:0,empty:board.flash.subarray(offset,offset+crcOffset+4).every(x=>x===255)};
  });
}
let board=null,source=null,env={...defaults},speed=1,paused=false,hidden=false,err='',advance=0,frameAt=0,runTarget=0;
let last=performance.now(), generation=0,looping=false,logs=[],fastPause=false;
const send=event=>postMessage({...event,generation});
const emit=e=>{
  if(e.type==='log') {
    if(logs.length<120)logs.push(e);
  }else send(e);
};
/* 发布当前仿真状态；LCD 有变化时才复制像素缓冲。 */
function publish(force=false){
  if(!board)return;
  const now=performance.now(), b=board, lcd=b.lcd, r=b.radio;
  if(!force && now-frameAt<(lcd.dirty?42:135))return;
  frameAt=now;
  let pixels=null;
  if(lcd.dirty||force){pixels=lcd.pixels.slice();lcd.dirty=false}
  const slots=slotsOf(b);
  const state={
    ms:b.cycles/MS,err,paused,hidden,speed,advance:Math.max(0,(advance-b.cycles)/MS),
    pc:b.r[15],sp:b.r[13],lr:b.r[14],regs:Array.from(b.r),psr:b.xpsr(),irq:b.irqCount,
    breakpoint:b.breakpoint,hit:b.hit,
    stuck:b.stuck,unknown:b.unknown.size,ipsr:b.ipsr,steps:b.steps,cycles:b.cycles,rx:b.rxCount,tx:b.txCount,
    dht:b.dhtCount,rtc:b.rtc,spi:lcd.bytes,writes:lcd.writes,brightness:b.brightness,invert:lcd.invert,
    ap:r.server?r.ap:'',joined:r.joined,udp:r.udp,client:r.client,hosted:r.hosted,
    since:r.server?(b.cycles-r.serverSince)/MS:0,mode:r.mode,at:r.atCount,
    failed:r.failed,location:r.location,web:r.webCount,submitted:r.submitCount,scans:r.scanCount,
    weather:r.weatherCount,service:r.lastService,haveTime:r.haveTime,
    flash:b.flashWrites,erased:b.flashErases,latest:b.latestPage,slots,
    length:source.length,size:source.size,id:source.id,kind:source.kind,
    reset:source.reset,initialSp:source.sp,env
  };
  postMessage({type:'state',generation,state,pixels,logs},pixels?[pixels.buffer]:[]);
  logs=[];
}
/* 加载固件和选定的 Flash 内容，从复位向量重新运行。 */
function power(data,keep) {
  let flash=keep==='reset' ? board.flash.slice() : data.buf.slice();
  if(keep && board && data.length<=0xf800 && source.length<=0xf800)flash.set(board.flash.subarray(0xf800),0xf800);
  source=data;
  logs=[];board=new Board(flash,env,emit);
  err='';paused=false;advance=0;runTarget=0;last=performance.now();fastPause=false;
  publish(true);
}
function fail(ex) {
  err=(ex.message||String(ex))+' · PC 0x'+hex(board.pc);
  board.log('error',err);paused=true;advance=0;publish(true);
}
/* 根据速度和暂停状态推进模拟时钟，并定期同步界面。 */
function tick(){
  const time=performance.now(),delta=Math.max(0,Math.min(80,time-last));
  last=time;
  if(!paused && !hidden && !err && board){
    const b=board;
    try{
      runTarget=advance||Math.min(b.cycles+MS*speed*100,runTarget+MS*delta*speed);
      do {
        b.run(runTarget,50000);
        if(b.hit){
          paused=true;advance=0;runTarget=b.cycles;
          b.log('core','命中断点 0x'+hex(b.hit));
          publish(true);break;
        }
        b.radio.sweep();
      }while(b.cycles<runTarget && performance.now()-time<13);
      if(advance && b.cycles>=advance){
        advance=0;paused=fastPause;runTarget=b.cycles;
      }
      publish();
    }catch(ex){fail(ex)}
  }
  setTimeout(tick,paused||hidden?35:advance||board&&board.cycles<runTarget?0:8);
}
onmessage=({data:p})=>{
  try{
    if(p.cmd==='load'){
      const data=decodeImage(p.bytes,p.format);
      generation=p.generation;env={...env,...p.env};speed=p.speed||1;
      power(data,p.keep);
      if(!looping){looping=true;tick()}
      return;
    }
    if(!board || p.generation!==generation)return;
    const b=board;
    switch(p.cmd){
      case 'reset':
        generation=p.next;power(source,p.clear?false:'reset');board.breakpoint=p.breakpoint||0;break;
      case 'breakpoint':
        b.breakpoint=p.addr;b.hit=0;
        b.log('core',p.addr?'设置一次性断点 0x'+hex(p.addr):'已清除断点');break;
      case 'pause':paused=!paused;b.hit=0;advance=0;runTarget=b.cycles;last=performance.now();break;
      case 'visible':hidden=!p.visible;last=performance.now();break;
      case 'speed':speed=p.value;break;
      case 'fast':
        if(!advance)fastPause=paused;
        advance=b.cycles+p.ms*MS;b.hit=0;paused=false;break;
      case 'step':
        if(err)break;
        paused=true;advance=0;b.hit=0;
        if(!b.sleeping){try{b.run(b.cycles+1,1)}catch(ex){fail(ex)}}
        runTarget=b.cycles;break;
      case 'env':
        env={...env,...p.values};Object.assign(b.env,env);
        b.log('io','已更新仿真环境');break;
      case 'rtc':
        if(b.rtc<1600000000)throw Error('请先等固件校时成功');
        if(p.hour!=null){
          const day=Math.floor((b.rtc+28800)/86400);
          b.rtc=(day+(p.hour*3600<(b.rtc+28800)%86400?1:0))*86400+p.hour*3600-28800;
        }else b.rtc+=p.seconds;
        b.anchor=(b.rtc*1000-b.cycles/MS);b.env.hour=env.hour=-1;
        b.log('io','手动调整 RTC · '+new Date((b.rtc+28800)*1000).toISOString().slice(0,19).replace('T',' '));break;
      case 'disconnect':b.radio.disconnect();break;
      case 'connect':
        b.radio.connect(p.password,p.quick);send({type:'response',token:p.token,connected:true});break;
      case 'http':b.radio.request(p.token,p.path,p.body,p.header);break;
    }
    publish(true);
  }catch(ex){send({type:'response',token:p.token,error:ex.message})}
};
