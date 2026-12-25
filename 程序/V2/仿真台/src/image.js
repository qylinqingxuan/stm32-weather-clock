// 按文件内容识别并加载固件格式。
const ROM = 0x08000000, RAM = 0x20000000, FLASH_SIZE = 65536, SRAM_SIZE = 20480;
const hex = (n, width=8) => (n>>>0).toString(16).padStart(width,'0').toUpperCase();
const str = new TextDecoder(), enc = new TextEncoder();
const from64 = s => Uint8Array.from(atob(s), c=>c.charCodeAt(0));
// 调试器可选读入 ELF32 符号。执行固件时直接使用指令地址。
/* 从 ARM ELF 的符号表中提取函数地址，供断点名称显示。 */
function thumbSymbols(bytes) {
  if(bytes.length<52 || bytes[0]!==127 || bytes[1]!==69 || bytes[2]!==76 || bytes[3]!==70)return [];
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16=i=>dv.getUint16(i,true), u32=i=>dv.getUint32(i,true);
  const off=u32(32),step=u16(46),count=u16(48),rows=[];
  if(step<40 || !count || off+step*count>bytes.length)return [];
  for(let i=0;i<count;i++){
    const at=off+i*step;
    if(u32(at+4)!==2)continue;
    const start=u32(at+16),stop=start+u32(at+20),link=u32(at+24),sz=u32(at+36);
    if(link>=count||sz<16||stop>bytes.length)break;
    const p=off+step*link,table=u32(p+16),end=table+u32(p+20);
    if(end>bytes.length)break;
    for(let a=start;a+16<=stop && rows.length<4096;a+=sz) {
      const pc=u32(a+4)&~1,length=u32(a+8);
      if((bytes[a+12]&15)!==2 || pc<ROM || pc>=ROM+FLASH_SIZE || length>FLASH_SIZE)continue;
      const first=table+u32(a);
      if(first>=end)continue;
      let j=first;
      while(j<end && j<first+96 && bytes[j]!==0)j++;
      const name=str.decode(bytes.subarray(first,j));
      if(/^[A-Za-z_][A-Za-z_0-9.$]*$/.test(name))rows.push([pc,length,name]);
    }
    break;
  }
  return rows.sort((a,b)=>a[0]-b[0] || b[1]-a[1]);
}
/* 将 AXF、HEX 或 BIN 转为虚拟 Flash，检查地址范围与启动向量。 */
function decodeImage(bytes, format='') {
  if (!bytes.length || bytes.length > 8*1024*1024) throw Error('空文件或超过 8 MB');
  const buf = new Uint8Array(FLASH_SIZE).fill(255), valid = new Uint8Array(FLASH_SIZE);
  let length=0, size=0, kind='BIN';
  function put(addr, data) {
    if (!data.length) return;
    if (addr<FLASH_SIZE) addr+=ROM;
    if (addr<ROM || addr+data.length>ROM+FLASH_SIZE)
      throw Error('超出 F103C8 的 64 KB Flash，地址 0x'+hex(addr));
    let p=addr-ROM;
    for (const x of data) {
      if (valid[p] && buf[p]!==x) throw Error('文件中同一地址有冲突数据');
      if (!valid[p]) ++size;
      buf[p]=x; valid[p++]=1;
    }
    length=Math.max(length,p);
  }
  if (bytes[0]===127 && String.fromCharCode(...bytes.slice(1,4))==='ELF') {
    kind='AXF / ELF';
    const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const u16=i=>dv.getUint16(i,true), u32=i=>dv.getUint32(i,true);
    if(bytes.length<52 || bytes[4]!==1 || bytes[5]!==1 || u16(18)!==40 || u16(16)!==2)
      throw Error('需要 ELF32 小端 ARM 可执行文件');
    let off=u32(28), step=u16(42), n=u16(44);
    if (!n || step<32 || off+step*n>bytes.length) throw Error('AXF 程序头损坏');
    for(let i=0;i<n;++i,off+=step) {
      if (u32(off)!==1 || !u32(off+16)) continue;
      const start=u32(off+4),addr=u32(off+12)||u32(off+8),count=u32(off+16);
      if (start+count>bytes.length || count>u32(off+20)) throw Error('AXF 数据段损坏');
      put(addr,bytes.subarray(start,start+count));
    }
  } else if (format==='hex' || str.decode(bytes.subarray(0,20)).trimStart().startsWith(':') && format!=='bin') {
    kind='HEX';
    let high=0,end=false,i=0;
    for(const raw of str.decode(bytes).split(/\r\n?|\n/)) {
      i++;
      const line=raw.trim();
      if (!line) continue;
      if (end || !/^:(?:[\da-f]{2}){5,260}$/i.test(line)) throw Error('HEX 格式错误，第 '+i+' 行');
      const rec=Uint8Array.from(line.slice(1).match(/../g),s=>parseInt(s,16));
      const [n,h,l,type]=rec, off=(h<<8)|l;
      if (n+5!==rec.length || rec.reduce((s,b)=>s+b,0)%256) throw Error('HEX 长度或校验和错误，第 '+i+' 行');
      if (type===0) put(high+off,rec.subarray(4,n+4));
      else if(type===1 && !n && !off) end=true;
      else if((type===2||type===4) && n===2 && !off) high=(rec[4]*256+rec[5])*(type===2?16:65536);
      else if ((type!==3 && type!==5) || n!==4 || off) throw Error('不支持的 HEX 记录，第 '+i+' 行');
    }
    if (!end) throw Error('HEX 缺少结束记录');
  } else {
    if (format==='axf'||format==='elf') throw Error('无法识别 ARM 可执行文件');
    put(ROM,bytes);
  }
  const vectors=new DataView(buf.buffer), sp=vectors.getUint32(0,true),reset=vectors.getUint32(4,true);
  const entry=(reset&~1)-ROM;
  if (size<10 || valid.slice(0,8).includes(0) || sp<=RAM || sp>RAM+SRAM_SIZE || sp%4 || !(reset&1) ||
      entry<8 || !valid[entry] || !valid[entry+1]) throw Error('复位向量不匹配。请选择基址为 0x08000000 的 F103C8 完整固件');
  // 生成一段短指纹，便于在界面区分固件。
  let id=2166136261;
  for(let i=0;i<length;++i) id=Math.imul(id^buf[i],16777619);
  return {buf,length,size,kind,sp,reset,id:hex(id)};
}
