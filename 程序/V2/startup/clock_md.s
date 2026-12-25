; V2.0 启动文件，使用中容量器件的中断向量表，并为配网预留栈空间。
;******************** (C) COPYRIGHT 2009 STMicroelectronics ********************
;* 文件名：startup_stm32f10x_md.s
;* 作者：意法半导体微控制器应用团队
;* 版本：V3.0.0
;* 日期：04/06/2009
;* 说明：供 RVMDK 工具链使用的 STM32F10x 中容量器件向量表。
;* 
;* 本模块完成以下初始化。
;* 将 SP 设为初始栈顶。
;* 将 PC 设为 Reset_Handler。
;* 把异常服务程序入口写入向量表。
;* 跳转至 C 运行库的 __main，由运行库随后调用 main。
;* 
;* 复位后 Cortex-M3 处于线程模式，使用主栈并以特权级执行。
;* 
;* <<< Use Configuration Wizard in Context Menu >>>   
;*******************************************************************************
; THE PRESENT FIRMWARE WHICH IS FOR GUIDANCE ONLY AIMS AT PROVIDING CUSTOMERS
; WITH CODING INFORMATION REGARDING THEIR PRODUCTS IN ORDER FOR THEM TO SAVE TIME.
; AS A RESULT, STMICROELECTRONICS SHALL NOT BE HELD LIABLE FOR ANY DIRECT,
; INDIRECT OR CONSEQUENTIAL DAMAGES WITH RESPECT TO ANY CLAIMS ARISING FROM THE
; CONTENT OF SUCH FIRMWARE AND/OR THE USE MADE BY CUSTOMERS OF THE CODING
; INFORMATION CONTAINED HEREIN IN CONNECTION WITH THEIR PRODUCTS.
;*******************************************************************************

; 预留给栈的内存，单位为字节。
; 按应用的实际栈用量调整此值。
; <h> 栈配置
; <o> 栈大小（字节） <0x0-0xFFFFFFFF:8>
; </h>

; 预留 2 KiB 栈，供配网和天气请求的调用链共用。
Stack_Size      EQU     0x00000800

                AREA    STACK, NOINIT, READWRITE, ALIGN=3
Stack_Mem       SPACE   Stack_Size
__initial_sp


; <h> 堆配置
; <o> 堆大小（字节） <0x0-0xFFFFFFFF:8>
; </h>

; 工程使用固定容量缓冲区，链接时不预留堆空间。
Heap_Size       EQU     0x00000000

                AREA    HEAP, NOINIT, READWRITE, ALIGN=3
__heap_base
Heap_Mem        SPACE   Heap_Size
__heap_limit

                PRESERVE8
                THUMB


; 复位时向量表映射到地址 0。
                AREA    RESET, DATA, READONLY
                EXPORT  __Vectors
                EXPORT  __Vectors_End
                EXPORT  __Vectors_Size

