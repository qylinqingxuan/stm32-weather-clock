/* ESP-AT 数据和本地配网表单的通用校验，可在电脑上独立测试。 */
#include "provision.h"
#include "portal_cities.h"
#include <stdio.h>
#include <string.h>

/* City_Get —— 解码指定下标的城市 ID。
 * 参数：code 至少 13 字节；返回 1 成功，0 下标越界。 */
int City_Get(unsigned index,char *code)
{
    unsigned i,k,bits;
    const unsigned char *p;
    if(index>=CITY_COUNT) return 0;
    p=city_codes+8*index;
    for(i=0;i<12;i++){
        k=i*5;
        bits=(((unsigned)p[k/8]<<8) | p[k/8+1])>>(11-(k%8));
        code[i]="0123456789BCDEFGHJKMNPQRSTUVWXYZ"[bits&31];
    }
    code[12]=0;
    return 1;
}

/* printable —— 检查字段在容量内以 NUL 结尾，并拒绝 ASCII 控制字符。 */
static int printable(const char *s,unsigned cap)
{
    unsigned i;
    for(i=0;i<cap;i++){
        if(!s[i]) return 1;
        if((unsigned char)s[i]<32 || s[i]==127) return 0;
    }
    return 0;
}

/* City_Index —— 按完整城市 ID 查表，返回下标；查不到返回 -1。 */
int City_Index(const char *id)
{
    unsigned i;
    char code[13];
    for(i=0;City_Get(i,code);i++) if(!strcmp(id,code)) return (int)i;
    return -1;
}

/* Settings_BaseValid —— 新旧配置都要检查网络字段和城市 ID。
 * 说明：开放网络允许空密码。 */
int Settings_BaseValid(const Settings *cfg)
{
    if(!cfg->ssid[0] || !printable(cfg->ssid,sizeof cfg->ssid) ||
       !printable(cfg->pass,sizeof cfg->pass) ||
       (cfg->pass[0] && strlen(cfg->pass)<8) || cfg->city[12]) return 0;
    return City_Index(cfg->city)>=0;
}

/* Settings_Valid —— 私钥直接放进请求网址，只接受无需转义的字符。
 * 说明：拒绝空密钥、控制符和额外的查询参数，校验范围不能越过数组。 */
int Settings_Valid(const Settings *cfg)
{
    unsigned i;
    for(i=0;i<sizeof cfg->key;i++){
        unsigned char c=(unsigned char)cfg->key[i];
        if(!c) return i!=0 && Settings_BaseValid(cfg);
        if((c>='a' && c<='z') || (c>='A' && c<='Z') ||
           (c>='0' && c<='9') || c=='_' || c=='-' || c=='.' || c=='~') continue;
        return 0;
    }
    return 0;
}

/* 没有数字或数值超出范围时返回 -1。 */
/* number —— 读取 0～65535 的十进制整数，成功后推进输入指针。 */
static int number(const char **s)
{
    const char *p=*s;
    int x=0;
    if(*p<'0'||*p>'9') return -1;
    while(*p>='0'&&*p<='9'){
        x=x*10+(*p++-'0');
        if(x>65535) return -1;
    }
    *s=p;
    return x;
}

/* Settings_Decode —— 按换行依次读城市下标、私钥和网络信息。
 * 参数：网络信息可以是 KEEP，或由换行分开的网络名和密码。
 * 说明：私钥留空时必须能读到已经验证的密钥。旧版记录只提供网络和城市。
 * 返回：1 表示可以试连，0 表示字段不合法或没有可沿用的设置。 */
