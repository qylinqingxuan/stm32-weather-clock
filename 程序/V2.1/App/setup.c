/* 开机时由本模块独占 ESP-AT。配网服务和正常天气轮询各自管理连接与串口读取位置。等待 AT 应答期间也接收 +IPD 数据。串口中断只收字节。 

 */
#include <stdio.h>
#include <string.h>
#include "provision.h"
#include "portal_page.h"
#ifdef CLOCK_TEST
#include "fake_device.h"
#else
#include "stm32f10x.h"
#include "esp8266.h"
#include "Serial.h"
#include "Boot_Screen.h"
#include "delay.h"
#include "screen_data.h"
#include "cw_data.h"
#include "setup_ap.h"
#endif
typedef char CheckSetupPassword[(sizeof(SETUP_PASS)>=9 && sizeof(SETUP_PASS)<=17)?1:-1];

/* 配网服务容量 —— 同时最多接收 2 个 HTTP 请求，UDP 保留连接号 4。
 * 已有配置时先等 18 秒；有手机进入时，从热点启动计时，最长开放 4 分钟。 */
#define HTTP_SLOTS 2
#define UDP_ID 4
#define BLOCK 1400u
#define ACTIVE_MS 240000u
#define WINDOW_MS 18000u
#define SLOT_MS 6500u
#define AT_MS 1800u
#define PROMPT 2
#define SENT 3
#define OK 1
#define BAD (-1)

/* HTTP 请求槽 —— 保存同一连接的分段数据；id 为 -1 时空闲。 */
typedef struct {
    char text[HTTP_CAP];
    uint32_t started;
    unsigned used;
    int id,kind;
    char *body;
} Request;
typedef struct {
    Request http[HTTP_SLOTS];
    Scan scan;
    char scan_reply[AP_MAX*44+1];
    char line[256];
    char cmd[224];
    uint8_t dns[272];
    char destination[36];
    unsigned dns_len,line_len,remaining;
    int link,slot,udp,fault,active,scanning,has_ip,ap_ip,old_at;
    uint32_t busy_since;
} Transport;

/* at 保存当前 AT 会话；current 用于试连或正常运行，trial 保存待确认的提交。 */
static Transport at;
static Settings current,trial;
static const char *reason;

/* Setup_City —— 返回当前城市 ID，供天气请求拼接 location。 */
const char *Setup_City(void) { return current.city; }

/* Setup_Key —— 实况、预报和生活指数都读当前配置，试连时使用刚提交的私钥。 */
const char *Setup_Key(void) { return current.key; }

/* age —— 计算距 t 的毫秒数；无符号减法可跨过毫秒计数回绕。 */
static unsigned age(uint32_t t) { return (unsigned)(delay_uptime()-t); }

/* release —— 按连接号释放 HTTP 请求槽。 */
static void release(int id)
{
    int i;
    for(i=0;i<HTTP_SLOTS;i++) if(at.http[i].id==id) at.http[i].id=-1;
}

/* reserve —— 找已有的请求槽，或初始化空槽。
 * 返回：槽下标；-1 表示已满，数据仍按长度读完以保持串口同步。 */
static int reserve(int id)
{
    int i;
    for(i=0;i<HTTP_SLOTS;i++) if(at.http[i].id==id) return i;
    for(i=0;i<HTTP_SLOTS;i++){
        Request *r=at.http+i;
        if(r->id<0){
            r->id=id;
            r->used=0;
            r->kind=REQ_MORE;
            r->started=delay_uptime();
            r->body=0;
            return i;
        }
    }
    return -1; /* 请求槽已满，由 ESP 在空闲超时后关闭多余连接。 */
}

/* 先解析 +IPD 的长度，再按字节接收数据，其中可以包含回车、换行和零字节。只有可选的 UDP 连接需要来源地址。 
 */
/* begin_packet —— 拆出 +IPD 的连接号和长度，确定后续数据的去向。
 * 说明：UDP 还要记录发送者地址和端口；无法接收的数据仍按报文长度消耗。 */