__Vectors       DCD     __initial_sp              ; 栈顶
                DCD     Reset_Handler             ; 复位入口
                DCD     NMI_Handler               ; 不可屏蔽中断
                DCD     HardFault_Handler         ; 硬故障
                DCD     MemManage_Handler         ; 存储保护故障
                DCD     BusFault_Handler          ; 总线故障
                DCD     UsageFault_Handler        ; 用法故障
                DCD     0                         ; 保留
                DCD     0                         ; 保留
                DCD     0                         ; 保留
                DCD     0                         ; 保留
                DCD     SVC_Handler               ; 系统服务调用
                DCD     DebugMon_Handler          ; 调试监控
                DCD     0                         ; 保留
                DCD     PendSV_Handler            ; 挂起的系统服务
                DCD     SysTick_Handler           ; 系统节拍

                ; 外部中断
                DCD     WWDG_IRQHandler           ; 窗口看门狗
                DCD     PVD_IRQHandler            ; 电压检测器经 EXTI 触发
                DCD     TAMPER_IRQHandler         ; 防篡改中断
                DCD     RTC_IRQHandler            ; 实时时钟
                DCD     FLASH_IRQHandler          ; 闪存
                DCD     RCC_IRQHandler            ; 复位与时钟控制
                DCD     EXTI0_IRQHandler          ; 外部中断线 0
                DCD     EXTI1_IRQHandler          ; 外部中断线 1
                DCD     EXTI2_IRQHandler          ; 外部中断线 2
                DCD     EXTI3_IRQHandler          ; 外部中断线 3
                DCD     EXTI4_IRQHandler          ; 外部中断线 4
                DCD     DMA1_Channel1_IRQHandler  ; DMA1 通道 1
                DCD     DMA1_Channel2_IRQHandler  ; DMA1 通道 2
                DCD     DMA1_Channel3_IRQHandler  ; DMA1 通道 3
                DCD     DMA1_Channel4_IRQHandler  ; DMA1 通道 4
                DCD     DMA1_Channel5_IRQHandler  ; DMA1 通道 5
                DCD     DMA1_Channel6_IRQHandler  ; DMA1 通道 6
                DCD     DMA1_Channel7_IRQHandler  ; DMA1 通道 7
                DCD     ADC1_2_IRQHandler         ; ADC1 和 ADC2
                DCD     USB_HP_CAN1_TX_IRQHandler  ; USB 高优先级或 CAN1 发送
                DCD     USB_LP_CAN1_RX0_IRQHandler ; USB 低优先级或 CAN1 接收 FIFO 0
                DCD     CAN1_RX1_IRQHandler       ; CAN1 接收 FIFO 1
                DCD     CAN1_SCE_IRQHandler       ; CAN1 状态变化和错误
                DCD     EXTI9_5_IRQHandler        ; 外部中断线 5～9
                DCD     TIM1_BRK_IRQHandler       ; TIM1 刹车
                DCD     TIM1_UP_IRQHandler        ; TIM1 更新
                DCD     TIM1_TRG_COM_IRQHandler   ; TIM1 触发与换相
                DCD     TIM1_CC_IRQHandler        ; TIM1 捕获比较
                DCD     TIM2_IRQHandler           ; 定时器 TIM2
                DCD     TIM3_IRQHandler           ; 定时器 TIM3
                DCD     TIM4_IRQHandler           ; 定时器 TIM4
                DCD     I2C1_EV_IRQHandler        ; I2C1 事件
                DCD     I2C1_ER_IRQHandler        ; I2C1 错误
                DCD     I2C2_EV_IRQHandler        ; I2C2 事件
                DCD     I2C2_ER_IRQHandler        ; I2C2 错误
                DCD     SPI1_IRQHandler           ; SPI1 中断
                DCD     SPI2_IRQHandler           ; SPI2 中断
                DCD     USART1_IRQHandler         ; USART1 中断
                DCD     USART2_IRQHandler         ; USART2 中断
                DCD     USART3_IRQHandler         ; USART3 中断
                DCD     EXTI15_10_IRQHandler      ; 外部中断线 10～15
                DCD     RTCAlarm_IRQHandler       ; 实时时钟闹钟经 EXTI 触发
                DCD     USBWakeUp_IRQHandler      ; USB 挂起唤醒
__Vectors_End

__Vectors_Size  EQU  __Vectors_End - __Vectors

                AREA    |.text|, CODE, READONLY

; 复位服务程序
; 复位入口 —— 初始化系统时钟，再进入 C 运行库。
Reset_Handler    PROC
                 EXPORT  Reset_Handler             [WEAK]
        IMPORT  __main
                 LDR     R0, =__main
                 BX      R0
                 ENDP

; 缺省异常服务程序使用无限循环，可由应用程序实现覆盖。

NMI_Handler     PROC
                EXPORT  NMI_Handler                [WEAK]
                B       .
                ENDP
HardFault_Handler\
                PROC
                EXPORT  HardFault_Handler          [WEAK]
                B       .
                ENDP
MemManage_Handler\
                PROC
                EXPORT  MemManage_Handler          [WEAK]
                B       .
                ENDP
BusFault_Handler\
                PROC
                EXPORT  BusFault_Handler           [WEAK]
                B       .
                ENDP
UsageFault_Handler\
                PROC
                EXPORT  UsageFault_Handler         [WEAK]
                B       .
                ENDP
SVC_Handler     PROC
                EXPORT  SVC_Handler                [WEAK]
                B       .
                ENDP
DebugMon_Handler\
                PROC
                EXPORT  DebugMon_Handler           [WEAK]
                B       .
                ENDP
PendSV_Handler  PROC
                EXPORT  PendSV_Handler             [WEAK]
                B       .
                ENDP
SysTick_Handler PROC
                EXPORT  SysTick_Handler            [WEAK]
                B       .
                ENDP