int Settings_Decode(Settings *dst,char *body)
{
    const char *p=body,*key,*network,*password;
    int id=number(&p);
    unsigned len;
    int keep;
    memset(dst,0,sizeof *dst);
    if(id<0 || *p!='\n') return 0;
    key=p+1;
    network=strchr(key,'\n');
    if(!network) return 0;
    len=(unsigned)(network-key);
    if(len>=sizeof dst->key) return 0;
    ++network;
    keep=!strcmp(network,"KEEP");
    if((keep || !len) && !Settings_Load(dst)) return 0;
    if(!City_Get((unsigned)id,dst->city)) return 0;
    if(len){
        memset(dst->key,0,sizeof dst->key);
        memcpy(dst->key,key,len);
    }
    if(!keep){
        password=strchr(network,'\n');
        if(!password || password-network>32 || strlen(password+1)>63) return 0;
        memset(dst->ssid,0,sizeof dst->ssid);
        memset(dst->pass,0,sizeof dst->pass);
        memcpy(dst->ssid,network,password-network);
        strcpy(dst->pass,password+1);
    }
    return Settings_Valid(dst);
}

/* quoted —— 为 ESP-AT 参数加双引号，并转义逗号、引号和反斜杠。 */
static char *quoted(char *t,const char *p)
{
    *t++='"';
    while(*p){
        if(*p==',' || *p=='"' || *p=='\\') *t++='\\';
        *t++=*p++;
    }
    *t++='"';
    return t;
}

/* 调用方提供至少 224 字节输出空间，并预先调用 Settings_Valid 检查配置。 */
/* Join_Command —— 拼接试连命令。dst 需至少 224 字节。 */
void Join_Command(char *dst,const Settings *cfg,const char *suffix)
{
    char *t=dst+sprintf(dst,"AT+CWJAP%s=",suffix);
    t=quoted(t,cfg->ssid);
    *t++=',';
    t=quoted(t,cfg->pass);
    strcpy(t,"\r\n");
}

/* 扫描行包含认证方式、网络名、信号、接入点地址和信道。跳过空网络名和格式错误的行。 
 */
/* Scan_Line —— 解析一条 CWLAP 输出，只保留 1～13 信道。
 * 说明：同名网络取最强信号，并按信号排序，最多保留 AP_MAX 条。 */
void Scan_Line(Scan *s,const char *p)
{
    Network a;
    unsigned i,j;
    int auth,db,ch;
    char *t=a.ssid;
    if(strncmp(p,"+CWLAP:",7)) return;
    p+=7;
    if(*p=='(') ++p;
    auth=number(&p);
    if(auth<0 || *p++!=',' || *p++!='"') return;
    while(*p && *p!='"'){
        if(*p=='\\' && (p[1]=='\\'||p[1]=='"'||p[1]==',')) ++p;
        if(t==a.ssid+32) return;
        *t++=*p++;
    }
    *t=0;
    if(!a.ssid[0] || !printable(a.ssid,sizeof a.ssid) ||
       *p++!='"' || *p++!=',' || *p++!='-') return;
    db=number(&p);
    if(db<0 || db>127 || *p++!=',' || *p++!='"') return;
    p=strchr(p,'"');
    if(!p || p[1]!=',') return;
    p+=2;
    ch=number(&p);
    if(ch<1 || ch>13 || (*p!=',' && *p!=')' && *p)) return;
    a.power=(int8_t)-db;
    a.channel=(uint8_t)ch;
    a.locked=(auth!=0);
    for(i=0;i<s->count;i++) if(!strcmp(a.ssid,s->ap[i].ssid)) break;
    if(i<s->count && s->ap[i].power>=a.power) return;
    if(i==s->count){
        if(i<AP_MAX) ++s->count;
        else if(s->ap[--i].power>=a.power) return;
    }
    for(j=i;j && s->ap[j-1].power<a.power;--j) s->ap[j]=s->ap[j-1];
    s->ap[j]=a;
}

/* Scan_Format —— 按锁定状态、信号、信道和 SSID 生成网页扫描列表。
 * 返回：字节数，不含结尾 NUL；dst 需至少 AP_MAX*44+1 字节。 */
unsigned Scan_Format(const Scan *s,char *dst)
{
    unsigned i;
    char *p=dst;
    for(i=0;i<s->count;i++){
        const Network *a=&s->ap[i];
        p+=sprintf(p,"%u,%d,%u,%s\n",(unsigned)a->locked,(int)a->power,
                   (unsigned)a->channel,a->ssid);
    }
    *p=0;
    return (unsigned)(p-dst);
}