static void begin_packet(char *p)
{
    unsigned n=0;
    char *s,*port;
    int id=*p++-'0';
    if(id<0 || id>4 || *p++!=',' || *p<'0' || *p>'9') goto broken;
    while(*p>='0' && *p<='9'){
        n=n*10+(*p++-'0');
        if(n>4096) goto broken;
    }
    if(!n || (*p && *p!=',')) goto broken;
    at.link=id;
    at.remaining=n;
    at.busy_since=delay_uptime();
    at.slot=-1;
    if(id==UDP_ID && at.udp){
        at.dns_len=0;
        if(n>256 || *p!=',') return;
        ++p;
        if(*p=='"') ++p;
        s=p;
        while((*p>='0' && *p<='9') || *p=='.') ++p;
        if(*p=='"') *p++=0;
        if(*p!=',' || p-s>15 || strncmp(s,"192.168.4.",10)) return;
        *p++=0;
        port=p;
        while(*p>='0' && *p<='9') ++p;
        if(*p || p==port || p-port>5) return;
        sprintf(at.destination,",\"%s\",%s",s,port);
        at.slot=-2;
    }else at.slot=reserve(id);
    return;
broken:
    at.fault=1;
}

/* payload —— 消耗一个 +IPD 数据字节。
 * 说明：DNS 整包处理；HTTP 可跨多个 +IPD，收够后才提交给上层。 */
static void payload(unsigned char c)
{
    --at.remaining;
    if(at.slot==-2){
        at.dns[at.dns_len++]=c;
        if(!at.remaining) at.dns_len=DNS_Answer(at.dns,at.dns_len);
    }else if(at.slot>=0){
        Request *r=at.http+at.slot;
        if(r->used>=HTTP_CAP-1 || r->kind!=REQ_MORE) r->kind=REQ_BAD;
        else r->text[r->used++]=(char)c;
        if(!at.remaining && r->kind==REQ_MORE)
            r->kind=HTTP_Parse(r->text,r->used,&r->body);
    }
}

/* line_event —— 识别 ESP 的 AT 文本行，更新连接、IP 和扫描状态。 */
static int line_event(char *p)
{
    if(!strcmp(p,"OK") || !strcmp(p,"no change")) return OK;
    if(!strcmp(p,"SEND OK")) return SENT;
    if(!strcmp(p,"ERROR") || !strcmp(p,"FAIL") || !strcmp(p,"SEND FAIL") ||
       !strncmp(p,"busy ",5)) return BAD;
    if(p[0]>='0' && p[0]<='4' && !strcmp(p+1,",CLOSED")) release(p[0]-'0');
    if(!strncmp(p,"+STA_CONNECTED:",15)) at.active=1;
    if(!strncmp(p,"+CIFSR:STAIP,\"",14) && p[14]>='1' && p[14]<='9') at.has_ip=1;
    if(!strcmp(p,"+CIFSR:APIP,\"192.168.4.1\"")) at.ap_ip=1;
    if(at.scanning) Scan_Line(&at.scan,p);
    return 0;
}

/* 只返回 AT 应答事件。HTTP 正文按长度接收，其中的字样不会被识别成串口应答。 */
/* pump —— 从环形队列读取一批字节，区分 AT 响应和 +IPD 数据。
 * 返回：提示符、发送完成、成功、失败，或 0 表示暂无结果。 */
static int pump(void)
{
    int ch=-1;
    unsigned n,budget=2560;
    while(budget-- && (ch=Serial_SetupRead())>=0){
        if(at.remaining){payload((unsigned char)ch);continue;}
        if(ch=='\r') continue;
        if(ch=='>' && !at.line_len) return PROMPT;
        if(ch==' ' && !at.line_len) continue;
        if(ch=='\n'){
            if(!at.line_len) continue;
            n=at.line_len;
            at.line_len=0;
            if(n>=sizeof at.line) continue;
            at.line[n]=0;
            ch=line_event(at.line);
            if(ch) return ch;
        }else if(ch==':' && at.line_len>=5 && at.line_len<sizeof at.line &&
                 !memcmp(at.line,"+IPD,",5)){
            at.line[at.line_len]=0;
            at.line_len=0;
            begin_packet(at.line+5);
            if(at.fault) return BAD;
        }else if(at.line_len<sizeof at.line) at.line[at.line_len++]=(char)ch;
    }
    if(ch==-2 || (at.remaining && age(at.busy_since)>3000)) at.fault=1;
    return at.fault?BAD:0;
}

/* wait_for —— 等指定的 AT 事件，期间继续接收 HTTP 和 DNS。
 * 参数：timeout 为毫秒；超时后标记故障，避免迟到的响应串到下一条命令。 */
static int wait_for(int wanted,unsigned timeout)
{
    uint32_t anchor=delay_uptime();
    int r;
    while(age(anchor)<timeout){
        r=pump();
        if(r==wanted) return 1;
        if(r==BAD) return 0;
        delay_ms(1);
    }
    /* 超时后标记故障，防止迟到的应答被下一条命令误用。 */
    at.fault=1;
    return 0;
}

