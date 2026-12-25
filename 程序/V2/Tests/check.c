/* 在电脑上用模拟数据驱动固件的 AT、HTTP、配置和 Flash 处理流程。 */
/* 主机端回归测试 —— 用串口与 Flash 桩覆盖配网、扫描、HTTP、断电恢复等路径。 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <assert.h>
#include <stddef.h>
#include "provision.h"
#include "fake_device.h"

static union {uint32_t align; unsigned char data[2048];} flash;
static int locked=1,left=-1,erase_count,drop_write,erase_failure;
void *flash_ptr(uint32_t addr){
    assert(addr>=0x0800F800 && addr<0x08010000);
    return flash.data+(addr-0x0800F800);
}
void FLASH_ClearFlag(unsigned n){assert(n==7);}
void FLASH_Unlock(void){assert(locked);locked=0;}
void FLASH_Lock(void){assert(!locked);locked=1;}
int FLASH_ErasePage(uint32_t addr){
    assert(!locked && !(addr&1023));
    if(erase_failure) return 1;
    ++erase_count;
    memset(flash_ptr(addr),255,1024);
    return 0;
}
int FLASH_ProgramHalfWord(uint32_t addr,uint16_t x){
    uint16_t y;
    assert(!locked && !(addr&1));
    memcpy(&y,flash_ptr(addr),2);
    assert(y==65535);
    if(!left) return 1;
    if(left>0)--left;
    if(!drop_write) memcpy(flash_ptr(addr),&x,2);
    return 0;
}

static void test_storage(void)
{
    Settings a={"A","old+1234","WX4FBXXFKE4F","Old_Test_Key"},b={"B","hello%12","WW56FQXV5ZHB","New-Test.Key~"},out;
    int i;
    memset(flash.data,255,2048);
    assert(!Settings_Load(&out));
    assert(Settings_Save(&a));
    assert(Settings_Save(&a) && erase_count==1);
    assert(Settings_Decode(&out,"1\n\nKEEP") && !strcmp(out.ssid,"A") && !strcmp(out.pass,"old+1234") && !strcmp(out.city,"WWGQDCW6TBW1"));
    assert(!strcmp(out.key,"Old_Test_Key"));
    assert(Settings_Decode(&out,"0\nNew-Test.Key~\nKEEP") && !strcmp(out.key,b.key));
    assert(!strcmp(out.ssid,"A") && !strcmp(out.pass,"old+1234"));
    assert(Settings_Decode(&out,"0\n\nGuest\n") && !strcmp(out.key,a.key));
    assert(!out.pass[0] && !strcmp(out.ssid,"Guest"));
    assert(!Settings_Decode(&out,"0\nBad#key\nKEEP"));
    erase_failure=1;
    assert(!Settings_Save(&b) && locked);
    erase_failure=0;
    drop_write=1;
    assert(!Settings_Save(&b) && locked);
    drop_write=0;
    for(i=0;i<82;i++){
        left=i;
        assert(!Settings_Save(&b) && locked);
        assert(Settings_Load(&out) && !memcmp(&a,&out,sizeof a));
    }
    left=-1;
    assert(Settings_Save(&b));
    assert(Settings_Load(&out) && !memcmp(&b,&out,sizeof b));
    flash.data[1024+116]^=1;
    assert(Settings_Load(&out) && !memcmp(&a,&out,sizeof a));
    flash.data[4]^=1;
    assert(!Settings_Load(&out));
    puts("PASS flash: erase/readback, 82 interrupted writes, rollback, corruption, unchanged");
}

/* 按 V2.0 的实际偏移构造旧记录，验证两页升级时断电也能恢复。 */
static void test_upgrade(void)
{
    Settings cfg;
    unsigned char *p=flash.data;
    uint16_t crc=65535;
    unsigned i,j;
    memset(p,255,2048);
    memset(p,0,120);
    p[0]=1;
    p[4]=2;
    p[5]=0x57;
    strcpy((char*)p+6,"known");
    strcpy((char*)p+39,"old+1234");
    strcpy((char*)p+103,"WX4FBXXFKE4F");
    for(i=0;i<116;i++){
        crc^=p[i];
        for(j=0;j<8;j++) crc=(uint16_t)((crc>>1)^((crc&1)?0xa001:0));
    }
    memcpy(p+116,&crc,2);
    p[118]=0x3c;
    p[119]=0xa5;
    assert(Settings_Load(&cfg) && !cfg.key[0] && !Settings_Valid(&cfg));
    assert(!Settings_Decode(&cfg,"0\n\nKEEP"));
    assert(Settings_Decode(&cfg,"0\nMyKey\nKEEP"));
    assert(!strcmp(cfg.pass,"old+1234") && !strcmp(cfg.ssid,"known"));
    left=81;
    assert(!Settings_Save(&cfg));
    assert(Settings_Load(&cfg) && !cfg.key[0]);
    left=-1;
    assert(Settings_Decode(&cfg,"0\nMyKey\nKEEP") && Settings_Save(&cfg));
    assert(Settings_Load(&cfg) && !strcmp(cfg.key,"MyKey"));
    assert(p[4]==2 && p[1024+4]==3);
    puts("PASS migration V2.0, required first key, interrupted upgrade, dual-page restore");
}

