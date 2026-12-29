# 一手一懂独立 App

改 App 页面、导航或控件前，先读[原生体验技能](../.agents/skills/native-app/SKILL.md)。

- 继承上级约定。应用 ID 固定 `app.huashan.gocoach`，支持 iPhone、iPad 和 Android。
- 登录、注册、账号中心、改密和学习进度原生渲染，棋盘复用 `https://go.huashan.app/app` 在线页面。账号和会话独立于家庭站。
- 令牌只存 SecureStore；密码只留表单内存，任何日志、URL、网页脚本、公共配置、提交或构建资源不得含真实凭据。WebView 首次请求带 Bearer，后续由同源 HttpOnly cookie 鉴权。
- 退出、过期或切换账号先卸载 WebView 并丢弃内存进度，再清除安全存储与原生网页会话。清理失败时禁止继续登录，提供重试。
- 原生工程由 Expo prebuild 及 config plugin 生成，不以手工修改 ignored 原生工程作为长期实现。签名材料、构建日志和产物只写本目录 `.private/`。