/* command —— 有界清理待处理事件，再发送普通 AT 命令。
 * 返回：收到 OK 或 no change 时返回 1。 */
static int command(const char *s,unsigned timeout)
{
    uint32_t t=delay_uptime();
    delay_ms(12);
    while(!at.fault && pump()!=0){
        if(age(t)>100) at.fault=1;
    }
    if(at.fault) return 0;
    Serial_SendString(2,(char *)s);
    return wait_for(OK,timeout);
}

/* send_block —— 先等 CIPSEND 的 >，再发固定长度数据并等 SEND OK。
 * 参数：to 对 TCP 为空串，UDP 用它指定目标地址和端口。 */
static int send_block(int id,const void *data,unsigned len,const char *to)
{
    if(!len || at.fault) return 0;
    delay_ms(12);
    sprintf(at.cmd,"AT+CIPSEND=%d,%u%s\r\n",id,len,to);
    Serial_SendString(2,at.cmd);
    if(!wait_for(PROMPT,AT_MS)) return 0;
    Serial_SendArray(2,(uint8_t*)data,(uint16_t)len);
    return wait_for(SENT,3500);
}

/* close_link —— 释放请求槽并通知 ESP 关闭连接。 */
static void close_link(int id)
{
    int i;
    for(i=0;i<HTTP_SLOTS;i++) if(at.http[i].id==id) break;
    if(i==HTTP_SLOTS) return; /* 对端已经报告连接关闭。 */
    release(id);
    sprintf(at.cmd,"AT+CIPCLOSE=%d\r\n",id);
    command(at.cmd,AT_MS);
}

/* reply —— 写 HTTP 响应头和分段响应体，完成后关闭连接。
 * 参数：gzip 为 1 时发送压缩后的配网页。 */
static void reply(int id,const char *status,const void *data,unsigned len,int gzip)
{
    char header[200];
    const uint8_t *p=(const uint8_t*)data;
    unsigned n=(unsigned)sprintf(header,"HTTP/1.1 %s\r\nConnection: close\r\nCache-Control: no-store\r\n"
       "Content-Length: %u\r\n%s\r\n",status,len,
       gzip?"Content-Type: text/html; charset=utf-8\r\nContent-Encoding: gzip\r\n":
            "Content-Type: text/plain; charset=utf-8\r\n");
    if(send_block(id,header,n,"")){
        while(len){
            n=len>BLOCK?BLOCK:len;
            if(!send_block(id,p,n,"")) break;
            p+=n;
            len-=n;
        }
    }
    close_link(id);
}

/* service —— 处理扫描、配网页、提交或门户探测。
 * 返回：1 表示收到合法配置，外层将停止服务并试连。 */
static int service(Request *r)
{
    int id=r->id;
    unsigned n;
    if(r->kind==REQ_MORE){
        if(age(r->started)>SLOT_MS && !at.remaining) close_link(id);
        return 0;
    }
    switch(r->kind){
    case REQ_PAGE:
        at.active=1;
        reply(id,"200 OK",web_gz,sizeof web_gz,1);
        break;
    case REQ_SCAN:
        at.active=1;
        at.scan.count=0;
        at.scanning=1;
        if(!command("AT+CWLAP\r\n",14000)) at.scan.count=0;
        at.scanning=0;
        /* 只返回城市下标和是否已保存密钥，手机不会收到已存的凭据。 */
        n=0;
        if(Settings_Load(&trial)){
            n=(unsigned)sprintf(at.scan_reply,"@%d,%d\n",City_Index(trial.city),trial.key[0]!=0);
            memset(&trial,0,sizeof trial);
        }
        n+=Scan_Format(&at.scan,at.scan_reply+n);
        reply(id,"200 OK",at.scan_reply,n,0);
        break;
    case REQ_SAVE:
        if(!Settings_Decode(&trial,r->body)){
            reply(id,"400 Bad Request","INVALID",7,0);
            break;
        }
        /* 先确认收到表单，联网和写入配置的结果由后续试连决定。 */
        reply(id,"200 OK","OK",2,0);
        return 1;
    case REQ_REDIRECT:
        reply(id,"302 Found\r\nLocation: http://192.168.4.1/","",0,0);
        break;
    case REQ_ICON:
        reply(id,"204 No Content","",0,0);
        break;
    default:
        reply(id,"400 Bad Request","",0,0);
    }
    return 0;
}