Default_Handler PROC

                EXPORT  WWDG_IRQHandler            [WEAK]
                EXPORT  PVD_IRQHandler             [WEAK]
                EXPORT  TAMPER_IRQHandler          [WEAK]
                EXPORT  RTC_IRQHandler             [WEAK]
                EXPORT  FLASH_IRQHandler           [WEAK]
                EXPORT  RCC_IRQHandler             [WEAK]
                EXPORT  EXTI0_IRQHandler           [WEAK]
                EXPORT  EXTI1_IRQHandler           [WEAK]
                EXPORT  EXTI2_IRQHandler           [WEAK]
                EXPORT  EXTI3_IRQHandler           [WEAK]
                EXPORT  EXTI4_IRQHandler           [WEAK]
                EXPORT  DMA1_Channel1_IRQHandler   [WEAK]
                EXPORT  DMA1_Channel2_IRQHandler   [WEAK]
                EXPORT  DMA1_Channel3_IRQHandler   [WEAK]
                EXPORT  DMA1_Channel4_IRQHandler   [WEAK]
                EXPORT  DMA1_Channel5_IRQHandler   [WEAK]
                EXPORT  DMA1_Channel6_IRQHandler   [WEAK]
                EXPORT  DMA1_Channel7_IRQHandler   [WEAK]
                EXPORT  ADC1_2_IRQHandler          [WEAK]
                EXPORT  USB_HP_CAN1_TX_IRQHandler  [WEAK]
                EXPORT  USB_LP_CAN1_RX0_IRQHandler [WEAK]
                EXPORT  CAN1_RX1_IRQHandler        [WEAK]
                EXPORT  CAN1_SCE_IRQHandler        [WEAK]
                EXPORT  EXTI9_5_IRQHandler         [WEAK]
                EXPORT  TIM1_BRK_IRQHandler        [WEAK]
                EXPORT  TIM1_UP_IRQHandler         [WEAK]
                EXPORT  TIM1_TRG_COM_IRQHandler    [WEAK]
                EXPORT  TIM1_CC_IRQHandler         [WEAK]
                EXPORT  TIM2_IRQHandler            [WEAK]
                EXPORT  TIM3_IRQHandler            [WEAK]
                EXPORT  TIM4_IRQHandler            [WEAK]
                EXPORT  I2C1_EV_IRQHandler         [WEAK]
                EXPORT  I2C1_ER_IRQHandler         [WEAK]
                EXPORT  I2C2_EV_IRQHandler         [WEAK]
                EXPORT  I2C2_ER_IRQHandler         [WEAK]
                EXPORT  SPI1_IRQHandler            [WEAK]
                EXPORT  SPI2_IRQHandler            [WEAK]
                EXPORT  USART1_IRQHandler          [WEAK]
                EXPORT  USART2_IRQHandler          [WEAK]
                EXPORT  USART3_IRQHandler          [WEAK]
                EXPORT  EXTI15_10_IRQHandler       [WEAK]
                EXPORT  RTCAlarm_IRQHandler        [WEAK]
                EXPORT  USBWakeUp_IRQHandler       [WEAK]

WWDG_IRQHandler
PVD_IRQHandler
TAMPER_IRQHandler
RTC_IRQHandler
FLASH_IRQHandler
RCC_IRQHandler
EXTI0_IRQHandler
EXTI1_IRQHandler
EXTI2_IRQHandler
EXTI3_IRQHandler
EXTI4_IRQHandler
DMA1_Channel1_IRQHandler
DMA1_Channel2_IRQHandler
DMA1_Channel3_IRQHandler
DMA1_Channel4_IRQHandler
DMA1_Channel5_IRQHandler
DMA1_Channel6_IRQHandler
DMA1_Channel7_IRQHandler
ADC1_2_IRQHandler
USB_HP_CAN1_TX_IRQHandler
USB_LP_CAN1_RX0_IRQHandler
CAN1_RX1_IRQHandler
CAN1_SCE_IRQHandler
EXTI9_5_IRQHandler
TIM1_BRK_IRQHandler
TIM1_UP_IRQHandler
TIM1_TRG_COM_IRQHandler
TIM1_CC_IRQHandler
TIM2_IRQHandler
TIM3_IRQHandler
TIM4_IRQHandler
I2C1_EV_IRQHandler
I2C1_ER_IRQHandler
I2C2_EV_IRQHandler
I2C2_ER_IRQHandler
SPI1_IRQHandler
SPI2_IRQHandler
USART1_IRQHandler
USART2_IRQHandler
USART3_IRQHandler
EXTI15_10_IRQHandler
RTCAlarm_IRQHandler
USBWakeUp_IRQHandler

                B       .

                ENDP

                ALIGN

;*******************************************************************************
; 用户栈和堆初始化
;*******************************************************************************
                 IF      :DEF:__MICROLIB           
                
                 EXPORT  __initial_sp
                 EXPORT  __heap_base
                 EXPORT  __heap_limit
                
                 ELSE
                
                 IMPORT  __use_two_region_memory
                 EXPORT  __user_initial_stackheap
                 
__user_initial_stackheap

                 LDR     R0, =  Heap_Mem
                 LDR     R1, =(Stack_Mem + Stack_Size)
                 LDR     R2, = (Heap_Mem +  Heap_Size)
                 LDR     R3, = Stack_Mem
                 BX      LR

                 ALIGN

                 ENDIF

                 END

;******************* (C) COPYRIGHT 2009 STMicroelectronics *****END OF FILE*****
