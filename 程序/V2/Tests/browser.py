"""在本机复测固件内嵌的配网页，使用模拟数据和示例凭据。"""
import csv,gzip,re,sys,tempfile
# 用浏览器校验省市联动、Wi-Fi 列表与真实提交字段。
from pathlib import Path
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parents[1]
gz=bytes(int(x,16) for x in re.findall(r'0x([0-9A-F]{2})',(base/'App/portal_page.h').read_text('gbk')))
html=gzip.decompress(gz)
rows=list(csv.reader((base/'Web/cities.csv').read_text('utf-8-sig').splitlines()))[1:]
def check(browser,root):
    errors=[]
    submissions=[]
    scans=[]
    def mock(route):
        req=route.request
        if req.url=='http://192.168.4.1/':
            return route.fulfill(status=200,content_type='text/html; charset=utf-8',body=html)
        if req.url=='http://192.168.4.1/scan':
            scans.append(1)
            text='1,-42,6,星空,WiFi\n0,-80,1,Guests\n1,-81,1,<b>test</b>\n1,-50,13,*\n' if len(scans)==1 else ''
            if len(scans)==3:text='@0,1\n1,-42,6,Home\n'
            if len(scans)==4:text='@0,0\n1,-42,6,Home\n'
            return route.fulfill(status=200,body=text)
        if req.url=='http://192.168.4.1/save':
            submissions.append((req.method,req.headers.get('x-clock'),req.post_data_buffer))
            return route.fulfill(status=200,body='OK',content_type='text/plain')
        errors.append(req.url)
        return route.abort()
    t=browser.new_page(viewport={'width':375,'height':750})
    t.set_default_timeout(4000)
    t.on('pageerror',lambda e: errors.append(str(e)))
    t.route('**/*',mock)
    t.goto('http://192.168.4.1/')
    t.wait_for_function('!document.querySelector("#save").disabled')
    assert t.locator('#nets option').count()==6
    assert t.locator('b').count()==0
    assert t.locator('#demo').is_hidden()
    assert t.locator('#prov option').count()==35
    t.click('#save')
    assert '网络' in t.inner_text('#msg')
    t.select_option('#nets','@*')
    t.fill('#pw','short')
    t.click('#save')
    assert '密码' in t.inner_text('#msg')
    t.select_option('#nets','@星空,WiFi')
    assert t.input_value('#pw')==''
    t.fill('#pw','p@ss,你+&%')
    t.click('#eye')
    assert t.locator('#pw').get_attribute('type')=='text'
    t.click('#eye')
    t.click('#save')
    assert '省份' in t.inner_text('#msg')
    labels=list(dict.fromkeys(r[0] for r in rows))
    for label in labels:
        t.select_option('#prov',label=label)
        expected=[(r[1],str(i)) for i,r in enumerate(rows) if r[0]==label]
        actual=t.evaluate("Array.from(document.querySelector('#city').options).filter(o=>o.value!=='').map(o=>[o.text,o.value])")
        assert actual==[list(x) for x in expected],label
        assert t.locator('#city').is_hidden()==(len(expected)==1)
        if label in ['北京','上海','天津','重庆']:
            assert len(expected)==1 and expected[0][0]==label and t.input_value('#city')==expected[0][1]
    t.select_option('#prov',label='江苏')
    t.select_option('#city',label='徐州')
    assert t.locator('#key').get_attribute('type')=='password'
    assert t.input_value('#key')==''
    t.click('#save')
    assert '私钥' in t.inner_text('#msg') and not submissions
    for bad in ['bad&param', 'x'*41, '错误', '   ']:
        t.fill('#key',bad)
        t.click('#save')
        assert not submissions
    t.fill('#key','  Example-Key_1  ')
    chosen=t.input_value('#city')
    assert rows[int(chosen)][2]=='WW56FQXV5ZHB'
    t.select_option('#prov',label='台湾')
    assert {o[0] for o in t.evaluate("[...document.querySelector('#city').options].filter(o=>o.value).map(o=>[o.text])")}=={'台北','高雄','苗栗'}
    t.select_option('#prov',label='江苏')
    t.select_option('#city',label='徐州')
    t.click('#save')
    t.wait_for_function("document.querySelector('#msg').innerText.includes('收到设置')")
    assert submissions==[('POST','2',(chosen+'\nExample-Key_1\n星空,WiFi\np@ss,你+&%').encode())]
    assert not t.input_value('#pw') and not t.input_value('#key')
    t.reload()
    t.wait_for_function('!document.querySelector("#save").disabled')
    assert t.locator('#manual').is_visible()
    t.fill('#manual','隐'*11)
    t.click('#save')
    assert '32' in t.inner_text('#msg')
    t.fill('#manual','HiddenNet')
    t.fill('#key','Example2')
    t.select_option('#prov',label='重庆')
    t.click('#save')
    t.wait_for_function("document.querySelector('#msg').innerText.includes('收到设置')")
    assert submissions[-1][2].endswith(b'\nHiddenNet\n')
    assert rows[int(submissions[-1][2].split(b'\n')[0])][2]=='WM7B0X53DZW2'
    t.reload()
    t.wait_for_function('!document.querySelector("#save").disabled')
    assert t.input_value('#nets')=='keep' and t.locator('#password').is_hidden()
    assert t.input_value('#city')=='0' and t.locator('#city').is_hidden()
    t.select_option('#prov',label='江苏')
    t.select_option('#city',label='徐州')
    t.click('#save')
    t.wait_for_function("document.querySelector('#msg').innerText.includes('收到设置')")
    assert submissions[-1][2]==(chosen+'\n\nKEEP').encode()
    assert not t.input_value('#key')
    t.reload()
    t.wait_for_function('!document.querySelector("#save").disabled')
    assert t.input_value('#nets')=='keep' and t.input_value('#city')=='0'
    t.click('#save')
    assert '私钥' in t.inner_text('#msg')
    t.fill('#key','UpgradeKey')
    t.click('#save')
    t.wait_for_function("document.querySelector('#msg').innerText.includes('收到设置')")
    assert submissions[-1][2]==b'0\nUpgradeKey\nKEEP'
    assert not errors,errors
    t.close()
    f=root/'preview.html'
    f.write_bytes(html)
    t=browser.new_page(viewport={'width':375,'height':750})
    t.set_default_timeout(4000)
    t.on('pageerror',lambda e: errors.append(str(e)))
    t.goto(f.as_uri())
    assert t.locator('#demo').is_visible()
    t.select_option('#nets',index=1)
    t.fill('#pw','demo2026')
    t.fill('#key','DemoKey')
    t.select_option('#prov',label='江苏')
    t.select_option('#city',label='徐州')
    if len(sys.argv)>1:t.screenshot(path=str(Path(sys.argv[1])/'mobile.png'))
    t.click('#save')
    assert '模拟完成' in t.inner_text('#msg')
    for w in [320,360,375,430,768]:
        t.set_viewport_size({'width':w,'height':740})
        t.select_option('#prov',label='新疆')
        t.select_option('#city',label='克孜勒苏柯尔克孜自治州')
        assert t.evaluate('document.documentElement.scrollWidth')==w
        assert t.input_value('#city')!=chosen
        t.select_option('#prov',label='上海')
        assert t.locator('#city').is_hidden()
        assert t.evaluate('document.documentElement.scrollWidth')==w
    t.close()
    assert not errors,errors
    print('PASS mandatory key, masked input, key reuse and V2.0 upgrade')
    print('PASS 34 province groups, 372 city selections, four direct municipalities, UTF-8 POST, hidden network, 5 viewport sizes and file demo')
with tempfile.TemporaryDirectory() as d,sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True)
    check(browser,Path(d))
    browser.close()