static void test_forms(void)
{
    char body[256],join[224],code[13];
    Settings cfg;
    int i;
    memset(flash.data,255,sizeof flash.data);
    assert(!Settings_Decode(&cfg,"0\n\nGuest\n"));
    assert(!Settings_Decode(&cfg,"0\nKEY\nKEEP"));
    assert(!Settings_Decode(&cfg,"0\nGuest\n"));
    assert(!Settings_Decode(&cfg,"0\nkey&location=test\nGuest\n"));
    assert(!Settings_Decode(&cfg,"0\nkey with space\nGuest\n"));
    assert(!Settings_Decode(&cfg,"0\nbad\rkey\nGuest\n"));
    assert(!Settings_Decode(&cfg,"0\nkey\nGuest\n\n"));
    for(i=0;City_Get((unsigned)i,code);++i){
        sprintf(body,"%d\nTest-key_0\nA+B &%%\nP+&@1234",i);
        assert(Settings_Decode(&cfg,body) && !strcmp(cfg.city,code));
    }
    assert(i==372);
    assert(!Settings_Decode(&cfg,"372\nTestKey\nx\n"));
    assert(!Settings_Decode(&cfg,"1\nTestKey\nx\n1234"));
    assert(!Settings_Decode(&cfg,"-1\nTestKey\nx\n12345678"));
    assert(!Settings_Decode(&cfg,"1\nTestKey\na\r\nabcd1234"));
    assert(!Settings_Decode(&cfg,"1\nTestKey\nx\nabcd1234\n"));
    assert(!Settings_Decode(&cfg,"1\nTestKey\n\n12345678"));
    assert(Settings_Decode(&cfg,"0\nTestKey\nnet\n"));
    assert(Settings_Decode(&cfg,"0\nTestKey\nA,B\"C\\D\n1234%+,&"));
    Join_Command(join,&cfg,"_CUR");
    assert(!strcmp(join,"AT+CWJAP_CUR=\"A\\,B\\\"C\\\\D\",\"1234%+\\,&\"\r\n"));
    /* 最大正文为 3 位城市下标、40 字节私钥、32 字节网络名、63 字节密码和三个换行。 */
    memset(body,',',sizeof body);
    memcpy(body,"371\n",4);
    memset(body+4,'a',40);
    body[44]='\n';
    body[77]='\n';
    body[141]=0;
    assert(Settings_Decode(&cfg,body) && strlen(cfg.key)==40);
    Join_Command(join,&cfg,"_CUR");
    assert(strlen(join)<sizeof join);
    body[141]='x';body[142]=0;assert(!Settings_Decode(&cfg,body));
    body[141]=0;
    body[77]='x';body[78]='\n';assert(!Settings_Decode(&cfg,body));
    body[78]=',';body[77]='\n';
    body[44]='a';body[45]='\n';assert(!Settings_Decode(&cfg,body));
    body[44]='\n';body[45]=',';
    assert(Settings_Decode(&cfg,body));
    strcpy(cfg.city,"WX4G17JWZEK7");
    strcpy(cfg.ssid,"net");cfg.pass[0]=0;
    assert(!Settings_Valid(&cfg) && !Settings_Save(&cfg));
    puts("PASS 372 IDs, input limits, invalid district, open network, AT escaping");
}

