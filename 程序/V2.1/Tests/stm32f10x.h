/* 主机测试只引入固件需要的类型别名，不依赖真实寄存器。 */
#ifndef CLOCK_TEST
#error Test header is not part of the target build
#endif
#include <stdint.h>
typedef uint8_t u8;
typedef int8_t s8;
typedef uint16_t u16;
typedef int16_t s16;
typedef uint32_t u32;
typedef int32_t s32;
