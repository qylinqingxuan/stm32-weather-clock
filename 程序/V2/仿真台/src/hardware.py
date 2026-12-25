"""生成虚拟板卡的矢量图，绘图元素直接由本程序提供。"""
from math import cos,sin,pi
# 生成仿真台板卡与接线图，保留界面用于点击和定位的元素 ID。
def render():
    buf=[]
    put=buf.append
    def box(x,y,w,h,r,c,line='none',sw=1):
        put(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{c}" stroke="{line}" stroke-width="{sw}"/>')
    def dot(x,y,r,c,line='none',sw=1):
        put(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{c}" stroke="{line}" stroke-width="{sw}"/>')
    def path(d,color,w=1,attr=''):
        put(f'<path d="{d}" stroke="{color}" stroke-width="{w}" fill="none" stroke-linecap="round" stroke-linejoin="round" {attr}/>')
    def txt(x,y,s,size=10,c='#f7faff',weight=500,extra=''):
        put(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" text-anchor="middle" fill="{c}" {extra}>{s}</text>')
    def pin(x,y):
        box(x-5.3,y-5.3,10.6,10.6,1.8,'url(#pad)','#6f654d',.5)
        dot(x,y,3.8,'#252b33','#edd7ac',.75)
        box(x-1.6,y-1.6,3.2,3.2,.3,'#151921')
    def smd(x,y,angle=0,dark=False):
        put(f'<g transform="translate({x} {y}) rotate({angle})">')
        box(-5,-2.7,11,5.4,1,'url(#steel)','#222b3c',.7)
        box(-2.6,-2.3,6,4.6,.7,'#222733' if dark else '#c2a16d')
        put('</g>')
    def chip(x,y,w,h,n,angle=0):
        put(f'<g transform="translate({x} {y}) rotate({angle})">')
        for side in range(4):
            dim=w if side%2==0 else h
            edge=h if side%2==0 else w
            put(f'<g transform="rotate({side*90})">')
            for i in range(n):
                xx=(i-(n-1)/2)*(dim-6)/n
                box(round(xx-1.25,2),-edge/2-5,2.6,7,.55,'url(#steel)','#454a52',.45)
            put('</g>')
        box(-w/2,-h/2+3,w,h,3,'#071625')
        box(-w/2,-h/2,w,h,2,'url(#silicon)','#525c65',1)
        dot(-w/2+5,-h/2+5,1.8,'#16191e','#51555c',.6)
    def group(part,x,y,label):
        put(f'<g id="part-{part}" class="part" data-part="{part}" role="button" aria-label="{label}" tabindex="0" transform="translate({x} {y})">')
    def wire(d,c,key):
        path(d,'#060c16',6)
        path(d,c,2.3,'opacity=".72"')
        path(d,c,3.5,f'class="pulse {key}"')
    put('''<svg viewBox="0 0 920 440" class="circuit" xmlns="http://www.w3.org/2000/svg" aria-label="STM32 天气时钟外设连接示意">
    <defs>
    <filter id="shadow" filterUnits="userSpaceOnUse" x="-80" y="-80" width="600" height="600"><feDropShadow dx="0" dy="7" stdDeviation="7" flood-color="#020713" flood-opacity=".55"/></filter>
    <filter id="glow"><feGaussianBlur stdDeviation="2.6"/></filter>''')
    for key,colors in {
      'blue':['#147ac2','#0c5d98','#125284'],'steel':['#7a8089','#eeeef3','#a0a9b5','#d9dee4','#787f87'],
      'pad':['#dfb967','#fcdfa4','#b78845'],'silicon':['#454c56','#2a3039','#22262c'],
      'black':['#313e46','#18252d','#1b262f'],'red':['#c13d40','#a9262d','#861d2d'],
      'cyan':['#38b9ec','#198cc8','#1671a5'],'frame':['#313941','#131820','#262932']
      }.items():
        put(f'<linearGradient id="{key}" x1="0" y1="0" x2="0.35" y2="1">')
        for i,col in enumerate(colors):
            put(f'<stop offset="{round(i*100/(len(colors)-1))}%" stop-color="{col}"/>')
        put('</linearGradient>')
    put('</defs>')
    # 连线按信号组绘制，用于说明模块如何连接。
    teal='#47dfce';purple='#ab9afa';orange='#f4b65d'
    for i in range(2):
        wire(f'M{137+i*16} 177 V{275-i*12} Q{137+i*16} {284-i*12} {146+i*16} {284-i*12} H{183+i*9} V320',teal,'serial')
    for i in range(3):
        wire(f'M445 {55+9*i} H{535-i*12} q10 0 10 10 V{167+i*12} q0 10 10 10 H640',purple,'spi')
    for i in range(2):
        wire(f'M{387+i*16} 173 V{237-i*12} q0 10 10 10 H{445+i*12} q10 0 10 10 V355',orange,'sensor')
    def bus(x,y,text,color,w):
        box(x-w/2,y-14,w,26,6,'#162336',color,.8)
        txt(x,y+3,text,12,color,650,'class="mono"')
    bus(145,227,'USART2',teal,77)
    bus(532,140,'SPI1',purple,62)
    bus(395,209,'PA6',orange,51)
    # STM32 小板含斜放的方形芯片、复位键、跳线、晶振、SWD 和微型 USB。
    group('mcu',64,47,'查看 STM32 和引脚')
    box(0,4,383,133,6,'#032d53')
    put('<g filter="url(#shadow)">')
    box(0,0,402,133,6,'url(#blue)','#479fdb',1.25)
    put('</g>')
    for i in range(20):
        x=15+i*19.55
        for sign in [1,-1]:
            y=11 if sign==1 else 122
            if 1<i<19:
                end=198+(i-10)*5
                path(f'M{x:.1f} {y}v{sign*(16+3*(i%3))} l{(end-x)*.16:.2f} {sign*8}H{end}', '#78c6f7',.8,'opacity=".24"')
    for y,labels,dy in [(11,'G G 3V R B11 B10 B1 B0 A7 A6 A5 A4 A3 A2 A1 A0 C15 C14 C13 VB'.split(),15),
                        (122,'3V G 5V B9 B8 B7 B6 B5 B4 B3 A15 A12 A11 A10 A9 A8 B15 B14 B13 B12'.split(),-10)]:
        for i,label in enumerate(labels):
            x=round(15+i*19.55,1);pin(x,y)
            signal=teal if label in ['A2','A3'] else orange if label=='A6' else purple if label in ['A4','A5','A7','B0','B1','B10'] else ''
            if signal:dot(x,y,3.8,signal,'#e1f3ff',.6)
            txt(x,y+dy,label,7,'#eef5f9',650)
    box(-6,44,44,45,2,'url(#steel)','#4e637c')
    box(-8,45,7,43,1,'#a4a9af','#cbd1d9')
    for y in [52,75]:box(13,y,8,7,1,'#434951','#aeb6c4')
    for y in range(52,85,6):box(37,y,5,3,.6,'#c7c9c4')
    for j in [0,1]:
        k=54+j*22
        box(k,33,19,51,2,'#192c3b')
        for y in [42,60,77]:
            box(k+6,y-3,6,6,.5,'url(#pad)')
        box(k+1,33,17,34,2,'#ffb32a','#ffd071')
        box(k+4,36,11,27,1,'#de8718')
        for y in [42,56]:box(k+6,y-3,7,7,.5,'#4e4934','#fbca72')
    txt(74,96,'BOOT',8)
    box(102,45,41,40,4,'#283343')
    box(104,46,37,36,4,'url(#steel)')
    for x in [109,136]:
        for y in [51,77]:dot(x,y,1.9,'#565e6a')
    dot(122,64,11,'#232a30','#63696d',1.4);dot(122,63,8,'#4a5358')
    txt(123,97,'RESET',8)
    for x,y,a in [(53,93,0),(149,38,0),(173,40,90),(147,93,0),(169,90,90),(240,40,90),(248,83,90),(268,83,90),(280,92,0),(303,90,0),(345,90,0),(322,43,0),(322,58,0),(354,42,90),(354,60,90)]:
        smd(x,y,a,x%2)
    chip(208,66,56,56,12,-45)
    txt(0,-11,'ST',13,'#b2bcc2',800,'font-style="italic"')
    txt(0,1,'STM32',8.5,'#c2c9ce',600)
    txt(0,11,'F103C8T6',7,'#afb8c1',500)
    txt(0,20,'ARM',6.6,'#abb5ba')
    put('</g>')
    box(253,40,55,29,14,'url(#steel)','#43576e',1)
    box(257,43,47,23,11,'url(#steel)','#a2adb4',1)
    txt(280,57,'8.000',9,'#5d636e',650)
    box(326,71,19,7,1,'url(#steel)')
    box(331,71,9,7,1,'#c93749');dot(335,74,7,'#ff5652','none')
    dot(335,74,5,'#ff6240')
    put('<circle cx="335" cy="74" r="10" fill="#ff543c" filter="url(#glow)" opacity=".7"/>')
    dot(335,74,2.4,'#ffe9bd')
    txt(335,66,'PWR',7.4)
    for i,name in enumerate(['3V3','DIO','CLK','G']):
        box(381,33+i*17,23,16,1,'#122333')
        box(394,39+i*17,23,4,1,'url(#pad)')
        txt(370,44+i*17,name,8)
    put('</g>')
    txt(266,33,'STM32F103C8T6',16,'#f2f6fd',650,'letter-spacing=".65"')
    # ESP-01S 模块绘制了印刷天线和两排各四针的插座。
    group('esp',86,295,'查看 ESP-01S 串口状态')
    put('<g filter="url(#shadow)">')
    box(0,0,221,104,4,'url(#black)','#627581',1.35)
    put('</g>')
    for i in range(5):path(f'M{74+i*6} 12h{61-i*3}l{14-i*2} 20v40l-13 18H69','#476364',1,'opacity=".4"')
    path('M7 86V11H17V57H26V11H36V57H46V11H56V86H67','#c7ac65',4)
    path('M54 66H18V92H80','#c7ac65',3)
    path('M61 3V102','#6e7c7c',.8)
    chip(104,50,45,45,8)
    txt(0,-2,'ESP8266',7.6,'#c8d1d6',600)
    txt(0,8,'EX',7.5,'#c8d1d6')
    put('</g>')
    for x,y in [(73,23),(73,43),(73,65),(90,13),(109,13),(135,24),(135,58),(154,19),(164,65),(149,63),(134,84)]:smd(x,y,90,x%2)
    box(142,31,26,23,2,'url(#steel)','#89949f')
    txt(155,45,'26M',7,'#424d53',700)
    txt(104,93,'ESP-01S',10,'#b5bfc9',650)
    box(177,11,38,82,2,'#10151d','#8c938b')
    for x in [187,205]:
        for y in [22,42,62,82]:pin(x,y)
    dot(161,86,3,'#3873c9')
    put('<circle cx="161" cy="86" r="6" class="txlight" fill="#49baff" filter="url(#glow)"/>')
    put('</g>')
    txt(197,424,'ESP-01S',15,'#f2f6fd',650)
    group('dht',397,270,'调节 DHT11 室内温湿度')
    for i in range(4):box(15+i*19,88,4,32,1,'url(#steel)')
    put('<g filter="url(#shadow)">')
    box(0,0,91,105,4,'url(#cyan)','#5dc9ee',1.1)
    put('</g>')
    box(5,6,81,91,2,'none','#0f699b',1.1)
    for i in range(6):
        for j in range(4):
            box(10+18*j,12+14*i,14,9,1,'#0b5379','#60c8f2',.7)
            box(11+18*j,12+14*i,13,3,1,'#0d435e')
    put('</g>')
    txt(441,424,'DHT11',15,'#f2f6fd',650)
    # 1.8 英寸竖屏，显示区横坐标 623～878、纵坐标 60～379。
    group('lcd',594,11,'放大 LCD 屏幕')
    put('<g filter="url(#shadow)">')
    box(0,0,314,418,9,'url(#red)','#e65955',1.3)
    put('</g>')
    for x in [15,299]:
        for y in [15,401]:
            dot(x,y,8.2,'url(#steel)','#8a453d',.7)
            dot(x,y,5,'#121b27','#90999e')
    txt(157,22,'ST7735   ·   128 × 160',13,'#fff6f1',650,'letter-spacing="1.5"')
    box(11,33,292,351,7,'#0e1114','#c45951')
    box(13,34,288,347,5,'url(#frame)','#55555a',1)
    box(25,45,264,328,4,'#070e15','#464b55',1)
    box(29,49,256,320,0,'#0a1422')
    for i,s in enumerate(['GND','VCC','SCL','SDA','RES','DC','CS','BL']):
        x=52+i*30;txt(x,396,s,8,'#fff0e4',600);pin(x,406)
    put('</g></svg>')
    return ''.join(buf)

