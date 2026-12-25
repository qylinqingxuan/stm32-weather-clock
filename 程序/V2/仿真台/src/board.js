// 模拟两个工程使用的 STM32F103C8 外设。虚拟时间以 72 MHz 的时钟周期计数。
const MS=72000, SECOND=72000000, A=0x40010800, B=0x40010c00, SPI=0x40013000;
const UART=0x40004400, USART1=0x40013800, RCC=0x40021000, RTC=0x40002800;
const TIM=0x40000000, FMC=0x40022000, SYST=0xe000e010, DWT=0xe0001000;
const modeledBlocks=new Set([TIM,RTC,UART,0x40006c00,0x40007000,0x40010000,A,B,SPI,USART1,RCC,FMC]);
const defaults={temp:24,rh:56,outside:22,sky:0,failure:'normal',hour:-1};
/* Board —— 在 Cortex-M3 上接入本项目用到的 GPIO、串口、定时器及 Flash。 */
class Board extends CortexM3 {
  constructor(flash,env={},emit=()=>{}) {
    super(flash);
    this.env={...defaults,...env};
    this.emit=emit;
    this.lcd=new Display();
    this.breakpoint=0;this.hit=0;
    this.io=new Uint32Array(0x25000/4);
    this.sys=new Uint32Array(0x10000/4);
    this.io[(RCC-TIM)>>>2]=0x83;
    this.io[(FMC+16-TIM)>>>2]=0x80;
    this.io[(A-TIM)>>>2]=this.io[(B-TIM)>>>2]=0x44444444;
    this.sys[0xed00/4]=0x411fc231;
    this.vtor=ROM;
    this.systickAt=Infinity; this.systickFlag=0;
    this.dwtOffset=this.lastDwt=this.rtcStart=this.rtcBase=0;
    this.lines=[];this.serialAt=Infinity; this.rx=-1;this.rxCount=this.txCount=0;
    this.lastDhtLow=Infinity;this.dhtPulse=[];this.dhtCount=0;this.pulseI=0;this.dhtLast=-Infinity;
    this.unlocked=0;this.flashWrites=0;this.flashErases=0;this.latestPage=0;
    this.radio=new Radio(this);
    this.unknown=new Set();
    this.anchor=Date.now();
    this.uart1Bytes=0;
    this.log('core','复位向量 0x'+hex(this.r[15])+' · MSP 0x'+hex(this.r[13]));
  }
  log(channel,message){this.emit({type:'log',channel,message,ms:this.cycles/MS})}
  reg(a){return this.io[(a-TIM)>>>2]}
  setReg(a,x){this.io[(a-TIM)>>>2]=x}
  /* 记录未建模的外设地址，每个寄存器块只提示一次。 */
  observeBlock(p){
    const block=p&~1023;
    if(!modeledBlocks.has(block)&&!this.unknown.has(block)){
      this.unknown.add(block);
      this.log('error','外设 0x'+hex(block)+' 未建模，仅保留寄存器读写值');
    }
  }
  get rtc(){return (this.rtcBase+Math.floor((this.cycles-this.rtcStart)/SECOND))>>>0}
  set rtc(x){this.rtcStart=this.cycles;this.rtcBase=x>>>0}
  get brightness(){
    if(!this.lcd.visible || this.lcd.asleep)return 0;
    if((this.reg(TIM)&1) && (this.reg(TIM+32)&256))
      return Math.min(1,this.reg(TIM+0x3c)/(1+this.reg(TIM+0x2c)));
    return this.reg(B+12)&1024?1:0;
  }
  // 模块的应答字节通过 USART2 的状态和数据寄存器送入 MCU，并触发 38 号中断。
  enqueue(data,delay=1) {
    if(typeof data==='string')data=enc.encode(data);
    if(!data.length)return;
    const at=this.cycles+Math.round(delay*MS);
    if(this.lines.length>64)throw Error('串口输入积压');
    this.lines.push({data,at,i:0});
    if(this.lines.length===1)this.serialAt=at;
  }
  byteTicks(){return (this.reg(UART+8)&65535)*20||6250}
  /* 按串口时序把仿真 ESP 的数据送到 MCU，更新 USART2 中断。 */
  uartEvent() {
    if(this.rx<0 && this.lines.length){
      const q=this.lines[0];
      this.rx=q.data[q.i++];++this.rxCount;
      if(q.i>=q.data.length)this.lines.shift();
    }
    const cr=this.reg(UART+12);
    if(this.rx>=0 && !this.ipsr && !this.primask && (cr&0x2024)===0x2024 && (this.sys[0xe104/4]&64)) {
      this.serialAt=Infinity;this.exception(54);
    }else this.serialAt=this.cycles+32;
  }
  /* 按虚拟时间安排 DHT11 的响应脉冲。 */
  beginDht() {
    const {rh,temp,failure}=this.env;
    this.dhtPulse.length=0;this.pulseI=0;
    if(failure==='dht')return;
    const frame=[rh,0,temp,0,(rh+temp)&255];
    let at=this.cycles;
    const edge=us=>this.dhtPulse.push(at+=us*72);
    edge(20);edge(80);edge(80);
    for(const v of frame)for(let bit=7;bit>=0;--bit){edge(50);edge(v&(1<<bit)?70:27)}
    edge(50);
    this.dhtLast=this.cycles;
    if(this.dhtCount++===0)this.log('io','PA6 · DHT11 开始响应');
  }
  /* 处理端口输出，提取 LCD、DHT 等外设信号变化。 */
  gpio(base,x) {
    const old=this.reg(base+12);
    this.setReg(base+12,x&65535);
    if(base===A) {
      if(!(x&64)) {
        if(old&64 || !Number.isFinite(this.lastDhtLow))this.lastDhtLow=this.cycles;
      } else if(!(old&64)){
        if(this.cycles-this.lastDhtLow>=17*MS)this.beginDht();
        this.lastDhtLow=Infinity;
      }
    } else if(base===B && (old&1) && !(x&1))this.lcd.reset();
  }
  pin6() {
    if(this.reg(A)&0x03000000)return this.reg(A+12)&64;
    while(this.pulseI<this.dhtPulse.length && this.cycles>=this.dhtPulse[this.pulseI])++this.pulseI;
    return this.pulseI&1?0:64;
  }
  program(a,x,w) {
    const i=a-ROM;
    if(i<0 || i+w>FLASH_SIZE)throw Error('Flash 写入越界');
    if((this.reg(FMC+16)&129)!==1 || w!==2 || (i&1) || this.env.failure==='flash'){
      this.setReg(FMC+12,this.reg(FMC+12)|16);return;
    }
    if(this.romView.getUint16(i,true)!==65535 && x!==0) {
      this.setReg(FMC+12,this.reg(FMC+12)|4);return;
    }
    this.romView.setUint16(i,x,true);
    this.setReg(FMC+12,this.reg(FMC+12)|32);
    this.flashWrites++;this.cycles+=2880;
    if((i&1023)===118 && x===0xa53c){
      this.latestPage=a-118;
      this.log('flash','写入提交标记 · 0x'+hex(this.latestPage)+' · 120 B');
    }
  }
  /* 模拟 MCU 的 Flash 控制器，包括页擦除和状态位。 */
  flashCtrl(x) {
    if(this.reg(FMC+16)&128)return;
    if((x&0x42)===0x42) {
      const i=(this.reg(FMC+20)-ROM)&~1023;
      if(i<0 || i>=FLASH_SIZE || this.env.failure==='flash'){
        this.setReg(FMC+12,this.reg(FMC+12)|16);
        this.log('error','Flash 擦除失败');
      }else {
        this.flash.fill(255,i,i+1024);this.flashErases++;this.cycles+=MS*20;
        this.setReg(FMC+12,this.reg(FMC+12)|32);
        this.log('flash','擦除 1 KB · 0x'+hex(ROM+i));
      }
    }
    this.setReg(FMC+16,x&~64);
  }
  /* 推进虚拟时间，分发期间到期的外设事件。 */
  advance(to){
    this.cycles=Math.max(this.cycles,Math.min(to,this.until,this.serialAt));
  }
  readSys(a){
    switch(a){
      case DWT+4:{
        if(!(this.sys[0x1000/4]&1))return this.dwtOffset;
        // 缩短两次测量之间的轮询等待，保留 DHT11 单次通信的短脉冲时序。
        if(this.cycles-this.lastDwt<MS/10 && this.cycles-this.dhtLast>MS*6)
          this.advance(this.cycles+MS/4);
        this.lastDwt=this.cycles;
        return (this.cycles+this.dwtOffset)>>>0;
      }
      case SYST:{
        const ctrl=this.sys[0xe010/4];
        if((ctrl&3)===1 && !this.ipsr && this.systickAt>this.cycles)this.advance(this.systickAt);
        if(this.cycles>=this.systickAt)this.tickTimer();
        const value=ctrl|this.systickFlag;
        this.systickFlag=0;return value;
      }
      case SYST+8:return this.systickAt===Infinity?0:Math.max(0,Math.floor((this.systickAt-this.cycles)/(this.sys[0xe010/4]&4?1:8)));
      case 0xe000ed08:return this.vtor;
    }
    return this.sys[(a&65535)>>>2];
  }
  timerPeriod(){return ((this.sys[0xe014/4]&0xffffff)+1)*(this.sys[0xe010/4]&4?1:8)}
  tickTimer(){
    if(!Number.isFinite(this.systickAt))return;
    this.systickAt+=(1+Math.floor((this.cycles-this.systickAt)/this.timerPeriod()))*this.timerPeriod();
    this.systickFlag=65536;
    if((this.sys[0xe010/4]&2) && !this.ipsr&&!this.primask)this.exception(15);
  }
  writeSys(a,x) {
    const i=(a&65535)>>>2;
    if(a>=0xe000e100 && a<0xe000e180){this.sys[i]|=x;return}
    if(a>=0xe000e180 && a<0xe000e200){this.sys[i-32]&=~x;return}
    switch(a) {
      case 0xe000ed08:this.vtor=x&~127;break;
      case SYST:
        this.sys[i]=x&7;
        this.systickAt=x&1?this.cycles+this.timerPeriod():Infinity;return;
      case SYST+4:x&=0xffffff;break;
      case SYST+8:
        this.systickFlag=0;
        if(this.sys[0xe010/4]&1)this.systickAt=this.cycles+this.timerPeriod();
        break;
      case DWT:
        if(!(this.sys[i]&1) && x&1)this.dwtOffset-=this.cycles;
        if(this.sys[i]&1 && !(x&1))this.dwtOffset+=this.cycles;
        break;
      case DWT+4:this.dwtOffset=x-(this.sys[0x1000/4]&1?this.cycles:0);break;
    }
    this.sys[i]=x;
  }
  ioRead(a,w) {
    if(a>=0x42000000 && a<0x424a0000){
      const offset=a-0x42000000;
      return (this.ioRead(TIM+(offset>>>5),1)>>>((offset>>>2)&7))&1;
    }
    const p=(a&~3)>>>0;
    let x;
    if(p>=0xe0000000 && p<0xe0010000)x=this.readSys(p);
    else if(p===0x1ffff7e0)x=64;
    else if(p===0xe0042000)x=0x20036410;
    else if(p<TIM || p>=TIM+0x25000)throw Error('读取未映射的地址 0x'+hex(a));
    else switch(p) {
      case RCC:x=this.reg(p);x=(x&~0x02020002)|((x&0x01010001)<<1);break;
      case RCC+4:x=this.reg(p);x=(x&~12)|((x&3)<<2);break;
      case RCC+32:case RCC+36:x=this.reg(p);x=(x&~2)|((x&1)<<1);break;
      case RTC+4:x=this.reg(p)|40;break;
      case RTC+24:x=this.rtc>>>16;break;case RTC+28:x=this.rtc&65535;break;
      case A+8:x=(this.reg(A+12)&~64)|this.pin6();break;
      case B+8:x=this.reg(B+12);break;
      case USART1:x=0xc0;break;
      case UART:x=0xc0|(this.rx<0?0:32);break;
      case UART+4:
        x=this.rx<0?0:this.rx;
        if(this.rx>=0){
          this.rx=-1;
          this.serialAt=this.lines.length?Math.max(this.cycles+this.byteTicks(),this.lines[0].at):Infinity;
        }
        break;
      case SPI+8:x=2;break;
      default:this.observeBlock(p);x=this.reg(p);
    }
    return w===4?x>>>0:(x>>>((a&3)*8))&(w===1?255:65535);
  }
  ioWrite(a,x,w) {
    if(a>=ROM && a<ROM+FLASH_SIZE){this.program(a,x,w);return}
    if(a>=0x42000000 && a<0x424a0000){
      const offset=a-0x42000000,addr=TIM+(offset>>>5),bit=1<<((offset>>>2)&7);
      this.ioWrite(addr,(this.ioRead(addr,1)&~bit)|(x&1?bit:0),1);return;
    }
    const p=(a&~3)>>>0;
    if(w<4) {
      const shift=(a&3)*8,mask=(w===1?255:65535)<<shift;
      const prev=p>=0xe0000000?this.sys[(p&65535)>>>2]:this.reg(p);
      x=((prev&~mask)|((x<<shift)&mask))>>>0;
    }
    if(p>=0xe0000000 && p<0xe0010000){this.writeSys(p,x);return}
    if(p<TIM || p>=TIM+0x25000)throw Error('写入未映射的地址 0x'+hex(a));
    switch(p){
      case A+12:case B+12:this.gpio(p-12,x);break;
      case A+16:case B+16:this.gpio(p-16,(this.reg(p-4)|x)&~(x>>>16));break;
      case A+20:case B+20:this.gpio(p-20,this.reg(p-8)&~x);break;
      case SPI+12:
        if((this.reg(SPI)&64) && !(this.reg(A+12)&16) && (this.reg(B+12)&1)) {
          const dc=this.reg(B+12)&2;
          if(this.reg(SPI)&2048)this.lcd.spi(dc,(x>>>8)&255);
          this.lcd.spi(dc,x&255);
          this.cycles+=8*(2<<((this.reg(SPI)>>>3)&7));
        }
        break;
      case UART+4:
        if((this.reg(UART+12)&0x2008)===0x2008){
          this.cycles+=this.byteTicks(); ++this.txCount; this.radio.send(x&255);
        }
        break;
      case UART:if(!(x&32) && this.rx>=0)this.ioRead(UART+4,2);break;
      case USART1+4:++this.uart1Bytes;break;
      case RTC+24:this.rtc=(this.rtc&65535)|(x<<16);break;
      case RTC+28:
        this.rtc=(this.rtc&0xffff0000)|(x&65535);
        this.log('io','RTC 写入 · '+new Date((this.rtc+28800)*1000).toISOString().slice(0,19).replace('T',' '));break;
      case FMC+4:
        if(x===0x45670123)this.unlocked=1;
        else {
          if(this.unlocked && x===0xcdef89ab)this.setReg(FMC+16,this.reg(FMC+16)&~128);
          this.unlocked=0;
        }
        break;
      case FMC+12:this.setReg(p,this.reg(p)&~x);break;
      case FMC+16:this.flashCtrl(x);break;
      default:this.observeBlock(p);this.setReg(p,x);
    }
  }
  // 运行到指定虚拟时刻或达到指令上限，防止固件忙等时界面失去响应。
  /* 执行固件到指定时刻或指令预算，供 Worker 分批调度。 */
  run(until,limit=120000) {
    this.until=until;
    const stop=this.steps+limit;
    while(this.cycles<until && this.steps<stop) {
      if(this.cycles>=this.serialAt)this.uartEvent();
      if(this.cycles>=this.systickAt && this.sys[0xe010/4]&2)this.tickTimer();
      if(this.sleeping){
        const wake=Math.min(this.serialAt,this.sys[0xe010/4]&2?this.systickAt:Infinity,until);
        this.cycles=Math.max(this.cycles+1,wake);continue;
      }
      if(this.breakpoint && this.r[15]===this.breakpoint){
        this.hit=this.breakpoint;this.breakpoint=0;return;
      }
      this.step();
    }
  }
}
