# OnePKU

把北大几个网站上常用的功能放在一起。打开作业页就能看到各门课还有什么要交，点进课程可以看回放、下载课件。

[下载每日构建](https://github.com/PeterTianbuhan/onePKU/releases/tag/nightly) · [所有版本](https://github.com/PeterTianbuhan/onePKU/releases) · [更新记录](CHANGELOG.md) · [数据与隐私](SECURITY.md)

![桌面版作业页，按待交、已截止、已提交分组。截图使用演示数据。](docs/onepku-preview.jpg)

## 安装与更新

在发布页展开 **Assets**，选择对应的文件。每日构建包含近期改动，属于预发布版本。每个版本提供的安装包可能不同。

| 设备                   | 下载                                     | 后续更新                      |
| ---------------------- | ---------------------------------------- | ----------------------------- |
| macOS（Apple Silicon） | `OnePKU.app.zip`，解压后拖到「应用程序」 | 设置 → 版本与更新             |
| Windows x64            | 文件名以 `_x64-setup.exe` 结尾的安装包   | 设置 → 版本与更新             |
| Android 8.0 及以上     | `onepku-android-*.apk`，用手机打开       | 我的 → 设置 → 关于 → 检查更新 |

Android 从 0.4.3 起可以在应用内下载新版。选好正式版或每日构建，下载后点「安装更新」，按系统提示确认。旧版本可以先从发布页下载 APK 覆盖安装。如果系统提示签名冲突，请保留原应用，卸载会丢掉本机数据。手机和电脑的版本号各自独立。

macOS 版没有经过 Apple 公证。首次打开前请确认下载来源。导出回放为 MP4 需要 `ffmpeg`，生成本机字幕需要 macOS 14 及以上，详见[字幕说明](docs/SUBTITLES.md)。

## 第一次使用

在设置里连接教学网即可查看课程和作业。成绩、校园卡等服务可以按需连接。手机上用统一认证账号和密码登录，有手机令牌的同学可以在设置里配置。自动登录被学校拒绝后会暂停，核对凭据后手动重连一项服务即可恢复。

- **课程和作业**　按学期找课程，查看通知、课件、成绩和提交记录。提交作业需要本人确认，应用会重新读取回执并核对文件。
- **课程回放**　支持倍速、续播和整节缓存。如果想在电脑和手机上接着看，可以配置[观看进度同步](server/progress-sync/README.md)。默认只在本机记进度。
- **成绩和培养方案**　按学期查成绩和 GPA，按培养方案看各类课程还差多少学分。没匹配上的课可以手动归类，毕业要求以学校审查为准。
- **校园生活**　查看[课程和院系通知](docs/onepku-mac.jpg)、空闲教室、校园卡余额和流水。

桌面版按单人使用设计，换账号后可能看到上一次缓存的数据。请在共用电脑上先清除缓存。

桌面版可以复用本机 [PKU CLI](https://github.com/pkuinfo/pkucli) 的会话。下载的课件和视频默认保存在 `~/Downloads/OnePKU/`，可在设置里更改。手机独立保存登录信息，详见 [Android 版说明](android/README.md)。

选退课、支付、发帖和预约请到学校原站操作。

## 本地开发

需要 Node.js 24.15+（24 LTS；也支持 22.22.2+ 或 26+）与 Rust stable。

- macOS：安装 Xcode Command Line Tools。
- Windows x64：安装 Visual Studio C++ Build Tools（桌面 C++ 工作负载和 Windows SDK）与 WebView2 Runtime，详见 [Windows 开发说明](docs/WINDOWS.md)。

```bash
npm ci
npm run tauri -- dev
```

构建 Mac 应用（输出 `target/release/bundle/macos/OnePKU.app`）：

```bash
npm run tauri -- build --config src-tauri/tauri.test.conf.json --bundles app -- --locked
```

构建 Windows 安装包（在 Windows 上运行；输出 `target/release/bundle/nsis/`）：

```powershell
npm run tauri -- build --config src-tauri/tauri.test.conf.json --bundles nsis -- --locked
```

上面的测试包不生成签名更新制品；正式发布使用默认配置和 `TAURI_SIGNING_PRIVATE_KEY`，见 `.github/workflows/release.yml`。不要把测试配置用于发布更新包。

macOS 与 Windows 共用 React 界面和 Rust 业务逻辑，Tauri 自动合并对应平台配置。Android 是同一仓库里的独立实现：不共用界面与 Rust 核心，但共用 `data/curriculum/` 的培养方案数据，构建时由 Gradle 同步进 assets，所以要连着整个仓库一起构建。

浏览器里用真实后端验收：`npm run build && npm run preview:live`，打开 `http://127.0.0.1:1421`。

Android 客户端在 `android/` 下，需要 JDK 17 与 Android SDK（`compileSdk 35`）：

```bash
cd android
./gradlew assembleDebug      # 产物 app/build/outputs/apk/debug/app-debug.apk
```

CI 按路径分工：`android/` 之内的改动触发 `.github/workflows/android.yml` 构建调试 APK 并上传产物，`android/` 之外（仓库其余部分）的改动触发 `.github/workflows/desktop.yml` 的 macOS 与 Windows 检查和打包。

验证：

```bash
npm test && npm run typecheck && npm run format:check && npm run verify:tokens && cargo test -p campus-core --lib
cd android && ./gradlew testDebugUnitTest   # 改了 android/ 才需要
```

## 项目结构

```
src/                 React 界面（页面、组件、样式 token）
crates/campus-core/  Rust 核心：类型化命令、缓存、认证、下载、回放、写操作
src-tauri/           macOS / Windows 容器与原文窗口
android/             Android 客户端（Kotlin + Compose，独立实现，协议移植自上面两处）
vendor/pkucli/       PKU CLI 快照与本地补丁（MIT）
data/curriculum/     培养方案结构化数据（由脚本生成）
scripts/             token 校验、PDF 资源、字幕安装、培养方案清洗
docs/                架构、产品取舍、交互约定、设计 token、上游边界、数据说明
docs/research/       调研与验收记录：能力盘点、服务探查、培养方案接口核对、QA
contributions/       待回馈上游的补丁文件
```

前端只能调用 `campus-core::Request` 里列出的命令；凭证不进入 JavaScript。架构细节见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，产品取舍见 [docs/PRODUCT.md](docs/PRODUCT.md) 与 [docs/ADOPTION.md](docs/ADOPTION.md)，版本记录见 [CHANGELOG.md](CHANGELOG.md)。

## 参与

欢迎修 bug、补培养方案数据、接入新的公开通知来源。流程和约束见 [CONTRIBUTING.md](CONTRIBUTING.md)。请不要在 issue 或 PR 中提交任何真实账号数据。

## 致谢

OnePKU 建立在这些同学的工作之上，按复用程度排列。完整许可与复用范围见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) 和 [docs/UPSTREAM.md](docs/UPSTREAM.md)。

- [pkucli](https://github.com/pkuinfo/pkucli)（pkuinfo team，MIT）：全部校园服务的数据访问运行时，以 vendored 快照加补丁的形式使用。
- [pku-coe-notice-helper](https://github.com/ha0xin/pku-coe-notice-helper)（ha0xin，MIT）：门户与教务部通知协议。
- [PkuClaw](https://github.com/TheOne2006/PkuClaw)（TheOne2006）：缓存约定与 Blackboard 页面结构参考。
- [OneTHU](https://github.com/smartThise/OneTHU)（smartThise）：信息架构与整张校历的呈现方式。
- [RSSHub](https://github.com/DIYgod/RSSHub)（MIT）：北大通知来源目录。
- [PkuCampusAssistant](https://github.com/Deke-yo/PkuCampusAssistant)（Deke-yo）：本地资料整理方式。
- [PDF.js](https://github.com/mozilla/pdf.js)（Mozilla，Apache-2.0）：PDF 渲染。
- 课程评价链接指向 [拼好课](https://www.pinhaoke.love)、[非官方课程测评](https://courses.pinzhixiaoyuan.com/) 与 [PKUHUB](https://pkuhub.cn/)，感谢这些站点的维护者。

## 许可

[MIT](LICENSE)。学校数据的版权与使用条款归北京大学及各原站所有。
