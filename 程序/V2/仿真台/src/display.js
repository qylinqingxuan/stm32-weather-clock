// 模拟只写的 ST7735。字体、图标和时钟画面由固件通过 SPI 写入。
// 工程竖屏使用 MADCTL 0xC0，地址窗口按这个方向换算偏移。
/* Display —— 根据 ST7735 指令和 SPI 数据更新 128×160 像素缓冲。 */
class Display {
  constructor() {
    this.pixels=new Uint16Array(128*160);
    this.bytes=this.writes=0;
    this.reset();
  }
  reset() {
    this.command=0;
    this.x=this.y=this.x0=this.y0=0;
    this.x1=127;this.y1=159;
    this.visible=false;this.asleep=true;this.invert=false;
    this.mode=0xc0;this.format=5;
    this.n=this.value=0;
    this.pixels.fill(0);this.dirty=true;
  }
  /* dc 为 0 时接收命令，为 1 时接收窗口参数或 RGB565 颜色数据。 */
  spi(dc,data) {
    ++this.bytes;
    if(!dc) {
      this.command=data;
      this.n=this.value=0;
      switch(data){
        case 0x01:this.reset();break;
        case 0x10:this.asleep=true;break;
        case 0x11:this.asleep=false;break;
        case 0x20:this.invert=false;break;
        case 0x21:this.invert=true;break;
        case 0x28:this.visible=false;break;
        case 0x29:this.visible=true;break;
        case 0x2c:this.x=this.x0; this.y=this.y0;break;
      }
      return;
    }
    const c=this.command;
    if(c===0x2c || c===0x3c) {
      this.value=(this.value<<8)|data;
      if(++this.n!==(this.format===6?3:2))return;
      let rgb=this.value;
      if(this.format===6)rgb=((rgb>>>8)&0xf800)|((rgb>>>5)&0x7e0)|((rgb>>>3)&31);
      this.n=this.value=0;
      let x=this.x, y=this.y;
      if(this.mode&32){x=this.y;y=this.x}
      if(!(this.mode&64))x=127-x;
      if(!(this.mode&128))y=159-y;
      if(this.mode&8)rgb=((rgb&31)<<11)|(rgb&0x7e0)|(rgb>>>11);
      ++this.writes;
      if(x>=0 && x<128 && y>=0 && y<160) {
        const pos=y*128+x;
        if(this.pixels[pos]!==rgb){this.pixels[pos]=rgb;this.dirty=true}
      }
      if(++this.x>this.x1){ this.x=this.x0; if(++this.y>this.y1)this.y=this.y0 }
    } else if(c===0x2a || c===0x2b) {
      this.value=(this.value<<8)|data;
      if(++this.n===4){
        if(c===0x2a){this.x0=this.value>>>16;this.x1=this.value&65535}
        else {this.y0=this.value>>>16;this.y1=this.value&65535}
      }
    } else if(c===0x36)this.mode=data;
    else if(c===0x3a)this.format=data&7;
  }
}
