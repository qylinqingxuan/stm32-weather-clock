"""校验 Keil 输出的固件。可用 --host 指定测试程序，用 --preview 指定预览页面。

"""
# 从 HEX 校验向量表、Flash 边界和固件内嵌资源。
from pathlib import Path
import struct,re,csv,subprocess,gzip,argparse,xml.etree.ElementTree as ET
base=Path(__file__).resolve().parents[1]
args=argparse.ArgumentParser()
args.add_argument('--host')
args.add_argument('--preview')
opt=args.parse_args()
proj=ET.parse(base/'weather_clock.uvprojx')
assert proj.findtext('.//Device')=='STM32F103C8'
for item in proj.findall('.//FilePath'):
    p=(base/item.text.replace('\\','/')).resolve()
    assert p.is_relative_to(base) and p.is_file(),p
flash=0x08000000
memory={}
endrecord=False
high=0
for row in (base/'Obj/weather_clock.hex').read_text('ascii').splitlines():
    assert not endrecord and row[0]==':'
    data=bytes.fromhex(row[1:])
    assert sum(data)%256==0 and len(data)==data[0]+5
    k=data[3]
    if k==4:high=int.from_bytes(data[4:6],'big')<<16
    elif k==1:endrecord=True
    elif k==0:
        origin=high+int.from_bytes(data[1:3],'big')
        for i,b in enumerate(data[4:-1]):
            addr=origin+i
            assert flash<=addr<flash+0xF800 and addr not in memory
            memory[addr]=b
    else:assert k==5
assert endrecord
mp=(base/'weather_clock.map').read_text('gbk','replace')
def read(addr,length):return bytes(memory[x] for x in range(addr,addr+length))
def symbol(key):
    m=re.search(r'^    '+key+r'\s+(0x[0-9A-Fa-f]+)\s+(?:Thumb Code|Data)\s+(\d+)',mp,re.M)
    return int(m[1],16),int(m[2])
def array(name):return read(*symbol(name))
def word(off):return struct.unpack('<I',read(flash+off,4))[0]
assert word(0)==symbol('__initial_sp')[0] and 0x20000000<word(0)<=0x20005000
assert word(4)==symbol('Reset_Handler')[0]
assert word(4*(16+38))==symbol('USART2_IRQHandler')[0]
assert 'Max: 0x0000f800' in mp
ram=int(re.search(r'Total RW  Size .*?\s(\d+) \(',mp)[1])
assert ram<=20480
used=max(memory)+1-flash
print('PASS HEX records, vectors, project references, flash',used,'of 63488, free',63488-used,'SRAM',ram,'of 20480')
rows=list(csv.reader((base/'Web/cities.csv').read_text('utf-8-sig').splitlines()))[1:]
assert len(rows)==len(set(r[2] for r in rows))==372
packed=array('city_codes')
alpha='0123456789BCDEFGHJKMNPQRSTUVWXYZ'
decoded=[]
for i in range(0,len(packed),8):
    val=int.from_bytes(packed[i:i+8],'big')
    decoded.append(''.join(alpha[(val>>shift)&31] for shift in range(59,3,-5)))
assert decoded==[r[2] for r in rows]
if opt.host:
    assert decoded==subprocess.check_output([opt.host,'--cities']).decode('ascii').splitlines()
for name,ident in [('北京','WX4FBXXFKE4F'),('天津','WWGQDCW6TBW1'),('上海','WTW3SJ5ZBJUY'),('重庆','WM7B0X53DZW2')]:
    assert [r[:3] for r in rows if r[0]==name]==[[name,name,ident]]
assert 'WSMB1FT0NG1T' not in decoded
assert {r[1] for r in rows if r[0]=='台湾'}=={'台北','高雄','苗栗'}
assert {r[1] for r in rows if r[0]=='海南'} >= {'文昌','西沙群岛','南沙群岛'}
page=gzip.decompress(array('web_gz'))
assert page==(base/'Web/index.html').read_bytes()
# 检查网页与驱动都通过配网取密钥，避免恢复编译期的共用凭据。
driver=(base/'Hardware/esp8266.c').read_text('gbk')
assert driver.count('Setup_Key(), Setup_City()')==3
assert 'WEATHER_KEY' not in driver and not (base/'App/secrets.h').exists()
assert b'id="key" type="password"' in page and b'key.required=!stored' in page
assert b'key=%s&location=%s' in read(flash,used)
print('PASS run-time key on all three endpoints and masked input')
if opt.preview:assert page==Path(opt.preview).read_bytes()
names=re.search(r"const groups='([^']+)'",page.decode('utf-8'))[1].split('|')
visible=[(g.split(',')[0],n) for g in names for n in g.split(',')[1:]]
assert len(names)==34 and visible==[(r[0],r[1]) for r in rows]
print('PASS compiled HTML and all 372 packed city IDs including 4 municipalities')
icons=array('icon_rle')
starts=struct.unpack('<21H',array('icon_pos'))+(len(icons),)
raw=(base/'Assets/UI_Picture.h').read_text('gbk')
patterns=re.findall(r'ic_px_\w+\[ICON_BYTES\] = \{(.*?)\};',raw,re.S)
assert len(patterns)==21
for i,p in enumerate(patterns):
    j=starts[i]
    unpacked=bytearray()
    while j<starts[i+1]:
        t=icons[j];j+=1
        n=(t&127)+1
        if t&128:
            unpacked.extend([icons[j]]*n);j+=1
        else:
            unpacked.extend(icons[j:j+n]);j+=n
    original=bytes(int(x,16) for x in re.findall(r'0x([A-Fa-f0-9]{2})',p))
    assert j==starts[i+1] and len(original)==512 and unpacked==original
print('PASS lossless decode of 21 icons from the final HEX')