/* acquire —— 初始化配网会话并接管 USART2。
 * 说明：ESP-AT 新版用 SYSSTORE=0，旧版优先使用带 _CUR 后缀的命令。 */
static void acquire(void)
{
    int i;
    memset(&at,0,sizeof at);
    for(i=0;i<HTTP_SLOTS;i++) at.http[i].id=-1;
    Serial_SetupMode(1);
    /* ESP-AT 2.x 用 SYSSTORE=0 禁止保存参数，旧版优先使用 _CUR 命令。 */
    if(!command("ATE0\r\n",AT_MS)) {at.fault=1;return;}
    if(!command("AT+SYSSTORE=0\r\n",AT_MS)) at.old_at=1;
}

/* wifi_set —— 设置 ESP 无线参数，兼容旧版 AT 命令格式。 */
static int wifi_set(const char *name,const char *value)
{
    if(at.old_at){
        sprintf(at.cmd,"AT+%s_CUR=%s\r\n",name,value);
        if(command(at.cmd,3500)) return 1;
    }
    sprintf(at.cmd,"AT+%s=%s\r\n",name,value);
    return command(at.cmd,3500);
}

/* open_ap —— 关闭路由器侧连接，启动配网热点、DHCP 和 HTTP。
 * 说明：模块支持带来源信息的 UDP 时，再启用本地 DNS 响应。 */
static int open_ap(void)
{
    /* 只在配网热点上提供表单。关闭自动连接，断开旧网络，并检查站点没有取得 IP。 
 */
    command("AT+CWAUTOCONN=0\r\n",AT_MS);
    if(!wifi_set("CWMODE","3")) return 0;
    command("AT+CWQAP\r\n",AT_MS);
    at.has_ip=0;
    if(!command("AT+CIFSR\r\n",AT_MS) || at.has_ip) return 0;
    if(!wifi_set("CWSAP","\"WeatherClock\",\"" SETUP_PASS "\",6,3,1,0") &&
       !wifi_set("CWSAP","\"WeatherClock\",\"" SETUP_PASS "\",6,3")) return 0;
    if(!at.ap_ip && !wifi_set("CIPAP","\"192.168.4.1\"")) return 0;
    if(at.old_at) command("AT+CWDHCP_CUR=2,1\r\n",AT_MS);
    else command("AT+CWDHCP=1,3\r\n",AT_MS);
    command("AT+CWLAPOPT=1,31\r\n",AT_MS);
    if(!command("AT+CIPMODE=0\r\n",AT_MS) || !command("AT+CIPMUX=1\r\n",AT_MS)) return 0;
    /* 支持来源地址时，给手机的配网探测提供本地 DNS 响应。普通 HTTP 访问可以独立使用。 
 */
    if(command("AT+CIPDINFO=1\r\n",AT_MS))
        at.udp=command("AT+CIPSTART=4,\"UDP\",\"192.168.4.2\",53,53,2\r\n",3500);
    if(!command("AT+CIPSERVER=1,80\r\n",AT_MS)) return 0;
    command("AT+CIPSTO=20\r\n",AT_MS);
    return !at.fault;
}

/* serve —— 运行开机配网页，交替处理串口、HTTP 和 DNS。
 * 返回：1 已提交，0 超时，-1 服务异常。 */
static int serve(int configured)
{
    uint32_t start;
    unsigned n;
    int i;
    static uint8_t dns_reply[272];
    static char peer[36];
    if(!open_ap()) return -1;
    Boot_Setup(reason,SETUP_PASS,configured);
    start=delay_uptime();
    while(!at.fault && age(start)<((configured && !at.active)?WINDOW_MS:ACTIVE_MS)){
        pump();
        if(at.remaining || at.fault){delay_ms(1);continue;}
        if(configured && at.active){
            configured=0;
            Boot_Setup("SETUP MODE",SETUP_PASS,0);
        }
        for(i=0;i<HTTP_SLOTS;i++){
            if(at.http[i].id>=0 && service(&at.http[i])) return 1;
            if(at.fault || at.remaining) break;
        }
        if(!at.remaining && at.dns_len){
            /* 等待发送提示符时，可能收到下一条 DNS 请求。 */
            n=at.dns_len;
            memcpy(dns_reply,at.dns,n);
            strcpy(peer,at.destination);
            at.dns_len=0;
            send_block(UDP_ID,dns_reply,n,peer);
        }
        delay_ms(1);
    }
    return at.fault?-1:0;
}