/* 首部名称不区分大小写。拒绝长度冲突、额外拼接请求和缺少配网约定首部的提交。 
 */
/* header —— 以不区分大小写的方式匹配 HTTP 首部名称。 */
static int header(const char *p,const char *lower)
{
    while(*lower) if(((*p++)|32)!=*lower++) return 0;
    return 1;
}

/* HTTP_Parse —— 判断缓冲中已有何种 HTTP 请求，或是否还要继续收。
 * 说明：POST 保存要求本地 Host、唯一长度和 X-Clock 首部。 */
int HTTP_Parse(char *buf,unsigned n,char **body)
{
    char *end,*p,*e;
    const char *v;
    int len=-1,allowed=0,local=0,get;
    if(n>=HTTP_CAP) return REQ_BAD;
    buf[n]=0;
    if(strlen(buf)!=n) return REQ_BAD;
    end=strstr(buf,"\r\n\r\n");
    if(!end) return REQ_MORE;
    get=!strncmp(buf,"GET ",4);
    if(!get && strncmp(buf,"POST /save HTTP/",16)) return REQ_BAD;
    p=strstr(buf,"\r\n")+2;
    while(p<end){
        e=strstr(p,"\r\n");
        if(!e || e>end) return REQ_BAD;
        v=strchr(p,':');
        if(!v || v>=e) return REQ_BAD;
        ++v;
        while(*v==' ' || *v=='\t') ++v;
        if(header(p,"host:")){
            if(local) return REQ_BAD;
            local=((e-v==11 && !strncmp(v,"192.168.4.1",11)) ||
                   (e-v==14 && !strncmp(v,"192.168.4.1:80",14)))?1:-1;
        }else if(header(p,"content-length:")){
            if(len!=-1) return REQ_BAD;
            len=number(&v);
            if(v!=e || len<0 || len>141) return REQ_BAD;
        }else if(header(p,"x-clock:")){
            if(allowed || v+1!=e || *v!='2') return REQ_BAD;
            allowed=1;
        }else if(header(p,"transfer-encoding:")) return REQ_BAD;
        p=e+2;
    }
    if(get){
        if(local!=1) return REQ_REDIRECT;
        if(!strncmp(buf+4,"/ HTTP/",7)) return REQ_PAGE;
        if(!strncmp(buf+4,"/scan HTTP/",11)) return REQ_SCAN;
        if(!strncmp(buf+4,"/favicon.ico ",13)) return REQ_ICON;
        return REQ_REDIRECT;
    }
    if(local!=1 || !allowed || len<4) return REQ_BAD;
    *body=end+4;
    len+=(int)(*body-buf);
    if(len>=HTTP_CAP || len<(int)n) return REQ_BAD;
    return len==(int)n?REQ_SAVE:REQ_MORE;
}

/* 仅处理一个 IN 类 DNS 问题，A 记录指向配网热点。q 需预留 272 字节，包括可能追加的 16 字节应答。 
 */
/* DNS_Answer —— 原地回答一条局域网 DNS 查询。
 * 参数：q 至少 272 字节；A 记录指到 192.168.4.1，其他类型回空应答。 */
unsigned DNS_Answer(uint8_t *q,unsigned n)
{
    static const uint8_t ans[]={192,12,0,1,0,1,0,0,0,0,0,4,192,168,4,1};
    unsigned i=12;
    if(n<17 || n>256 || (q[2]&0xf8) || q[4] || q[5]!=1) return 0;
    while(i<n && q[i]){
        if(q[i]>63) return 0;
        i+=1+q[i];
    }
    if(i+5>n || q[i+3] || q[i+4]!=1) return 0;
    q[2]=0x81;
    q[3]=0x80;
    memset(q+6,0,6);
    if(!q[i+1] && q[i+2]==1){
        q[7]=1;
        memcpy(q+i+5,ans,sizeof ans);
        return i+5+sizeof ans;
    }
    return i+5;
}