static void test_scan(void)
{
    Scan s={0};
    char out[AP_MAX*44+1],line[160];
    int i;
    Scan_Line(&s,"+CWLAP:(4,\"Only5G\",-36,\"a\",36)");
    Scan_Line(&s,"+CWLAP:(4,\"\",-14,\"a\",6)");
    Scan_Line(&s,"+CWLAP:(4,\"No\",-14,\"a\",0)");
    Scan_Line(&s,"+CWLAP:(4,\"broken\",-14,\"a\",)");
    Scan_Line(&s,"+CWLAP:(4,\"broken\",-14,\"a\",14)");
    assert(s.count==0);
    Scan_Line(&s,"+CWLAP:(4,\"same5G\",-75,\"a\",6)");
    Scan_Line(&s,"+CWLAP:(3,\"same5G\",-40,\"b\",11,0,0)");
    Scan_Line(&s,"+CWLAP:(4,\"same5G\",-41,\"b\",13)");
    Scan_Line(&s,"+CWLAP:0,\"a\\,b\\\"c\\\\d\",-55,\"cd\",1");
    assert(s.count==2);
    Scan_Format(&s,out);
    assert(!strcmp(out,"1,-40,11,same5G\n0,-55,1,a,b\"c\\d\n"));
    s.count=0;
    for(i=99;i>0;--i){
        sprintf(line,"+CWLAP:(4,\"n%d\",-%d,\"a\",13,0,0)",i,i);
        Scan_Line(&s,line);
    }
    assert(s.count==AP_MAX && s.ap[0].power==-1 && s.ap[23].power==-24);
    assert(Scan_Format(&s,out)<sizeof out);
    puts("PASS radio: dedup, channel filter, auth, ordering, top 24 out of 99, escaped fields");
}

static int parse(const char *s)
{
    char buf[HTTP_CAP],*body;
    strcpy(buf,s);
    return HTTP_Parse(buf,(unsigned)strlen(buf),&body);
}
static uint8_t question[]={0x12,0x33,1,0,0,1,0,0,0,0,0,0,3,'w','w','w',2,'c','n',0,0,1,0,1};
static void test_http(void)
{
    char *body,temp[HTTP_CAP],raw[]="POST /save HTTP/1.1\r\nHost: 192.168.4.1\r\nx-clock: 2\r\nContent-Length: 4\r\n\r\n0\na\n";
    uint8_t q[272];
    unsigned i;
    assert(parse("GET / HTTP/1.1\r\nHost: 192.168.4.1\r\n\r\n")==REQ_PAGE);
    assert(parse("GET /scan HTTP/1.1\r\nHost: 192.168.4.1\r\n\r\n")==REQ_SCAN);
    assert(parse("GET /generate_204 HTTP/1.1\r\n\r\n")==REQ_REDIRECT);
    assert(parse("GET / HTTP/1.1\r\nHost: foreign.invalid\r\n\r\n")==REQ_REDIRECT);
    assert(parse("POST /save HTTP/1.1\r\nHost: foreign.invalid\r\nX-Clock: 2\r\nContent-Length: 4\r\n\r\n0\na\n")==REQ_BAD);
    assert(parse("GET /hotspot-detect.html HTTP/1.1\r\n\r\n")==REQ_REDIRECT);
    for(i=0;i<strlen(raw);i++){
        strcpy(temp,raw);assert(HTTP_Parse(temp,i,&body)==REQ_MORE);
    }
    assert(parse(raw)==REQ_SAVE);
    assert(parse("POST /save HTTP/1.1\r\nHost: 192.168.4.1\r\nContent-Length: 4\r\n\r\n0\na\n")==REQ_BAD);
    assert(parse("POST /save HTTP/1.1\r\nHost: 192.168.4.1\r\nX-Clock: 2\r\nContent-Length:4\r\nContent-Length:4\r\n\r\n0\na\n")==REQ_BAD);
    assert(parse("POST /save HTTP/1.1\r\nHost: 192.168.4.1\r\nX-Clock: 2\r\nContent-Length:65536\r\n\r\n")==REQ_BAD);
    assert(parse("POST /save HTTP/1.1\r\nHost: 192.168.4.1\r\nX-Clock: 2\r\nContent-Length:4\r\nTransfer-Encoding:chunked\r\n\r\n0\na\n")==REQ_BAD);
    assert(HTTP_Parse(temp,HTTP_CAP,&body)==REQ_BAD);
    memcpy(temp,raw,sizeof raw);temp[2]=0;
    assert(HTTP_Parse(temp,(unsigned)strlen(raw),&body)==REQ_BAD);
    memcpy(q,question,sizeof question);
    assert(DNS_Answer(q,sizeof question)==40 && q[7]==1 && q[36]==192 && q[39]==1);
    memcpy(q,question,sizeof question);q[21]=28;
    assert(DNS_Answer(q,sizeof question)==24 && !q[7]);
    memcpy(q,question,sizeof question);q[12]=0xc0;
    assert(!DNS_Answer(q,sizeof question));
    assert(!DNS_Answer(q,4));
    puts("PASS HTTP partial requests, malformed/oversize input, portal probes, DNS A/AAAA");
}

