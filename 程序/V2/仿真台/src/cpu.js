// 在一个浏览器工作线程中模拟 Cortex-M3 的 Thumb 和 Thumb-2 指令。
// 条件标志、指令地址和异常栈帧按处理器规则更新，指令耗时为估算值。
/* CortexM3 —— 保存寄存器、状态标志和存储器，执行本工程用到的 Thumb 指令。 */
class CortexM3 {
  constructor(flash) {
    this.flash=flash;
    this.rom16=new Uint16Array(flash.buffer,flash.byteOffset,flash.length/2);
    this.romView=new DataView(flash.buffer,flash.byteOffset,flash.length);
    this.ram=new Uint8Array(SRAM_SIZE);
    this.ramView=new DataView(this.ram.buffer);
    this.r=new Uint32Array(16);
    this.r[13]=this.romView.getUint32(0,true);
    this.r[14]=0xffffffff;
    this.r[15]=this.romView.getUint32(4,true)&~1;
    this.n=this.z=this.c=this.v=this.it=this.primask=this.ipsr=this.psp=0;
    this.pc=this.r[15];
    this.steps=this.cycles=this.irqCount=0;
    this.until=Infinity;
    this.sleeping=false;
    this.stuck=0;
    this.exclusive=-1;
  }
  /* 按 8、16 或 32 位读取，外设地址交给板级模型。 */
  rd(a,w=4) {
    a>>>=0;
    const i=a-RAM;
    if (i>=0 && i+w<=SRAM_SIZE) return w===4?this.ramView.getUint32(i,true):w===2?this.ramView.getUint16(i,true):this.ram[i];
    const j=a<FLASH_SIZE?a:a-ROM;
    if(j>=0 && j+w<=FLASH_SIZE) return w===4?this.romView.getUint32(j,true):w===2?this.romView.getUint16(j,true):this.flash[j];
    if(a>=0x22000000 && a<0x22100000) return (this.rd(RAM+((a-0x22000000)>>>5),1)>>>((a>>>2)&7))&1;
    return this.ioRead(a,w)>>>0;
  }
  /* 按地址和访问宽度写入 RAM、Flash 或外设。 */
  wr(a,x,w=4) {
    a>>>=0;
    const i=a-RAM;
    if(i>=0 && i+w<=SRAM_SIZE) {
      if(w===4)this.ramView.setUint32(i,x,true);
      else if(w===2)this.ramView.setUint16(i,x,true);
      else this.ram[i]=x;
    } else if(a>=0x22000000 && a<0x22100000) {
      const j=RAM+((a-0x22000000)>>>5),bit=1<<((a>>>2)&7);
      this.wr(j,(this.rd(j,1)&~bit)|(x&1?bit:0),1);
    } else this.ioWrite(a,x>>>0,w);
  }
  nz(x) { this.n=x>>>31; this.z=+( (x|0)===0 ); return x>>>0 }
  add(a,b,carry,flags) {
    const s=(a>>>0)+(b>>>0)+carry;
    if (flags) {
      this.c=+(s>4294967295);
      this.v=(~(a^b)&(a^s))>>>31;
      return this.nz(s);
    }
    return s>>>0;
  }
  shift(a,k,d,flags,imm=false) {
    a>>>=0;
    if(!d && imm && (k===1||k===2)) d=32;
    if(!d) {
      if(imm && k===3) {
        const c=this.c;
        if(flags)this.c=a&1;
        return ((a>>>1)|(c<<31))>>>0;
      }
      return a;
    }
    switch(k) {
      case 0: if(flags)this.c=d>32?0:(a>>>(32-d))&1; return d>=32?0:(a<<d)>>>0;
      case 1: if(flags)this.c=d>32?0:(a>>>(d-1))&1; return d>=32?0:a>>>d;
      case 2: if(flags)this.c=(a>>>Math.min(d-1,31))&1; return (a>>Math.min(d,31))>>>0;
      case 3: if(flags)this.c=(a>>>(d-1))&1; return ((a>>>d)|(a<<(32-d)))>>>0;
    }
  }
  cond(k) {
    let v;
    switch(k>>1) {
      case 0:v=this.z;break; case 1:v=this.c;break; case 2:v=this.n;break; case 3:v=this.v;break;
      case 4:v=this.c&!this.z;break; case 5:v=+(this.n===this.v);break;
      case 6:v=+(!this.z&&this.n===this.v);break; default:return k===14;
    }
    return v!==(k&1);
  }
  xpsr() {
    return ((this.n<<31)|(this.z<<30)|(this.c<<29)|(this.v<<28)|0x01000000|
       (this.it&3)<<25|(this.it&0xfc)<<8|this.ipsr)>>>0;
  }
  setFlags(f) {this.n=f>>>31; this.z=(f>>>30)&1; this.c=(f>>>29)&1; this.v=(f>>>28)&1}
  /* 按 Cortex-M3 异常入口规则压栈，并从向量表取得入口。 */
  exception(vector) {
    const r=this.r, handler=this.rd(this.vtor+4*vector);
    if(!(handler&1)) throw Error('中断向量 '+vector+' 无效');
    const pad=r[13]&4, sp=(r[13]-32)&~7;
    for(let i=0;i<4;i++)this.wr(sp+4*i,r[i]);
    this.wr(sp+16,r[12]); this.wr(sp+20,r[14]); this.wr(sp+24,r[15]);
    this.wr(sp+28,this.xpsr()|(pad?512:0));
    r[13]=sp; r[14]=0xfffffff9; r[15]=handler&~1;
    this.ipsr=vector; this.it=0; this.irqCount++; this.cycles+=12;
    this.sleeping=false; this.exclusive=-1;
  }
  /* 处理分支，也处理异常返回时的寄存器恢复。 */
  branch(x) {
    x>>>=0;
    if(x===0xfffffff9 && this.ipsr) {
      const r=this.r, sp=r[13], f=this.rd(sp+28);
      for(let i=0;i<4;i++)r[i]=this.rd(sp+i*4);
      r[12]=this.rd(sp+16); r[14]=this.rd(sp+20); r[15]=this.rd(sp+24)&~1;
      r[13]=sp+32+((f&512)?4:0); this.setFlags(f);
      this.it=((f>>25)&3)|((f>>8)&252); this.ipsr=f&511; this.cycles+=12;
      return;
    }
    if(!(x&1))throw Error('跳转目标不是 Thumb 地址 0x'+hex(x));
    this.r[15]=x&~1;
  }
  // 入栈、出栈及地址递增或递减的多寄存器传送共用此函数。
  /* 按寄存器掩码执行多寄存器传送，按指令指定的模式写回基址。 */
  multi(n,mask,load,db,wb) {
    const r=this.r,base=r[n];
    let cnt=0, m=mask;
    while(m){cnt++;m&=m-1}
    let a=db?base-cnt*4:base, pc=-1;
    for(let i=0;i<16;i++)if(mask&(1<<i)) {
      if(load){const y=this.rd(a);if(i===15)pc=y;else r[i]=y}
      else this.wr(a,r[i]);
      a+=4;
    }
    if(wb && !(load && mask&(1<<n)))r[n]=db?base-cnt*4:a;
    if(pc!==-1)this.branch(pc);
    this.cycles+=cnt;
  }
  bad(h,l) {
    throw Error('未实现指令 '+hex(h,4)+(l==null?'':' '+hex(l,4)));
  }
  /* 取出下一条指令，判断宽度及条件，再更新处理器状态。 */
  step() {
    const r=this.r, pc=this.pc=r[15];
    let h,l;
    if (pc>=ROM && pc<ROM+FLASH_SIZE) h=this.rom16[(pc-ROM)>>>1];
    else if(pc<FLASH_SIZE || (pc>=RAM && pc<RAM+SRAM_SIZE)) h=this.rd(pc,2);
    else throw Error('取指超出 Flash / SRAM 范围');
    const wide=h>=0xe800;
    r[15]=pc+(wide?4:2);
    this.steps++; this.cycles+=2;
    const f=!this.it;
    if(!f) {
      const yes=this.cond(this.it>>>4);
      this.it=(this.it&7)?((this.it&0xe0)|((this.it<<1)&31)):0;
      if(!yes)return;
    }
    if(wide) {
      l=pc>=ROM && pc<ROM+FLASH_SIZE-2?this.rom16[((pc-ROM)>>>1)+1]:this.rd(pc+2,2);
      this.wide(h,l,pc);
      return;
    }
    const d=h&7,n=(h>>>3)&7,m=(h>>>6)&7,t=(h>>>8)&7;
    let a,b,x,y,k;
    if(h<0x1800) {
      x=this.shift(r[n],h>>>11,(h>>>6)&31,f,true);
      r[d]=f?this.nz(x):x;
    } else if(h<0x2000) {
      b=h&0x400?m:r[m];
      r[d]=h&0x200?this.add(r[n],~b,1,f):this.add(r[n],b,0,f);
    } else if(h<0x4000) {
      a=r[t];b=h&255;
      switch((h>>>11)&3){
        case 0:r[t]=f?this.nz(b):b;break;
        case 1:this.add(a,~b,1,true);break;
        case 2:r[t]=this.add(a,b,0,f);break;
        case 3:r[t]=this.add(a,~b,1,f);break;
      }
    } else if(h<0x4400) {
      a=r[d];b=r[n];k=(h>>>6)&15;
      switch(k){
        case 0:x=a&b;break; case 1:x=a^b;break;
        case 2:case 3:case 4:x=this.shift(a,k-2,b&255,f);break;
        case 5:r[d]=this.add(a,b,this.c,f);return;
        case 6:r[d]=this.add(a,~b,this.c,f);return;
        case 7:x=this.shift(a,3,b&255,f);break;
        case 8:this.nz(a&b);return;case 9:r[d]=this.add(0,~b,1,f);return;
        case 10:this.add(a,~b,1,true);return;case 11:this.add(a,b,0,true);return;
        case 12:x=a|b;break;case 13:x=Math.imul(a,b);break;
        case 14:x=a&~b;break;case 15:x=~b;
      }
      r[d]=f?this.nz(x):x;
    } else if(h<0x4800) {
      const rd=d|((h>>>4)&8), rm=(h>>>3)&15;
      a=rd===15?pc+4:r[rd];b=rm===15?pc+4:r[rm];
      switch(t&3) {
        case 0:r[rd]=rd===15?(a+b)&~1:a+b;break;
        case 1:this.add(a,~b,1,true);break;
        case 2:r[rd]=rd===15?b&~1:b;break;
        case 3:if(h&128)r[14]=(pc+2)|1;this.branch(b);break;
      }
    } else if(h<0x5000) {
      r[t]=this.rd(((pc+4)&~3)+4*(h&255));
    } else if(h<0x6000) {
      a=r[n]+r[m];
      switch((h>>>9)&7) {
        case 0:this.wr(a,r[d]);break;case 1:this.wr(a,r[d],2);break;case 2:this.wr(a,r[d],1);break;
        case 3:r[d]=this.rd(a,1)<<24>>24;break;case 4:r[d]=this.rd(a);break;
        case 5:r[d]=this.rd(a,2);break;case 6:r[d]=this.rd(a,1);break;case 7:r[d]=this.rd(a,2)<<16>>16;
      }
    } else if(h<0x9000) {
      const w=h<0x7000?4:h<0x8000?1:2;
      a=r[n]+((h>>>6)&31)*w;
      if(h&0x800)r[d]=this.rd(a,w);else this.wr(a,r[d],w);
    } else if(h<0xa000) {
      a=r[13]+4*(h&255);
      if(h&0x800)r[t]=this.rd(a);else this.wr(a,r[t]);
    } else if(h<0xb000) r[t]=(h&0x800?r[13]:(pc+4)&~3)+4*(h&255);
    else if(h<0xc000) {
      if((h&0xff00)===0xb000) r[13]+=(h&128?-4:4)*(h&127);
      else if((h&0xf500)===0xb100) {
        if((r[d]!==0)===!!(h&0x800))r[15]=pc+4+((h>>>2)&0x3e)+((h>>>3)&0x40);
      } else if((h&0xff00)===0xb200) {
        b=r[n];
        switch((h>>>6)&3){
          case 0:r[d]=b<<16>>16;break; case 1:r[d]=b<<24>>24;break;
          case 2:r[d]=b&65535;break;case 3:r[d]=b&255;
        }
      } else if((h&0xf600)===0xb400) {
        const pop=!!(h&0x800);
        this.multi(13,(h&255)|(h&256?(pop?32768:16384):0),pop,!pop,true);
      } else if((h&0xffe8)===0xb660) {
        if(h&2)this.primask=(h>>4)&1;
      } else if((h&0xff00)===0xba00) {
        b=r[n];x=((b&0xff00ff)<<8)|((b>>>8)&0xff00ff);
        switch((h>>>6)&3) {
          case 0:r[d]=(x<<16)|(x>>>16);break; case 1:r[d]=x;break;
          case 3:r[d]=x<<16>>16;break; default:this.bad(h);
        }
      } else if((h&0xff00)===0xbf00) {
        if(h&15)this.it=h&255;
        else if((h&255)===0x30||(h&255)===0x20)this.sleeping=true;
      } else if((h&0xff00)===0xbe00)throw Error('固件执行了 BKPT 断点');
      else this.bad(h);
    } else if(h<0xd000) this.multi(t,h&255,!!(h&0x800),false,true);
    else if(h<0xe000) {
      k=(h>>>8)&15;
      if(k===15)this.exception(11);
      else if(k===14)this.bad(h);
      else if(this.cond(k))r[15]=pc+4+(h<<24>>23);
    } else {
      r[15]=pc+4+(h<<21>>20);
      if(h===0xe7fe) {this.stuck=pc;this.sleeping=true}
    }
  }
  /* 译码并运行项目使用的 32 位 Thumb-2 指令。 */
  wide(h,l,pc) {
    const r=this.r,n=h&15,d=(l>>>8)&15,m=l&15,t=l>>>12;
    const a=n===15?pc+4:r[n],b=r[m],base=n===15?(pc+4)&~3:r[n];
    const sh=((l>>>10)&28)|((l>>>6)&3),imm=((h&1024)<<1)|((l>>4)&0x700)|(l&255);
    let x,y,k,z;
    if((h&0xfe40)===0xe800) {
      this.multi(n,l,!!(h&16),!!(h&256),!!(h&32));return;
    }
    if((h&0xfff0)===0xe8d0 && (l&0xffe0)===0xf000) {
      const w=l&16?2:1;
      r[15]=pc+4+2*this.rd(a+b*w,w);return;
    }
    if((h&0xffe0)===0xe840) {
      x=(a+(l&255)*4)>>>0;
      if(h&16){r[t]=this.rd(x);this.exclusive=x}
      else {r[d]=+(this.exclusive!==x);if(!r[d])this.wr(x,r[t]);this.exclusive=-1}
      return;
    }
    if((h&0xfe40)===0xe840 && (h&0x120)) {
      y=base+(h&128?4:-4)*(l&255);
      x=h&256?y:base;
      if(h&16){r[t]=this.rd(x);r[d]=this.rd(x+4)}
      else {this.wr(x,r[t]);this.wr(x+4,r[d])}
      if(h&32)r[n]=y;
      return;
    }
    if((h&0xf800)===0xf000 && (l&0x8000)){
      if(h===0xf3ef && t===8) {
        switch(l&255) {
          case 0:case 1:case 2:case 3:r[d]=this.xpsr();break;
          case 5:r[d]=this.ipsr;break;case 8:r[d]=r[13];break;
          case 9:r[d]=this.psp;break;case 16:r[d]=this.primask;break;
          case 20:r[d]=0;break;default:this.bad(h,l);
        }
        return;
      }
      if((h&0xfff0)===0xf380 && (l&0xff00)===0x8800){
        switch(l&255){
          case 0:this.setFlags(a);break; case 8:r[13]=a&~3;break;
          case 9:this.psp=a&~3;break;case 16:this.primask=a&1;break;
          default:this.bad(h,l);
        }
        return;
      }
      if(h===0xf3bf && (l&0xff00)===0x8f00) {
        if((l&0xf0)===0x20)this.exclusive=-1;
        else if(![4,5,6].includes(l>>4&15))this.bad(h,l);
        return;
      }
      if(h===0xf3af && (l&0xfff0)===0x8000)return;
      const s=(h>>>10)&1,j1=(l>>>13)&1,j2=(l>>>11)&1;
      if((l&0xd000)===0x8000) {
        k=(h>>>6)&15;
        if(k>13)this.bad(h,l);
        if(this.cond(k))r[15]=pc+4+((-s<<20)|(j2<<19)|(j1<<18)|((h&63)<<12)|((l&2047)<<1));
      }else if(l&0x1000) {
        if(l&0x4000)r[14]=(pc+4)|1;
        r[15]=pc+4+((-s<<24)|((j1^s^1)<<23)|((j2^s^1)<<22)|((h&1023)<<12)|((l&2047)<<1));
      }else this.bad(h,l);
      return;
    }
    if((h&0xfe00)===0xea00 || (h&0xfa00)===0xf000) {
      const op=(h>>>5)&15, s=!!(h&16),log=s && op<8;
      if((h&0xfe00)===0xea00)y=this.shift(b,(l>>>4)&3,sh,log,true);
      else {
        const c=imm&255;
        if(imm<1024)y=[c,c*0x10001,c*0x1000100,c*0x1010101][imm>>>8];
        else y=this.shift(128|(imm&127),3,imm>>>7,log);
      }
      switch(op) {
        case 0:x=a&y;break; case 1:x=a&~y;break; case 2:x=n===15?y:a|y;break;
        case 3:x=n===15?~y:a|~y;break;case 4:x=a^y;break;
        case 8:x=this.add(a,y,0,s);break;case 10:x=this.add(a,y,this.c,s);break;
        case 11:x=this.add(a,~y,this.c,s);break;case 13:x=this.add(a,~y,1,s);break;
        case 14:x=this.add(y,~a,1,s);break;default:this.bad(h,l);
      }
      if(log)this.nz(x);
      if(d!==15)r[d]=x;
      else if(!s)this.bad(h,l);
      return;
    }
    if((h&0xfa00)===0xf200) {
      switch(h&0xfbf0) {
        case 0xf200:r[d]=base+imm;return;
        case 0xf2a0:r[d]=base-imm;return;
        case 0xf240:r[d]=(n<<12)|imm;return;
        case 0xf2c0:r[d]=(((n<<12)|imm)<<16)|(r[d]&65535);return;
        case 0xf340:case 0xf3c0:
          k=31-(l&31);
          r[d]=h&128?((a>>>sh)<<k)>>>k:((a>>>sh)<<k)>>k;return;
        case 0xf360:
          k=(l&31)-sh+1;
          if(k<=0)this.bad(h,l);
          y=(0xffffffff>>>(32-k))<<sh;
          r[d]=(r[d]&~y)|((n===15?0:a<<sh)&y);return;
        default:this.bad(h,l);
      }
    }
    if((h&0xfe00)===0xf800){
      const size=(h>>>5)&3, w=1<<size, load=!!(h&16),signed=h&256;
      if(size===3 || (!load && signed))this.bad(h,l);
      if(n===15)x=base+(h&128?1:-1)*(l&4095);
      else if(h&128)x=base+(l&4095);
      else if(l&2048){
        y=base+(l&512?1:-1)*(l&255);
        x=l&1024?y:base;
        if(l&256)r[n]=y;
      }else x=base+(b<<((l>>4)&3));
      if(load){
        if(t===15 && w<4)return; // 预取提示。
        y=this.rd(x,w);
        if(signed)y=w===1?y<<24>>24:y<<16>>16;
        if(t===15)this.branch(y);else r[t]=y;
      }else this.wr(x,r[t],w);
      return;
    }
    if((h&0xff00)===0xfa00) {
      k=(h>>>4)&15;
      if(k<8 && !(l&0xf0)) {
        x=this.shift(a,k>>>1,b&255,k&1);
        r[d]=k&1?this.nz(x):x;return;
      }
      if((l&0xc0)===0x80 && (k===0||k===1||k===4||k===5)) {
        x=this.shift(b,3,(l>>>1)&24,false);
        y=k===0?x<<16>>16:k===1?x&65535:k===4?x<<24>>24:x&255;
        r[d]=(n===15?0:a)+y;return;
      }
      if((l&0xf0)===0x80 && k===11){r[d]=Math.clz32(b);return}
      if(k===9 && (l&0xc0)===0x80){
        x=((b&0xff00ff)<<8)|((b>>>8)&0xff00ff);
        switch((l>>>4)&3) {
          case 0:r[d]=(x<<16)|(x>>>16);break;case 1:r[d]=x;break;
          case 2:y=0;for(let i=0;i<32;i++)y=y<<1|((b>>>i)&1);r[d]=y;break;
          case 3:r[d]=x<<16>>16;
        }
        return;
      }
    }
    if((h&0xff00)===0xfb00) {
      k=h>>>4&15;
      if(!k && (l&0xe0)===0){
        x=Math.imul(a,b); y=t===15?0:r[t];
        r[d]=l&16?y-x:y+x;return;
      }
      if((k===9||k===11)&&(l&0xf0f0)===0xf0f0){
        r[d]=!b?0:k===9?Math.trunc((a|0)/(b|0)):Math.floor(a/b);return;
      }
      if((k===8||k===10||k===12||k===14) && !(l&0xf0)){
        const sign=!(k&2);
        let prod=BigInt(sign?a|0:a)*BigInt(sign?b|0:b);
        if(k>=12)prod+=(BigInt(r[d])<<32n)|BigInt(r[t]);
        r[t]=Number(prod&0xffffffffn);r[d]=Number((prod>>32n)&0xffffffffn);return;
      }
    }
    this.bad(h,l);
  }
}
