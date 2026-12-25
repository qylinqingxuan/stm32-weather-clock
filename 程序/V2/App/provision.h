#ifndef CLOCK_PROVISION_H
#define CLOCK_PROVISION_H
#include <stdint.h>
/* 配网缓冲上限和 HTTP 解析结果。REQ_MORE 表示报文还没接收完整。 */
#define AP_MAX 24
#define HTTP_CAP 1856
#define REQ_BAD -1
#define REQ_MORE 0
#define REQ_PAGE 1
#define REQ_SCAN 2
#define REQ_SAVE 3
#define REQ_REDIRECT 4
#define REQ_ICON 5

typedef struct {
    char ssid[33];
    char pass[64];
    char city[13]; /* 保存心知天气的固定城市 ID，网页列表顺序调整后仍可使用。 */
    char key[41];  /* 心知天气私钥，最多 40 个可放入网址的字符。 */
} Settings;

typedef struct {
    char ssid[33];
    int8_t power;
    uint8_t channel,locked;
} Network;

typedef struct {
    Network ap[AP_MAX];
    unsigned count;
} Scan;

/* 城市表和配置接口。下标供网页选择，持久化时使用稳定的城市 ID。 */
int City_Get(unsigned index,char *code);
int City_Index(const char *code);
int Settings_BaseValid(const Settings *p);
int Settings_Valid(const Settings *p);
int Settings_Load(Settings *out);
int Settings_Save(const Settings *in);
int Settings_Decode(Settings *dst,char *body);
/* ESP-AT 命令构造、扫描结果转换及配网协议解析。 */
void Join_Command(char *dst,const Settings *cfg,const char *suffix);
void Scan_Line(Scan *s,const char *line);
unsigned Scan_Format(const Scan *s,char *dst);
int HTTP_Parse(char *buf,unsigned n,char **body);
unsigned DNS_Answer(uint8_t *q,unsigned n);
/* 从主程序调用 Setup_Boot 完成联网，再通过 Setup_City 读取运行期城市。 */
const char *Setup_City(void);
const char *Setup_Key(void);
int Setup_Boot(void);
#endif