enum Scene { GOOD, PREVIOUS, WRONG, DENIED, NO_API, LOST, TIMEOUT, OLD, OVERFLOW, FLASH_ERROR, IP_MISSING, BAD_DATA, NO_UDP, CITY_ONLY, DHCP_DELAY, INVALID_KEY };
static enum Scene scene;
static uint32_t ticks;
static unsigned limit,wr,rd,read_step,send_len,send_id,used,page,visits,joins,got_dns,got_scan,got_save,got_redirect,portal_port;
static int mode,associated;
static unsigned char fifo[40960],sent[14000];
char sd_body[CW_BODY_MAX];
int ESP8266_Echo;
#include "portal_page.h"
static void queue(const void *p,size_t n)
{
    assert(n+wr<=sizeof fifo);
    memcpy(fifo+wr,p,n);wr+=(unsigned)n;
}
static void put(const char *s){queue(s,strlen(s));}
static void packet(int id,const void *q,unsigned n)
{
    char hdr[80];
    if(scene==OLD || scene==NO_UDP) sprintf(hdr,"\r\n+IPD,%d,%u:",id,n);
    else sprintf(hdr,"\r\n+IPD,%d,%u,192.168.4.2,30123:",id,n);
    put(hdr);queue(q,n);
}
static void send_request(unsigned k)
{
    char req[512],body[128];
    unsigned i=0;
    if(k==0){
        if(scene!=OLD && scene!=NO_UDP)packet(4,question,sizeof question);
        strcpy(req,"GET /generate_204 HTTP/1.1\r\nHost: test.invalid\r\n\r\n");
    }else if(k==1) strcpy(req,"GET / HTTP/1.1\r\nHost: 192.168.4.1\r\n\r\n");
    else if(k==2) strcpy(req,"GET /scan HTTP/1.1\r\nHost: 192.168.4.1\r\n\r\n");
    else if(k==3){
        char code[13];
        while(City_Get(i,code) && strcmp(code,"WW56FQXV5ZHB")) ++i;
        assert(i<372);
        if(scene==CITY_ONLY) sprintf(body,"%u\n\nKEEP",i);
        else sprintf(body,"%u\nFresh_Token\nclock,home\nPASS+&%%8",i);
        sprintf(req,"POST /save HTTP/1.1\r\nHost: 192.168.4.1\r\nX-Clock: 2\r\nContent-Length: %u\r\n\r\n%s",(unsigned)strlen(body),body);
    }else return;
    packet(0,req,7);
    packet(0,req+7,(unsigned)strlen(req)-9);
    packet(0,req+strlen(req)-2,2);
}
uint32_t delay_uptime(void){return ticks;}
void delay_ms(unsigned ms){ticks+=ms;limit+=ms;assert(limit<900000);}
int ESP8266_Prepare(void){
    assert(!mode);
    associated=0;
    portal_port=0;
    return 0;
}
void Serial_SetupMode(int on){mode=on;wr=rd=0;}
int Serial_SetupRead(void){
    assert(mode);
    if(scene==OVERFLOW) return -2;
    if(rd>=wr || ++read_step%13==0) return -1;
    return fifo[rd++];
}
void Boot_Setup(const char *text,const char *pin,int saved){
    assert(!strcmp(pin,SETUP_PASS) && portal_port==80);
    if(!strcmp(text,"SETUP MODE"))return;
    ++visits;
    if(visits>1){
        assert(!saved);
        if(scene==DENIED) assert(!strcmp(text,"CITY DENIED"));
        else if(scene==INVALID_KEY) assert(!strcmp(text,"CHECK API KEY"));
        else if(scene==NO_API||scene==BAD_DATA) assert(!strcmp(text,"WEATHER FAILED"));
        else assert(!strcmp(text,"WIFI FAILED"));
        return;
    }
    if(scene!=TIMEOUT && scene!=PREVIOUS)send_request(0);
}
void Boot_SetupStatus(const char *text){assert(*text);}
void Boot_Screen_Init(void){}
void Boot_Screen_Step(unsigned step){assert(step==5);}
int Get_Weather(char *body,unsigned cap){
    assert(!mode && associated && !portal_port);
    assert(!strcmp(Setup_City(),"WW56FQXV5ZHB"));
    assert(!strcmp(Setup_Key(),scene==CITY_ONLY?"Old_Token":"Fresh_Token"));
    if(scene==INVALID_KEY){
        strcpy(body,"{\"status_code\":\"AP010003\"}");
        return 0;
    }
    if(scene==NO_API) return 1;
    if(scene==DENIED) strcpy(body,"{\"status_code\":\"AP010006\"}");
    else if(scene==BAD_DATA) strcpy(body,"{\"id\":\"WW56FQXV5ZHB\",\"now\":{}}");
    else sprintf(body,"HTTP/1.0 200 OK\r\n\r\n{\"results\":[{\"location\":{\"id\":\"%s\"},\"now\":{\"text\":\"Sunny\",\"code\":\"0\",\"temperature\":\"22\"}}]}",Setup_City());
    assert(strlen(body)<cap);
    return 0;
}
static void finish_http(void){
    char *payload;
    sent[used]=0;
    payload=strstr((char*)sent,"\r\n\r\n");
    assert(payload && !strstr((char*)sent,"PASS+"));
    payload+=4;
    assert(!strstr((char*)sent,"Old_Token") && !strstr((char*)sent,"Fresh_Token"));
    if(page==0){
        assert(strstr((char*)sent,"302 Found")&&strstr((char*)sent,"Location: http://192.168.4.1/"));got_redirect++;
    }else if(page==1){
        assert(strstr((char*)sent,"Content-Encoding: gzip"));
        assert((size_t)(sent+used-(unsigned char*)payload)==sizeof web_gz);
        assert(!memcmp(payload,web_gz,sizeof web_gz));
    }else if(page==2){
        if(scene!=GOOD){
            assert(!strncmp(payload,"@0,1\n",5));
            payload+=5;
        }
        assert(!strcmp(payload,"1,-44,1,clock,home\n0,-52,11,Guest\n"));
        got_scan++;
    }else if(page==3){assert(!strcmp(payload,"OK"));got_save++;}
    used=0;
    ++page;
    send_request(page);
}
void Serial_SendArray(int id,uint8_t *bytes,uint16_t n){
    assert(id==2 && n==send_len && n<=1400 && n>0);
    if(send_id==4){
        assert(n==40 && bytes[36]==192 && bytes[38]==4 && bytes[39]==1);got_dns++;
    }else{
        assert(send_id==0 && n+used<sizeof sent);
        memcpy(sent+used,bytes,n);used+=n;
    }
    put("\r\nSEND OK\r\n");
}
void Serial_SendString(int id,char *s){
    static const char ok[]="\r\nOK\r\n";
    assert(mode && id==2);
    if(scene==LOST && !strcmp(s,"ATE0\r\n"))return;
    if(scene==OLD && (!strcmp(s,"AT+SYSSTORE=0\r\n") || !strcmp(s,"AT+CIPDINFO=1\r\n"))){put("ERROR\r\n");return;}
    if(scene==NO_UDP && strstr(s,"AT+CIPSTART=4,")){put("ERROR\r\n");return;}
    if(!strcmp(s,"AT+CIPSERVER=1,80\r\n"))portal_port=80;
    if(!strcmp(s,"AT+CIPSERVER=0\r\n"))portal_port=0;
    if(!strncmp(s,"AT+CIPSTART=4,",14))put("4,CONNECT\r\n");
    if(!strcmp(s,"AT+CIFSR\r\n")){
        put("+CIFSR:APIP,\"192.168.4.1\"\r\n");
        if(associated && scene!=IP_MISSING && (scene!=DHCP_DELAY || associated++>3))put("+CIFSR:STAIP,\"192.168.1.18\"\r\n");
        else put("+CIFSR:STAIP,\"0.0.0.0\"\r\n");
    }
    if(!strncmp(s,"AT+CWJAP",8)){
        assert(!portal_port);
        if(scene==OLD)assert(strstr(s,"_CUR="));
        if(scene==PREVIOUS || scene==CITY_ONLY)assert(strstr(s,"\"known\",\"12345678\""));
        else assert(strstr(s,"\"clock\\,home\",\"PASS+&%8\""));
        ++joins;
        if(scene==WRONG){put("+CWJAP:2\r\nFAIL\r\n");return;}
        associated=1;
        put("WIFI CONNECTED\r\nWIFI GOT IP\r\n");
    }
    if(!strcmp(s,"AT+CWLAP\r\n")){
        put("+CWLAP:(4,\"Only5\",-10,\"mac\",36)\r\n+CWLAP:(0,\"Guest\",-52,\"mac\",11)\r\n");
        put("+CWLAP:(4,\"clock,home\",-44,\"mac\",1)\r\n+CWLAP:(4,\"clock,home\",-76,\"mac\",6)\r\n");
    }
    if(sscanf(s,"AT+CIPSEND=%u,%u",&send_id,&send_len)==2){
        if(send_id==4)assert(strstr(s,",\"192.168.4.2\",30123"));
        put("\r\nOK\r\n> ");
        return;
    }
    if(!strcmp(s,"AT+CIPCLOSE=0\r\n")){
        put("0,CLOSED\r\nOK\r\n");
        finish_http();return;
    }
    put(ok);
}
static void run_scene(enum Scene which,int rc){
    int result;
    Settings check;
    Settings old={"known","12345678","WX4FBXXFKE4F","Old_Token"};
    scene=which;
    ticks=0xfffff000u;
    wr=rd=limit=read_step=page=visits=joins=got_dns=got_scan=got_save=got_redirect=used=0;
    CW_Reset();
    memset(flash.data,255,2048);
    if(scene!=GOOD && scene!=TIMEOUT && scene!=OVERFLOW && scene!=LOST) assert(Settings_Save(&old));
    erase_failure=scene==FLASH_ERROR;
    result=Setup_Boot();
    erase_failure=0;
    if(result!=rc)fprintf(stderr,"scene %d got %d expected %d ticks %u visits %u page %u\n",scene,result,rc,limit,visits,page);
    assert(result==rc && locked && !mode);
    if(scene==LOST || scene==OVERFLOW){
        assert(limit<5000 && !Settings_Load(&check));
    }else if(scene==TIMEOUT){
        assert(limit>=240000 && !Settings_Load(&check));
    }else if(scene==PREVIOUS){
        assert(!strcmp(Setup_Key(),old.key));
        assert(limit>=18000 && limit<21000 && joins==1 && !strcmp(Setup_City(),old.city));
    }else{
        assert(got_scan==1 && got_save==1 && got_redirect==1 && page==4);
        if(scene!=OLD && scene!=NO_UDP)assert(got_dns==1);
        assert(Settings_Load(&check));
        if(!rc){
            assert(!strcmp(check.city,"WW56FQXV5ZHB") && !strcmp(check.ssid,scene==CITY_ONLY?"known":"clock,home"));
            assert(!strcmp(check.key,scene==CITY_ONLY?old.key:"Fresh_Token"));
            if(scene==DHCP_DELAY) assert(joins==1);
            assert(cw.now.valid && cw.now.temp==22);
        }else assert(!memcmp(&check,&old,sizeof old));
    }
    printf("PASS transport scene %d, result=%d, simulated %ums\n",scene,rc,limit);
}
int main(int argc,char **argv){
    unsigned i=0;
    char code[13];
    if(argc==2 && !strcmp(argv[1],"--cities")){
        while(City_Get(i++,code)) puts(code);
        return 0;
    }
    test_forms();
    test_storage();
    test_upgrade();
    test_scan();
    test_http();
    run_scene(GOOD,0);
    run_scene(PREVIOUS,0);
    run_scene(WRONG,7);
    run_scene(DENIED,7);
    run_scene(INVALID_KEY,7);
    run_scene(NO_API,7);
    run_scene(BAD_DATA,7);
    run_scene(FLASH_ERROR,8);
    run_scene(IP_MISSING,7);
    run_scene(LOST,6);
    run_scene(OVERFLOW,6);
    run_scene(TIMEOUT,7);
    run_scene(OLD,0);
    run_scene(NO_UDP,0);
    run_scene(CITY_ONLY,0);
    run_scene(DHCP_DELAY,0);
    return 0;
}
