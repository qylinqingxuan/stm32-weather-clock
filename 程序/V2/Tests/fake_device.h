/* 供主机回归测试使用的硬件替身接口。 */
#ifndef FAKE_DEVICE_H
#define FAKE_DEVICE_H
#include <stdint.h>
#include <stddef.h>
#define SETUP_PASS "ClockUnit123"
#include "cw_data.h"
extern char sd_body[CW_BODY_MAX];
extern int ESP8266_Echo;
uint32_t delay_uptime(void);
void delay_ms(unsigned ms);
void Serial_SetupMode(int on);
int Serial_SetupRead(void);
void Serial_SendArray(int id,uint8_t *bytes,uint16_t n);
void Serial_SendString(int id,char *s);
int ESP8266_Prepare(void);
void Boot_Setup(const char *text,const char *pin,int saved);
void Boot_SetupStatus(const char *text);
void Boot_Screen_Init(void);
void Boot_Screen_Step(unsigned step);
int Get_Weather(char *body,unsigned cap);
void *flash_ptr(uint32_t addr);
#define FLASH_PTR(a) flash_ptr(a)
#define FLASH_COMPLETE 0
#define FLASH_FLAG_WRPRTERR 1
#define FLASH_FLAG_PGERR 2
#define FLASH_FLAG_EOP 4
void FLASH_ClearFlag(unsigned n);
void FLASH_Unlock(void);
void FLASH_Lock(void);
int FLASH_ProgramHalfWord(uint32_t addr,uint16_t x);
int FLASH_ErasePage(uint32_t addr);
#endif