/* station —— 关闭配网热点，用 current 试连路由器。
 * 返回：读到非零的 STA IP 时返回 1。 */
static int station(void)
{
    int ok;
    unsigned attempt,poll;
    Boot_SetupStatus("Testing WiFi");
    if(!wifi_set("CWMODE","1") ||
       !command("AT+CIPMODE=0\r\n",AT_MS) ||
       !command("AT+CIPMUX=0\r\n",AT_MS)) return 0;
    for(attempt=0;attempt<2 && !at.fault;attempt++){
        Join_Command(at.cmd,&current,at.old_at?"_CUR":"");
        ok=command(at.cmd,25000);
        if(!ok && at.old_at && !at.fault){
            Join_Command(at.cmd,&current,"");
            ok=command(at.cmd,25000);
        }
        for(poll=0;ok && poll<10 && !at.fault;poll++){
            at.has_ip=0;
            if(command("AT+CIFSR\r\n",AT_MS) && at.has_ip) return 1;
            delay_ms(400);
        }
        delay_ms(500);
    }
    return 0;
}

/* validate_city —— 调用实况接口，核对返回城市 ID 并解析天气。
 * 说明：接口权限、密钥或实况校验失败时，保留旧 Flash 配置。 */
static int validate_city(void)
{
    unsigned tries;
    Boot_SetupStatus("Test key & city");
    for(tries=0;tries<2;tries++){
        if(Get_Weather(sd_body,CW_BODY_MAX)==0){
            if(strstr(sd_body,"AP010006") || strstr(sd_body,"AP010010")){
                reason="CITY DENIED";
                return 0;
            }
            if(strstr(sd_body,"AP010003")){
                reason="CHECK API KEY";
                return 0;
            }
            if(strstr(sd_body,current.city) && !CW_ParseNow(sd_body)) return 1;
        }
        delay_ms(1200);
    }
    reason="WEATHER FAILED";
    return 0;
}

/* 收到合法配置后先停止配网服务，再尝试连接路由器。通过模块复位从多连接 HTTP 切换到单连接天气模式。 

 */
/* Setup_Boot —— 开机配网入口，负责热点窗口、试连、实况校验和保存。
 * 返回：0 已联网；其他值由 Boot_Screen_Error 显示错误。 */
int Setup_Boot(void)
{
    int saved,submitted,error,joined;
    unsigned failures=0;
    ESP8266_Echo=0;
    /* 从旧版本升级时可以沿用网络配置，填入私钥之前保持配网模式。 */
    saved=Settings_Load(&current) && current.key[0];
    reason=saved?"CHANGE WIFI?":"FIRST SETUP";
    for(;;){
        error=ESP8266_Prepare();
        if(error) return error;
        acquire();
        submitted=serve(saved);
        /* 退出热点后先停 HTTP 并释放连接，再复位 ESP 进入单连接模式。 */
        if(!at.fault){
            command("AT+CIPSERVER=0\r\n",AT_MS);
            command("AT+CIPCLOSE=5\r\n",AT_MS);
            command("AT+CIPDINFO=0\r\n",AT_MS);
            wifi_set("CWMODE","1");
        }
        Serial_SetupMode(0);
        if(submitted<0){
            if(++failures<2) continue;
            if(!saved){
                ESP8266_Prepare();
                return 6;
            }
            submitted=0;
        }
        failures=0;
        if(!submitted && !saved) return 7;
        /* 只替换本次试连用的配置；校验通过才提交到 Flash。 */
        if(submitted) current=trial;
        memset(&trial,0,sizeof trial);
        Boot_SetupStatus(submitted?"Checking...":"Connecting");
        error=ESP8266_Prepare();
        if(error) return error;
        acquire();
        joined=station();
        Serial_SetupMode(0);
        memset(&at,0,sizeof at);
        if(!joined) reason="WIFI FAILED";
        else if(!submitted) break;
        else if(validate_city()){
            if(!Settings_Save(&current)) return 8;
            Boot_SetupStatus("Saved");
            delay_ms(900);
            break;
        }
        Boot_SetupStatus(reason);
        memset(&current,0,sizeof current);
        delay_ms(1800);
        /* 保留旧 Flash 配置页，重新开放热点以便再次提交。 */
        saved=0;
    }
    memset(current.pass,0,sizeof current.pass);
    Boot_Screen_Init();
    Boot_Screen_Step(5);
    return 0;
}
