// 在本机模拟 ESP-01S，和 MCU 之间通过 USART2 交换数据。
// 虚拟热点用示例凭据，事件日志会省略 AT 命令中的密码和接口密钥。
const networks=[
  {ssid:'Virtual_24',locked:true,rssi:-37,ch:6},
  {ssid:'书房 Wi-Fi',locked:true,rssi:-53,ch:1},
  {ssid:'Guest',locked:false,rssi:-66,ch:11},
  {ssid:'Virtual_24',locked:true,rssi:-75,ch:1},
  {ssid:'Only_5GHz',locked:true,rssi:-41,ch:36}
];
/* 拆分 AT 命令参数，识别引号内的转义字符。 */
function atStrings(line) {
  return Array.from(line.matchAll(/"((?:\\.|[^"\\])*)"/g),x=>x[1].replace(/\\(.)/g,'$1'));
}
function joinBytes(...arr){
  const dst=new Uint8Array(arr.reduce((n,a)=>n+a.length,0));
  let p=0;for(const a of arr){dst.set(a,p);p+=a.length}return dst;
}
const weatherTypes={0:'Sunny',1:'Clear',4:'Cloudy',9:'Overcast',10:'Shower',11:'Thundershower',13:'Light Rain',14:'Moderate Rain',15:'Heavy Rain',22:'Light Snow',23:'Moderate Snow',30:'Foggy',31:'Haze',99:'Unknown'};
/* Radio —— 模拟 ESP-01S 的 AT 接口，本地生成扫描、配网和天气响应。 */
class Radio {
  constructor(board) {
    this.b=board;
    this.mode=0;this.ap='';this.pass='';this.server=false;this.client=false;this.joined=false;
    this.serverSince=0;this.onlineSince=0;this.info=false;this.udp=false;this.mux=false;
    this.tcp='';this.transparent=false;this.incoming=[];this.blockID=0;this.need=0;
    this.requests=new Map();this.hosted=false;this.webCount=0;this.weatherCount=0;
    this.location='';this.lastResult='';this.lastService='';this.failed='';this.flashBefore=0;
    this.waitHeaders=false;this.haveTime=false;this.queryKind='';this.errorInfo='';
    this.scanCount=0;this.submitCount=0;this.atCount=0;
  }
  tell(msg,ms=1){this.b.enqueue(msg,ms)}
  log(msg,ch='at'){this.b.log(ch,msg)}
  /* 接收 STM32 串口发来的字节；CIPSEND 数据按已声明的长度收齐。 */
  send(value) {
    if(this.b.env.failure==='esp')return;
    if(this.need) {
      this.incoming.push(value);
      if(this.incoming.length===this.need){
        const id=this.blockID, packet=Uint8Array.from(this.incoming);this.need=0;this.incoming=[];
        const request=this.requests.get(id);
        if(request){
          request.blocks.push(packet);
          if(request.blocks.length>64)throw Error('虚拟 HTTP 响应超出上限');
        }
        this.tell('\r\nSEND OK\r\n');
        if(id===4 && request)this.finish(id);
      }
      return;
    }
    const a=this.incoming;
    a.push(value);
    if(a.length>8192)throw Error('AT 指令或透传请求过长');
    if(a.length===3 && value===43 && a[0]===43 && a[1]===43) {
      this.incoming=[];this.transparent=false;this.waitHeaders=false;
      this.log('+++  ·  退出透传');this.tell('\r\nOK\r\n',10);return;
    }
    if(value!==10)return;
    const line=str.decode(Uint8Array.from(a)).trim();
    this.incoming=[];
    if(this.waitHeaders){
      if(!line){this.waitHeaders=false;this.answerWeb()}
      return;
    }
    if(!line)return;
    if(/^GET /.test(line)){
      this.waitHeaders=true;
      const path=line.split(' ')[1],q=path.indexOf('?');
      this.queryKind=(q<0?path:path.slice(0,q));
      const loc=new URLSearchParams(q<0?'':path.slice(q+1)).get('location');
      if(loc)this.location=/^[\da-zA-Z_-]{1,24}$/.test(loc)?loc:'custom';
      return;
    }
    this.command(line);
  }
  /* 分发一行 ESP-AT 命令，结果排入仿真串口。 */
  command(line) {
    const eq=line.indexOf('='), key=(eq<0?line:line.slice(0,eq)).replace(/_CUR$/,'');
    const value=eq<0?'':line.slice(eq+1);
    const ok=(extra='',ms=1)=>this.tell('\r\n'+extra+'OK\r\n',ms);
    const fail=(ms=1)=>this.tell('\r\nERROR\r\n',ms);
    const args=atStrings(value);
    const safe=/^(?:AT|ATE[01]|AT\+[A-Z0-9_?]{1,20})$/.test(key)?key:'AT ?';
    const detail=/^[\d,]+$/.test(value) && value.length<=12?('='+value):'';
    const title=key==='AT+CWJAP'||key==='AT+CWSAP'?safe+'  ·  参数已隐藏':safe+detail;
    this.atCount++;
    this.log(title);
    switch(key) {
      case 'AT+RST':
        this.server=this.joined=this.mux=this.info=this.udp=this.transparent=this.client=false;
        this.ap=this.pass=this.tcp='';this.mode=0;
        this.abortRequests('ESP 复位');ok();this.tell('\r\nready\r\n',235);return;
      case 'AT':case 'ATE0':case 'ATE1':case 'AT+CWAUTOCONN':case 'AT+CIPAP':
      case 'AT+CWDHCP':case 'AT+CIPSTO':case 'AT+CWLAPOPT':ok();return;
      case 'AT+SYSSTORE':if(this.b.env.failure==='legacy')fail();else ok();return;
      case 'AT+GMR':ok('AT version:2.2.0.0 (simulation)\r\n');return;
      case 'AT+CWMODE':
        this.mode=+value;if(this.mode===1){this.ap=this.pass='';this.server=this.client=false}
        ok();return;
      case 'AT+CWQAP':this.joined=false;ok();return;
      case 'AT+CIFSR':
        ok((this.mode&2?'+CIFSR:APIP,"192.168.4.1"\r\n':'')+
          '+CIFSR:STAIP,"'+(this.joined?'192.168.1.82':'0.0.0.0')+'"\r\n');return;
      case 'AT+CWSAP':
        if(!args.length || !(this.mode&2))return fail();
        this.ap=args[0];this.pass=args[1]||'';this.hosted=true;ok();return;
      case 'AT+CWJAP': {
        const [ssid,pw]=args, known=networks.find(q=>q.ssid===ssid);
        // No real networks: accept preset STA credentials, check the virtual router for provisioning.
        // 离线网络只校验输入长度，不保存或比对固定密码。
        const validLength=pw.length>=8 && pw.length<=63;
        const valid=!this.hosted || (known?known.ch<=13 && (known.locked?validLength:!pw):!!ssid && validLength);
        this.joined=!!(valid && this.b.env.failure!=='wifi');
        if(!this.joined) {
          this.failed='Wi-Fi 连接失败';this.log('CWJAP · 网络或密码不匹配','error');
          this.tell('\r\n+CWJAP:2\r\nFAIL\r\nERROR\r\n',500);
        } else {
          this.failed='';this.onlineSince=this.b.cycles;
          this.log('STA 已连接 · 192.168.1.82','net');
          ok('WIFI CONNECTED\r\nWIFI GOT IP\r\n',430);
        }
        return;
      }
      case 'AT+CWLAP': {
        this.scanCount++;
        const lines=networks.filter(q=>q.ch<=13 || this.b.env.mixedScan).map((q,i)=>
          '+CWLAP:('+(q.locked?3:0)+',"'+q.ssid+'",'+q.rssi+',"02:00:00:11:22:0'+i+'",'+q.ch+')\r\n').join('');
        ok(this.b.env.failure==='scan'?'':lines,320);return;
      }
      case 'AT+CIPMODE':this.transparent=+value===1;ok();return;
      case 'AT+CIPMUX':this.mux=+value===1;ok();return;
      case 'AT+CIPDINFO':
        if(this.b.env.failure==='legacy')return fail();
        this.info=!!+value;ok();return;
      case 'AT+CIPSERVER':
        this.server=value.startsWith('1') && !!this.ap && this.mux;
        if(this.server){
          this.serverSince=this.b.cycles;this.webCount=0;
          this.log('热点可用 · 192.168.4.1:80','net');
        }else {this.client=false;this.abortRequests('热点关闭'); this.log('热点已关闭','net')}
        ok();return;
      case 'AT+CIPSTART':
        if(args[0]==='UDP'){this.udp=true;ok('4,CONNECT\r\n');return}
        if(!this.joined || this.b.env.failure==='offline')return fail(100);
        this.tcp=args[1]||'';ok('CONNECT\r\n',25);return;
      case 'AT+CIPSEND':
        if(value){
          const [id,size]=value.split(',').map(Number);
          if(!Number.isInteger(size)||size<=0||size>4096)return fail();
          this.need=size;this.blockID=id;
        }
        this.tell('\r\nOK\r\n>');return;
      case 'AT+CIPCLOSE':
        if(value!=='') {
          if(+value===5)this.abortRequests('关闭所有连接');
          else this.finish(+value);
          ok(+value<5?value+',CLOSED\r\n':'');
        } else {this.tcp='';ok()}
        return;
      default:this.log('未建模的 AT 指令，返回 ERROR','error');fail();
    }
  }
  serverTime(){
    const b=this.b;
    let ms=b.anchor+b.cycles/MS;
    if(b.env.hour>=0){
      const offset=28800000;
      ms=Math.floor((b.anchor+offset)/86400000)*86400000-offset+b.env.hour*3600000+b.cycles/MS;
    }
    return Math.floor(ms);
  }
  /* 为固件的天气或校时请求返回模拟响应，供离线验证。 */
  answerWeb(){
    const b=this.b,env=b.env,location={id:this.location},time=this.serverTime();
    const iso=days=>new Date(time+28800000+days*86400000).toISOString();
    const last_update=iso(0).slice(0,19)+'+08:00';
    const sky=env.sky, temp=env.outside;
    let payload, resource;
    if(this.queryKind==='/api/server/_stm'){
      resource='校时';payload={server_time:time};this.haveTime=true;
    }else{
      const data={location};
      switch(this.queryKind){
        case '/v3/weather/now.json':
          resource='实况';data.now={text:weatherTypes[sky]||'Sunny',code:String(sky),temperature:String(temp)};break;
        case '/v3/weather/daily.json':
          resource='预报';data.daily=[sky,4,13].map((code,i)=>({
            date:iso(i).slice(0,10),code_day:String(code),code_night:String(!code?1:code),
            high:String(temp+4-i),low:String(temp-5-i),precip:code>=10?'0.65':'0.08',
            humidity:'58',wind_speed:'11.2',wind_scale:'2',wind_direction_degree:'135',rainfall:code>=10?'4.2':'0'
          }));break;
        case '/v3/life/suggestion.json':
          resource='生活指数';data.suggestion={flu:{brief:'Rarely'},uv:{brief:'Moderate'},air_pollution:{brief:'Good'},comfort:{brief:'Comfortable'}};break;
        default:resource='未知路径';
      }
      data.last_update=last_update;payload={results:[data]};
      if(env.failure==='denied')payload={status_code:'AP010006'};
      else if(env.failure==='key')payload={status_code:'AP010003'};
      else if(env.failure==='weather')payload={error:'simulated'};
      if(payload.status_code||payload.error)this.failed=payload.status_code||'服务故障';
      else this.failed='';
      this.weatherCount++;
    }
    this.lastService=resource;
    const body=JSON.stringify(payload);
    this.log(resource+' · '+(payload.status_code||payload.error||'本地响应')+' · '+enc.encode(body).length+' B','net');
    this.tell('HTTP/1.0 200 OK\r\nContent-Type: application/json\r\nContent-Length: '+enc.encode(body).length+
      '\r\n\r\n'+body+'\r\nCLOSED\r\n',35);
    this.transparent=false;
  }
  /* 模拟手机加入热点，按所选模式校验配网密码。 */
  connect(password,quick=false) {
    if(!this.server || !this.ap)throw Error('配网热点尚未开放');
    if(!quick && password!==this.pass)throw Error('热点密码不匹配，请查看 LCD');
    if(!this.client)this.tell('\r\n+STA_CONNECTED:"02:11:22:33:44:55"\r\n',2);
    this.client=true;this.log('虚拟手机已加入热点','phone');
  }
  disconnect(){
    if(this.client && this.server)this.tell('\r\n+STA_DISCONNECTED:"02:11:22:33:44:55"\r\n');
    this.client=false;this.abortRequests('手机已断开');
  }
  /* 把虚拟手机的请求包装成 +IPD，交给真实运行的固件解析。 */
  request(token,path,body='',header='') {
    if(!this.server || !this.client)throw Error('手机已断开，请重新连接热点');
    if(!['/','/scan','/save','/generate_204','dns'].includes(path))throw Error('仿真仅允许访问配网服务');
    const dns=path==='dns',id=dns?4:0;
    if(this.requests.has(id))throw Error('连接忙，请稍后重试');
    if(dns&&!this.udp)throw Error('此 AT 模式未启用 DNS');
    const save=path==='/save',probe=path==='/generate_204';
    let data;
    if(dns)data=Uint8Array.of(0x43,0x4c,1,0,0,1,0,0,0,0,0,0,5,99,108,111,99,107,4,116,101,115,116,0,0,1,0,1);
    else {
      const buf=enc.encode(save?body:'');
      if(buf.length>256)throw Error('表单超出限制');
      const host=probe?'clock.test':'192.168.4.1';
      let req=(save?'POST ':'GET ')+path+' HTTP/1.1\r\nHost: '+host+'\r\nConnection: close\r\n';
      if(save)req+='X-Clock: '+(header==='2'?'2':'0')+'\r\nContent-Length: '+buf.length+'\r\n';
      data=joinBytes(enc.encode(req+'\r\n'),buf);
    }
    const label=dns?'DNS A':(save?'POST ':'GET ')+path;
    this.log(label+' · '+data.length+' B','phone');
    this.requests.set(id,{token,path,blocks:[],time:this.b.cycles});
    let prefix=dns?'':'\r\n0,CONNECT\r\n';
    for(let i=0;i<data.length;i+=96){
      const chunk=data.subarray(i,i+96);
      prefix+='\r\n+IPD,'+id+','+chunk.length+(this.info?',192.168.4.2,30123':'')+':';
      this.tell(joinBytes(enc.encode(prefix),chunk),i?4:2);prefix='';
    }
  }
  /* 整理固件发回的响应，通知网页桥接层。 */
  finish(id) {
    const req=this.requests.get(id);
    if(!req)return;
    const {path,token,blocks}=req, data=joinBytes(...blocks);
    this.requests.delete(id);
    if(path==='/')++this.webCount;
    if(path==='/save')++this.submitCount;
    this.log((id===4?'DNS 响应':path+' → '+(str.decode(data.slice(0,32)).match(/^HTTP\/\d\.\d (\d{3})/)?.[1]||'无应答'))+' · '+data.length+' B','phone');
    this.b.emit({type:'response',token,data});
  }
  sweep() {
    for(const [id,q] of this.requests)if(this.b.cycles-q.time>20*SECOND){
      this.b.emit({type:'response',token:q.token,error:'固件未在 20 秒内完成响应'});this.requests.delete(id);
    }
  }
  abortRequests(error){
    for(const q of this.requests.values())this.b.emit({type:'response',token:q.token,error});
    this.requests.clear();
  }
}
