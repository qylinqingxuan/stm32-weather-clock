"""用 Python 3 标准库生成 Keil 资源头文件和网页预览。"""
import csv,gzip,itertools,re,sys
from pathlib import Path
base=Path(__file__).resolve().parents[1]
# 生成头文件固定使用 GBK 和 CRLF，方便 Keil 工程引用。
def write(name,s):
    (base/name).write_bytes((s.strip()+'\n').replace('\n','\r\n').encode('gbk'))
# 每行把最多 16 个原始字节写成 C 数组元素。
def cbytes(data):
    return '\n'.join('    '+','.join('0x%02X'%b for b in data[i:i+16])+',' for i in range(0,len(data),16))
# 同一份省市表同时生成网页选项和固件城市 ID，确保下标一致。
def portal():
    rows=list(csv.reader((base/'Web/cities.csv').read_text('utf-8-sig').splitlines()))[1:]
    groups=[]
    ids=bytearray()
    alphabet='0123456789BCDEFGHJKMNPQRSTUVWXYZ'
    assert len({r[2] for r in rows})==len(rows)==len({(r[0],r[1]) for r in rows})==372
    # 每个 ID 是 12 个 5 位字符，按高位优先存入 8 字节。
    for province, group in itertools.groupby(rows,lambda r:r[0]):
        labels=[province]
        for _,name,code,place,source in group:
            assert len(code)==12 and not set(name+province)&set(",|'<\\")
            labels.append(name)
            n=0
            for ch in code:n=(n<<5)|alphabet.index(ch)
            ids.extend((n<<4).to_bytes(8,'big'))
        groups.append(','.join(labels))
    assert len(groups)==len({r[0] for r in rows})==34
    template=(base/'Web/index.template.html').read_text('utf8')
    # 学习注释留在模板里，生成网页时移除，固件的压缩资源保持相同。
    template=re.sub(r'^// 学习注释 [^\n]*\n', '', template, flags=re.M)
    assert template.count('@CITIES@')==1
    page=template.replace('@CITIES@','|'.join(groups)).encode('utf-8')
    (base/'Web/index.html').write_bytes(page)
    if len(sys.argv)>1:Path(sys.argv[1]).write_bytes(page)
    zipped=gzip.compress(page,compresslevel=9,mtime=0)
    assert gzip.decompress(zipped)==page
    write('App/portal_page.h','/* 由 Tools/pack.py 生成，存放配网页的压缩字节。 */\nstatic const unsigned char web_gz[] = {\n'+cbytes(zipped)+'\n};')
    write('App/portal_cities.h','/* 由 Tools/pack.py 生成。城市 ID 为 12 个 Base32 字符，按最高位优先打包。 */\n#define CITY_COUNT %d\nstatic const unsigned char city_codes[] = {\n'%len(rows)+cbytes(ids)+'\n};')
    print('Cities',len(rows),'IDs',len(ids),'page',len(page),'gzip',len(zipped))
# 对图标索引做无损游程编码，生成后立即解码核对。
def pack(data):
    # 低 7 位是长度减 1。最高位为 1 时重复一个字节，为 0 时原样复制。
    n=len(data)
    dp=[b'']*(n+1)
    for i in reversed(range(n)):
        candidates=[]
        same=True
        for size in range(1,min(128,n-i)+1):
            same=same and data[i+size-1]==data[i]
            prefix=bytes([127+size,data[i]]) if same else bytes([size-1])+data[i:i+size]
            candidates.append(prefix+dp[i+size])
        dp[i]=min(candidates,key=len)
    enc=dp[0]
    decoded=bytearray()
    idx=0
    while idx<len(enc):
        t=enc[idx];idx+=1
        count=(t&127)+1
        if t&128:
            decoded.extend(enc[idx:idx+1]*count);idx+=1
        else:
            decoded.extend(enc[idx:idx+count]);idx+=count
    assert data==decoded and idx==len(enc)
    return enc
# 按原顺序压缩 21 张图标，并输出每张图标在数据区中的偏移。
def icons():
    text=(base/'Assets/UI_Picture.h').read_text('gbk')
    arr=re.findall(r'static const unsigned char (ic_px_\w+)\[ICON_BYTES\] = \{(.*?)\};',text,re.S)
    assert len(arr)==21
    data=bytearray()
    off=[]
    for i,(tag,raw) in enumerate(arr):
        assert tag.startswith('ic_px_%02d_'%i)
        px=bytes(int(x,16) for x in re.findall('0x([0-9a-fA-F]{2})',raw))
        assert len(px)==512
        off.append(len(data))
        data.extend(pack(px))
    print('Icon bytes:',len(arr)*512,'->',len(data)+2*len(off))
    write('Assets/icons_rle.h','/* 由 Tools/pack.py 生成，存放无损压缩的天气图标索引。 */\nstatic const unsigned short icon_pos[]={'+','.join(map(str,off))+'};\nstatic const unsigned char icon_rle[]={\n'+cbytes(data)+'\n};')
if __name__=='__main__':
    portal()
    icons()
