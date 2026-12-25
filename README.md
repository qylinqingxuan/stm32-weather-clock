# STM32 智能天气时钟 · V2

用 STM32F103C8T6 和 ESP-01S 做一台桌面天气时钟。1.8 英寸彩屏同时显示时间、天气、当天最高和最低温、室内温湿度，右下角还有一只会眨眼、举爱心和睡觉的桌宠。

**V2 可以用手机完成配网、选城市和填写心知天气私钥。** 换路由器、搬家或更换密钥时，重新上电连接时钟热点即可，无需修改源码或重新烧录。

[下载 V2 固件](https://raw.githubusercontent.com/qylinqingxuan/stm32-weather-clock/main/firmware/weather-clock-v2.hex) · [打开 Keil 工程目录](程序/V2/) · [配网和故障排查](程序/V2/README.md) · [离线仿真台](程序/V2/仿真台/)

![V2 时钟仿真画面，从左到右为晴天、雨天、零下两位数和夜间](docs/ui_preview.png)

[晴天](docs/sun.png) · [雨天](docs/rain.png) · [小雪 −31 ℃](docs/snow.png) · [夜间休眠](docs/night.png)

四幅画面取自 V2 固件在仿真台上输出的 128 × 160 像素屏幕，天气和时间均为模拟数据。第三幅中，左侧是当前气温，右侧橙色和蓝色数字分别是当天最高温与最低温。

## 第一次使用

### 1. 烧录

已有同款板子可以直接下载 [weather-clock-v2.hex](firmware/weather-clock-v2.hex)，用 ST-Link 通过 SWD 烧录，使用 HEX 自带地址并开启校验。自己接线请先看[下方引脚表](#硬件接线)。

保留现有配网信息时，请选择仅擦除程序涉及的页。整片擦除会同时删除设备里的 Wi-Fi、城市和私钥。

### 2. 手机配网

<img align="right" width="245" src="docs/setup-v21.png" alt="手机配网示例，已选黑龙江大兴安岭地区">

先在手机上准备好自己的 [心知天气](https://www.seniverse.com/) V3 接口私钥。连接时钟热点后手机可能暂时无法访问互联网，建议提前复制。

1. 给时钟上电，等屏幕显示 `FIRST SETUP`。首次设置窗口约 4 分钟。
2. 在手机的 Wi-Fi 设置中加入 `WeatherClock`，密码看屏幕上的 `AP PASSWORD`。手机提示无法上网时，选择保持连接。
3. 如果没有自动弹出页面，打开浏览器访问 [http://192.168.4.1/](http://192.168.4.1/)。
4. 从扫描结果选择家里的 **2.4 GHz** Wi-Fi，输入密码。隐藏网络可以手动填写。支持中文网络名，名称上限为 32 个 UTF-8 字节。
5. 先选省级地区，再选城市。北京、上海、天津、重庆只选一次。粘贴自己的天气私钥，点击「保存并连接」。
6. 热点断开后看时钟屏幕。设备会试连路由器、查询天气实况，显示 **`Saved`** 才表示配置写入成功。

页面内置 [34 个分组、372 个地点](程序/V2/Web/cities.csv)。这些地点曾用测试账号验证过实况接口，具体权限和调用额度取决于个人账号。实况可用也不保证预报和生活指数均可用。

<br clear="all">

### 3. 以后怎么改设置

重新上电，看到 `CHANGE WIFI?` 后在约 **18 秒** 内连接时钟热点。无人连接时会继续使用原配置。只想换城市，可以选择沿用已保存的 Wi-Fi，并将私钥框留空。

| 屏幕提示 | 建议操作 |
| --- | --- |
| `WIFI FAILED` | 检查密码和 2.4 GHz 覆盖。ESP-01S 无法连接仅提供 5 GHz 的网络 |
| `CHECK API KEY` | 核对填写的是心知天气私钥，检查是否多了空格 |
| `CITY DENIED` | 检查账号权限或更换地点 |
| `WEATHER FAILED` | 检查网络、接口额度，稍后再试 |
| `SAVE FAILED` | 检查芯片容量、写保护和程序区范围 |
| `AP TIMEOUT` | 重新上电后再次连接 |

## 屏幕上有什么

![桌宠动画预览](docs/pet.gif)

- **时钟**　联网校时后由 RTC 计时，显示日期和星期。夜间桌宠入睡，背光随之渐暗。
- **室外天气**　显示实况图标、当前温度和当天高低温。两位负温有单独的排版，适合同时出现 −31、−19、−39 ℃ 的场景。
- **室内环境**　使用 GXHT11，沿用 DHT11 单总线驱动。密闭外壳里 ESP-01S 等器件的发热可能使读数偏高，安装时尽量让传感器接触外部空气。
- **底部轮播**　明日天气、降水概率、感冒、紫外线、空气和舒适度。“空气”表示污染物扩散条件，与 AQI 含义不同。

## 硬件接线

| 部件 | STM32 引脚 | 说明 |
| --- | --- | --- |
| STM32F103C8T6 | SWDIO PA13、SWCLK PA14 | 72 MHz，64 KiB Flash，20 KiB SRAM |
| ST7735 彩屏 | SCL → PA5，SDA → PA7，CS → PA4 | 128 × 160，SPI1，RGB565 |
| 屏幕控制和背光 | DC → PB1，RES → PB0，BL → PB10 | TIM2_CH3 调光 |
| ESP-01S | 模块 RX → PA2，模块 TX → PA3 | AT 固件，USART2，115200，8N1 |
| GXHT11 / DHT11 | DATA → PA6 | 单总线 |
| RTC | PC14、PC15 | 32.768 kHz 外部晶振 |
| 调试串口 | TX → PA9，RX → PA10 | USART1，9600，8N1 |

## 编译和修改

下载整个仓库，打开 [weather_clock.uvprojx](程序/V2/weather_clock.uvprojx)，选择 `Target 1`，执行 Rebuild。工程使用 Keil MDK 5、ARM Compiler 5.06 update 5 和 STM32F1xx_DFP 2.2.0。输出文件在 `程序/V2/Obj/weather_clock.hex`。

| 想修改什么 | 从哪里开始 |
| --- | --- |
| 主循环、采样与刷新 | [user/main.c](程序/V2/user/main.c) |
| 界面布局、负温与摄氏度图标 | [App/QDTFT.c](程序/V2/App/QDTFT.c) |
| 配网热点密码 | [App/setup_ap.h](程序/V2/App/setup_ap.h) 中的 `SETUP_PASS`，建议 8～16 位字母或数字 |
| 网页、城市列表 | [Web/index.template.html](程序/V2/Web/index.template.html) 和 [Web/cities.csv](程序/V2/Web/cities.csv) |
| 热点、扫描和联网校验 | [App/setup.c](程序/V2/App/setup.c) |
| 手机提交的数据如何解析 | [App/provision.c](程序/V2/App/provision.c) |
| 断电保存与旧版迁移 | [App/settings.c](程序/V2/App/settings.c) |
| ESP 串口指令和天气请求 | [Hardware/esp8266.c](程序/V2/Hardware/esp8266.c) |

中文 C 源码和头文件沿用 GBK，网页和 Python 使用 UTF-8。修改前确认编辑器编码。网页已压缩并嵌入固件，直接编译无需安装前端工具。改过模板或城市表后，在 `程序/V2` 目录运行 `python Tools/pack.py`，然后重新编译。

### 64 KiB 如何分配

| 区域 | 地址 | 本版占用 |
| --- | --- | --- |
| 程序与只读资源、初始化数据 | `0x08000000–0x0800F7FF` | 62,600 / 63,488 字节，余 888 字节 |
| 用户配置 A、B 两页 | `0x0800F800–0x0800FFFF` | 每页 1 KiB，交替写入 |
| SRAM | 从 `0x20000000` 开始 | 链接统计 15,816 / 20,480 字节 |

**隐私提醒**　配置页以明文保存凭据，上一页可能保留旧记录。配网和天气请求使用 HTTP。同一固件的热点密码相同，建议在可信环境下配网。请勿公开完整 Flash 备份或串口抓包。转交设备前，清除两页用户配置，并单独核对 ESP-01S 保存的网络参数。仅重刷程序区会保留配置。

## 没有板子也能试

下载仓库并解压，用桌面浏览器打开 [天气时钟仿真台.html](程序/V2/仿真台/天气时钟仿真台.html)。选择 V2，在虚拟手机上选 `Guest`，Wi-Fi 密码留空，城市选北京，私钥填 `DemoKey`。预设已内嵌本次发布的 `firmware/weather-clock-v2.hex`。

仿真台模拟屏幕、串口和网络响应，适合检查程序流程。真实射频、供电、传感器温漂和账号权限仍需要实板验证。只想看手机界面，可直接打开 [Web/index.html](程序/V2/Web/index.html)，离线体验请使用虚构凭据。

重新编译后，在 `程序/V2` 目录运行以下测试。浏览器测试需要 Python、GCC、Playwright 和 Chrome，固件仿真需要 Node.js。

```sh
python Tests/run.py --browser
node Tests/simulator.cjs
```

## 版本说明

[旧版 V1.0](程序/V1.0/) 需要在编译前填写配置。现在的 V2 支持手机配网、选城市和填写天气私钥，配网页显示的 V2.1 是同一版固件的内部编号。

[开发笔记](docs/notes.md) · [心知天气 API 与图标](https://seniverse.yuque.com/hyper_data/api_v3) · [MIT 许可证](LICENSE)

第三方库及素材遵循各自的授权条款。
