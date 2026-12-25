const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const source = path.join(__dirname, '../仿真台/src');
const read = f => fs.readFileSync(path.join(source, f));
const code = ['image','cpu','display','radio','board'].map(n=>read(n+'.js').toString('utf8')).join('\n');
const worker = read('worker.js').toString('utf8').split('let board=null')[0];
const lib = vm.runInThisContext(code+'\n'+worker+'\n;({Board,decodeImage,slotsOf,MS})');
const {Board,decodeImage,slotsOf,MS} = lib;
const real = decodeImage(fs.readFileSync(path.join(__dirname,'../Obj/weather_clock.hex'))).buf;
// 每次测试生成临时数据，只在仿真台内使用。
const sample=()=>require('node:crypto').randomBytes(8).toString('hex');
const first=sample(),second=sample(),bad=sample();


function power(image, env={}) {
  const events=[], responses=new Map();
  const b=new Board(image.slice(),{hour:12,...env},e=>{
    if(e.type==='response') responses.set(e.token,e);
    if(e.type==='log') events.push(e.message);
  });
  // 只在本地测试中核对模拟私钥，不将请求地址及参数写入事件日志。
  const calls=[];
  const radio=b.radio;
  const send=radio.send.bind(radio);
  let line=[];
  radio.send=byte=>{
    if(!radio.need){
      if(byte===10){
        const s=Buffer.from(line).toString('utf8').trim();
        if(s.startsWith('GET /v3/')){
          const url=new URL(s.split(' ')[1],'http://local');
          calls.push({path:url.pathname,key:url.searchParams.get('key'),city:url.searchParams.get('location')});
        }
        line=[];
      }else line.push(byte);
    }
    send(byte);
  };
  b.go=ms=>{
    const stop=b.cycles+ms*MS;
    while(b.cycles<stop){ b.run(stop);radio.sweep();assert.ok(b.steps<370000000); }
  };
  b.join=()=>{
    b.go(3900);
    assert.ok(radio.server);
    radio.connect('',true);
    b.go(100);
  };
  b.call=(path,body='')=>{
    responses.delete(path);
    radio.request(path,path,body,'2');
    for(let i=0;i<130&&!responses.has(path);i++) b.go(20);
    const wire=Buffer.from(responses.get(path).data);
    const split=wire.indexOf('\r\n\r\n');
    assert.ok(split>0);
    const head=wire.subarray(0,split).toString('ascii');
    const data=wire.subarray(split+4);
    assert.equal(+head.match(/Content-Length: (\d+)/)[1],data.length);
    return {head,data,body:data.toString('utf8')};
  };
  b.save=body=>{assert.equal(b.call('/save',body).body,'OK');b.go(12000)};
  b.check=(key,city)=>{
    assert.ok(b.dhtCount>0 && radio.joined && !b.stuck);
    assert.deepEqual(new Set(calls.map(c=>c.path)),new Set(['/v3/weather/now.json','/v3/weather/daily.json','/v3/life/suggestion.json']));
    assert.ok(calls.every(c=>c.key===key && c.city===city));
    assert.ok(!events.some(l=>[first,second,bad].some(t=>l.includes(t))));
  };
  b.calls=calls;
  return b;
}
let b=power(real);
b.join();
const html=zlib.gunzipSync(b.call('/').data).toString('utf8');
assert.ok(html.includes('id="key"') && html.includes('V2.1'));
assert.ok(!b.call('/scan').body.startsWith('@'));
for(const body of ['0\nGuest\n','0\n\nGuest\n','0\nbad&key\nGuest\n','0\n'+('a'.repeat(41))+'\nGuest\n']) {
  assert.match(b.call('/save',body).head,/400 Bad Request/);
  assert.equal(b.flashWrites,0);
}
b.save('0\n'+first+'\nGuest\n');
b.check(first,'WX4FBXXFKE4F');
assert.equal(b.flashWrites,82);
assert.equal(slotsOf(b)[0].city,'WX4FBXXFKE4F');
const saved=b.flash.slice();
console.log('PASS production HEX, mandatory input and validators, all three endpoints, first commit');
b=power(saved);b.go(36000);
b.check(first,'WX4FBXXFKE4F');
assert.equal(b.flashWrites,0);
console.log('PASS automatic join and reused key after reboot');
b=power(saved,{failure:'key'});b.join();
const scan=b.call('/scan').body;
assert.match(scan,/^@0,1\n/);assert.ok(!scan.includes(first));
b.save('1\n'+bad+'\nKEEP');
assert.ok(b.radio.server && b.flashWrites===0 && b.calls[0].key===bad);
assert.deepEqual(saved,b.flash);
console.log('PASS refused key leaves original Flash intact, no credentials sent back in scan');
b=power(saved);b.join();
b.save('1\n\nKEEP');b.check(first,'WWGQDCW6TBW1');
assert.equal(slotsOf(b)[1].seq,2);
b=power(b.flash);b.join();
b.save('1\n'+second+'\nKEEP');b.check(second,'WWGQDCW6TBW1');
assert.equal(slotsOf(b)[0].seq,3);
b=power(b.flash);b.join();
b.save('1\n\nVirtual_24\n'+sample());
b.check(second,'WWGQDCW6TBW1');
console.log('PASS city only, key rotation, new SSID, stored key retained');
