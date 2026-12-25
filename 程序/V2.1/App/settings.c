/* STM32F103C8 的程序区止于 0x0800F800，末尾两页各 1 KiB 用来存配置。开机试连和实况验证通过后才写入。 
 */
#include <stddef.h>
#include <string.h>
#include "provision.h"
#ifdef CLOCK_TEST
#include "fake_device.h"
#else
#include "stm32f10x.h"
#include "stm32f10x_flash.h"
#endif

/* Flash 记录布局 —— 序号选新旧页，schema 区分格式，CRC 检查记录是否完整。 */
typedef struct {
    uint32_t seq;
    uint16_t schema;
    Settings config;
    uint8_t reserved[3]; /* 补齐到 4 字节边界，提交标志位于最后一个半字。 */
    uint16_t crc;
    uint16_t commit;
} Record;

#define SLOT_A 0x0800F800u
#define SLOT_B 0x0800FC00u
#define OLD_SCHEMA 0x5702u
#define SCHEMA 0x5703u
#define COMMITTED 0xA53Cu
#ifndef CLOCK_TEST
#define FLASH_PTR(addr) ((const volatile void *)(addr))
#endif
typedef char RecordSizeCheck[(sizeof(Record)==164 && offsetof(Record,commit)==162 &&
    offsetof(Record,config)+offsetof(Settings,key)==116)?1:-1];

/* checksum —— 计算指定长度的 CRC-16。旧记录校验前 116 字节，新记录校验前 160 字节。 */
static uint16_t checksum(const Record *r,unsigned bytes)
{
    uint16_t x=0xffff;
    unsigned i,j;
    for(i=0;i<bytes;++i){
        x^=((const unsigned char*)r)[i];
        for(j=0;j<8;++j) x=(uint16_t)((x>>1)^((x&1)?0xa001:0));
    }
    return x;
}

/* read_record —— 读取一页，检查提交标志、版本、CRC 和配置字段。 */
static int read_record(uint32_t addr,Record *out)
{
    /* 逐字节读出，避免编译器将整条易变记录展开成大量独立的读写指令。 */
    const volatile uint8_t *src=(const volatile uint8_t *)FLASH_PTR(addr);
    unsigned i;
    for(i=0;i<sizeof *out;i++) ((uint8_t *)out)[i]=src[i];
    /* V2.0 的记录为 120 字节，前 116 字节与本版布局相同。
     * 先核对旧版校验值和提交标志，再清掉新增字段，首次升级时要求输入私钥。 */
    if(out->schema==OLD_SCHEMA){
        uint16_t tail[2];
        memcpy(tail,out->config.key,sizeof tail);
        if(tail[1]!=COMMITTED || tail[0]!=checksum(out,116)) return 0;
        memset(out->config.key,0,sizeof out->config.key);
        return Settings_BaseValid(&out->config);
    }
    return out->commit==COMMITTED && out->schema==SCHEMA &&
           out->crc==checksum(out,offsetof(Record,crc)) && Settings_Valid(&out->config);
}

/* newest —— 选最新有效记录，返回页首地址；没有可用页返回 0。 */
static uint32_t newest(Record *out)
{
    Record b;
    int a_ok=read_record(SLOT_A,out);
    if(read_record(SLOT_B,&b) && (!a_ok || (int32_t)(b.seq-out->seq)>0)){
        *out=b;
        return SLOT_B;
    }
    return a_ok?SLOT_A:0;
}

/* Settings_Load —— 把最近一条有效配置复制给调用者。返回 1 表示找到。 */
int Settings_Load(Settings *out)
{
    Record r;
    if(!newest(&r)) return 0;
    *out=r.config;
    return 1;
}

/* Settings_Save —— 写到另一页，逐半字回读，最后写提交标志。
 * 说明：相同配置直接返回；中途断电仍可从原页恢复。 */
int Settings_Save(const Settings *in)
{
    Record r,check;
    unsigned i;
    uint16_t x;
    uint32_t addr;
    int ok=0;
    if(!Settings_Valid(in)) return 0;
    addr=newest(&r);
    if(addr && !memcmp(&r.config,in,sizeof *in)) return 1;
    r.seq=addr?r.seq+1u:1u;
    r.schema=SCHEMA;
    r.config=*in;
    memset(r.reserved,0,sizeof r.reserved);
    r.crc=checksum(&r,offsetof(Record,crc));
    r.commit=COMMITTED;
    addr=addr==SLOT_A?SLOT_B:SLOT_A;
    FLASH_Unlock();
    FLASH_ClearFlag(FLASH_FLAG_EOP|FLASH_FLAG_PGERR|FLASH_FLAG_WRPRTERR);
    if(FLASH_ErasePage(addr)!=FLASH_COMPLETE) goto done;
    if(*(const volatile uint16_t*)FLASH_PTR(addr+offsetof(Record,commit))!=0xffff) goto done;
    /* 最后一个半字是提交标志。在它写入前复位，另一页仍能用来恢复。 */
    for(i=0;i<sizeof r;i+=2){
        memcpy(&x,(const unsigned char*)&r+i,2);
        if(FLASH_ProgramHalfWord(addr+i,x)!=FLASH_COMPLETE ||
           *(const volatile uint16_t*)FLASH_PTR(addr+i)!=x) goto done;
    }
    ok=read_record(addr,&check) && !memcmp(&r,&check,sizeof r);
done:
    FLASH_Lock();
    return ok;
}
