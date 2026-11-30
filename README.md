# OpenChemLab · 开放化学实验室

**v0.1.0 / 可运行的工程起点（实验性教学模拟器）**

目标：中文、开源、2D、可自由操作的虚拟化学实验室；长期支持中学、竞赛和大学化学。当前版本是首个真实水溶液平衡计算原型，不是 NB 实验室的复制品，也不是成熟科研软件。所有器材图形为原创 SVG。

## 立即运行

- 单文件预览：运行 `python tools/build_preview.py` 生成 `OpenChemLab-preview.html`，随后用浏览器打开，不需要安装依赖。单文件使用内嵌 Worker，浏览器不允许 Worker 时回退至主线程。
- 开发版本：进入仓库目录，执行 `python -m http.server 8000 --directory docs`，打开 `http://localhost:8000/`。不需要 npm install、API 密钥或服务端数据库。开发版采用 ES Modules，不建议直接双击 `docs/index.html`（浏览器可能禁止 file:// 模块）。
- 数值测试：Node.js 20+，执行 `npm test`。
- 建议使用近期 Chrome、Edge 或 Firefox。当前只在 Chromium 自动化环境检查了单文件交互；未实测全部浏览器、真机或 GitHub Pages 线上部署。

## GitHub Pages 发布

1. 创建一个名为 `OpenChemLab` 的 GitHub 仓库。
2. 将本项目文件（包括 `docs/`、`tests/`、`.github/`、`package.json` 等）放在仓库根目录，不要把外层压缩包当作网站文件。
3. 在 Settings → Pages → Build and deployment 中选择 **Deploy from a branch**。
4. Branch 选择 `main`，文件夹选择 `/docs`，点击 Save。
5. 部署成功后访问 `https://你的用户名.github.io/OpenChemLab/`。实际地址以 Pages 页面显示为准。

GitHub 官方文档：https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site

也可以用 Git（将 USER 替换成自己的 GitHub 用户名）：

```bash
git init -b main
git add .
git commit -m "Initialize OpenChemLab v0.1"
git remote add origin https://github.com/USER/OpenChemLab.git
git push -u origin main
```

需要用户自行创建仓库并完成身份验证。此压缩包不包含任何凭据。

## 使用方式

- 从左侧选择试剂，在工作台下方设置浓度和体积，点击“加入试剂”；桌面端也可直接拖动试剂到容器（未选中的试剂使用其默认浓度）。
- 点击或拖动烧杯、锥形瓶，改变选择及位置。最多 6 个容器。手机端采用点选试剂后添加方式。
- 使用“转移全部体系”把某一容器内的所有分析组分、液体和固相转到另一个容器，再求新平衡；不是过滤或倾析。
- 在右侧查看 pH、离子强度、物种浓度、固相物质的量、饱和指数及数值残差。
- pH 曲线使用当前容器最近 16 个试剂记录前缀的平衡值，不是反应动力学曲线；容器合并后也不是实际时间轨迹。
- 可撤销、重做、导出 JSON 实验记录、导入记录。本地浏览器允许 localStorage 时自动保存；导出文件适合备份。
- 方程式配平器：填写已知反应物及生成物；如 `MnO4^- + Fe^2+ + H^+ -> Mn^2+ + Fe^3+ + H2O`。支持圆括号、方括号、水合物和明确的离子电荷。仅在有唯一正整数比例解时给出结果，不推断生成物或反应可行性。

## 建议探索

| 内置案例 | 重点 |
| --- | --- |
| 弱酸滴定 | 25 mL 0.05 M 醋酸，添加 12.5 mL 0.05 M NaOH，半当量点约 pH 4.76 |
| 卤化银竞争沉淀 | 在 Cl−/Br−/I− 混合体系中逐步加入 AgNO3，比较多种固相 |
| 沉淀与络合 | 银盐与氯化钠混合后，加入氨水，观察银氨络合对 AgCl 溶解的影响 |
| 碳酸体系 | 加酸后比较 CO3、HCO3、溶解 CO2；模型不允许 CO2 逸出 |
| 多固相竞争 | 钡、钙、碳酸根、硫酸根共同参与相平衡 |
| 铜氨体系（简化） | 观察 Cu(OH)2 和四氨合铜的竞争，注意中间络合物未收录 |

以上为虚拟模型探索用例，不是现实实验操作或安全指导。

## 工程结构

```text
OpenChemLab/
├── docs/                         # GitHub Pages 发布目录
│   ├── index.html                # 语义化中文界面
│   ├── style.css                  # 响应式原创界面
│   ├── app.js                     # 交互、状态、SVG、存档
│   └── chemistry/
│       ├── data.js                # 试剂、物种、固相和常数
│       ├── equilibrium.js         # 联立平衡求解器
│       ├── balance.js             # BigInt 有理数配平
│       └── worker.js              # 独立化学计算线程
├── tests/equilibrium.test.js      # 数值及配平回归测试
├── tools/build_preview.py         # 构建无依赖单文件预览
├── .github/workflows/test.yml     # GitHub Actions 自动测试
├── ARCHITECTURE.md
├── SOURCES.md
├── ROADMAP.md
├── package.json
└── LICENSE
```

## 重要科学边界

- 25 °C、理想溶液、体积可加、完全混合、固定液相总分析组分。未采用活度系数校正；高离子强度会造成明显误差。
- 19 种试剂、25 个水溶液物种、13 个候选固相；这些是**模型条目**，不表示可覆盖所有真实反应或已完成系统性实验验证。
- 不包含气液平衡、反应动力学、氧化还原、真实混合过程、温度变化、全部络合和矿物相、有机合成、仪器光谱等。
- 对已收录的平衡方程同时求解，未知物种无法自动发现。如果数值不收敛，界面报告失败；如果缺少数据，即便收敛也不能证明是真实体系的完整结果。
- 目前没有接入 PHREEQC、Reaktoro、Cantera 或 RDKit；后续接入需要独立的数据库映射、测试、许可审查及性能验证。
- 颜色、液面、沉淀颗粒仅为 2D 示意；不表示精确的光谱、浊度或沉积体积。
- 不是实验安全指导，也不得据此安排现实化学实验。

详细算法、数据来源和发展计划见 `ARCHITECTURE.md`、`SOURCES.md` 与 `ROADMAP.md`。
