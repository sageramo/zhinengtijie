# 司序 · 校园端侧同步伴侣（Chrome / Edge Manifest V3）

100% 原创轻扩展：在**用户本人已经打开并登录**的中传门户（`i.cuc.edu.cn`「课程任务」）、畅课（`courses.cuc.edu.cn`）与本科教务系统（`bkjw.cuc.edu.cn`）标签页内读取页面已渲染出的作业与课表，经本地去敏与幂等合并后直接写入你的司序云端工作区。

## 隐私与安全边界

- 不申请 `cookies` 权限，不读取任何账号密码或统一身份认证票据。
- 所有页面解析均在用户自己的浏览器本地完成，云端服务器只接收脱敏后的标准化日程 JSON。

## 本地加载步骤（无需安装任何命令行工具）

1. 打开 Chrome 或 Edge 地址栏，访问 `chrome://extensions`（Edge 访问 `edge://extensions`）。
2. 打开右上角 **开发者模式**。
3. 点击左上角 **加载已解压的扩展程序**，选择本目录 `extensions/sixu-campus-bridge/` 即可固定到浏览器右上角使用。
