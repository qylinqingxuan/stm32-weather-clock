"""用 Python 3.10 或更新版本把本地示例固件打包成离线网页。"""
from pathlib import Path
import base64,csv,hashlib,json,re,sys
from hardware import render
base=Path(__file__).parent.resolve()
read=lambda fn:(base/fn).read_text('utf-8')
# 合并将内嵌到发布页面的源码，检查脚本结束标记。
def inline(*files):
    s='\n'.join(read(name) for name in files)
    if '</script' in s.lower():
        raise ValueError('literal closing script tag in source')
    return s
# 打包装载示例固件、符号表、城市表、界面和仿真脚本的单文件网页。
if __name__=='__main__':
    # 只打包本次公开的天气时钟固件，防止混入旧版固定配置。
    image=(base.parents[3]/'firmware/weather-clock-v2.1.hex').read_bytes()
    data={'images':[None,None,None,base64.b64encode(image).decode()],'symbols':[[],[],[],[]],'cities':{}}
    with (base/'cities.csv').open(encoding='utf-8-sig',newline='') as fh:
        for row in list(csv.reader(fh))[1:]:
            data['cities'][row[2]]=row[1]
    result=read('index.html').replace('/*@style*/',read('style.css')).replace('<!--@hardware-->',render())
    result=result.replace('/*@data*/',json.dumps(data,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c'))
    result=result.replace('/*@worker*/',inline('image.js','cpu.js','display.js','radio.js','board.js','worker.js'))
    result=result.replace('/*@ui*/',inline('image.js','icons.js','ui.js'))
    target=base.parent/'天气时钟仿真台.html'
    target.write_bytes(result.encode('utf8'))
    print(target.name,target.stat().st_size,hashlib.sha256(target.read_bytes()).hexdigest())
