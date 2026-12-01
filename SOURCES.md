# 数据来源与模型约定

本版使用少量 25 °C 的近似教学常数，并非完整标准数据库。常数可能因标准态、离子强度、固相类型和文献而变化。所有常数硬编码于 `docs/chemistry/data.js`，没有从这些站点批量复制数据或源码。

- Acid dissociation constants at 25 °C — Chemistry LibreTexts:
  https://chem.libretexts.org/Ancillary_Materials/Reference/Reference_Tables/Equilibrium_Constants/E1%3A_Acid_Dissociation_Constants_at_25C
- Acid dissociation constants of organics — Chemistry LibreTexts:
  https://chem.libretexts.org/Ancillary_Materials/Reference/Reference_Tables/Equilibrium_Constants/E5%3A_Acid_Dissociation_Constants_of_Organics
  - Acetic acid pKa 4.756；carbonate apparent pKa 6.35/10.33；ammonium pKa 9.244。H2CO3* 包含 CO2(aq)。
  - HSO4− pKa 1.99 为常见近似值；水 Kw 1e−14。
- Solubility Products — David Harvey, Analytical Chemistry 2.1, citing Martell & Smith:
  https://chem.libretexts.org/Bookshelves/Analytical_Chemistry/Analytical_Chemistry_2.1_by_David_Harvey/Analytical_Chemistry_Volume_II_(Harvey)/07:_Appendix/7.10:_Solubility_Products
  - AgCl, AgBr, AgI, BaSO4, CaSO4, CaCO3(calcite), Ag2SO4, Mg(OH)2, Ca(OH)2, Cu(OH)2, Ag2O。
  - Ag2O + H2O ⇌ 2Ag+ + 2OH− 的 log Ksp = −15.42。
- Solubility Constants for Compounds at 25°C — Chemistry LibreTexts:
  https://chem.libretexts.org/Ancillary_Materials/Reference/Reference_Tables/Equilibrium_Constants/E3._Solubility_Constants_for_Compounds_at_25C
  - BaCO3、Ag2CO3 近似值。CaSO4 固相为单一简化相，没有区分不同水合物。
- Stepwise association constants — Chemistry LibreTexts:
  https://chem.libretexts.org/Ancillary_Materials/Reference/Reference_Tables/Equilibrium_Constants/E4a%3A_Stepwise_Association_Constants
  - Ag+ + NH3: log K1=3.31, log K2=3.91; cumulative log β2=7.22。
- Formation constants for complex ions — Lumen/LibreTexts:
  https://chem.libretexts.org/Courses/Lumen_Learning/Book%3A_General_Chemistry__Lecture_and_Lab_(Lumen)/10%3A_Appendices/10.11%3A_Formation_Constants_for_Complex_Ions
  - Cu(NH3)4^2+ 累积 β≈1.7×10^13（log β≈13.23）；未包括其他铜氨络合物。
- USGS PHREEQC v3 documentation, conceptual reference (not integrated):
  https://pubs.usgs.gov/tm/06/a43/

对于正式竞赛或大学定量用途，需要更一致的热力学数据库和交叉验证。当前颜色为教学示意，不是来源数据中的光谱量。

## v0.2 新增参数

- PHREEQC `phreeqc.dat`（读取其中少量常数，并未集成软件或整库）：
  https://github.com/phreeqc-dev/phreeqc/blob/master/database/phreeqc.dat
  - Al3+ + n H2O ⇌ Al(OH)n^(3-n) + n H+：log K = -5.00, -10.1, -16.9, -22.7。
  - AlSO4+ / Al(SO4)2-：log beta 3.5 / 5.0；Al3+ + HSO4-：log K 0.46，与 HSO4 质子化常数组合。
  - 无定形 Al(OH)3 酸溶解 log K 10.8；与 Kw 组合得到 OH- 表达式 log Ksp = -31.2。
  - Cu2+ 的四级水解总常数 -8.000、-13.680、-26.900、-39.600；CuSO4(aq) log beta 2.310。
- NIST Chemistry WebBook, carbon dioxide, Henry's law:
  https://webbook.nist.gov/cgi/cbook.cgi?ID=C124389&Mask=1D
  - 298.15 K 时 kH 约 0.034 mol/(kg bar)，本模型以水密度近似 1 kg/L。
- Davies activity coefficient equation, 25 °C approximation. A=0.509; neutral species gamma=1. Concentration approximates molality. Model flags I>0.1 mol/L and rejects I>0.5 mol/L.
  https://water.usgs.gov/water-resources/software/PHREEQC/documentation/phreeqc3-html/phreeqc3-50.htm

新数据是有限的教学模型选取，不是统一标准数据库的完整导入；仍须独立数值交叉验证。


## v0.3.1 操作规范参考（教学约束，不是完整 SOP）

- ACS, Know Your Lab Techniques: Titration: https://inchemistry.acs.org/college-life/titration.html
  固定滴定管、移去加液漏斗、排除尖端气泡、初始读数和定量滴定技巧。
- University of Texas at Arlington, Department of Chemistry and Biochemistry, Lab Safety:
  https://www.uta.edu/academics/schools-colleges/science/departments/chemistry/department-info/safety
  禁止口吸、适当防护、试剂混合顺序、安全培训。
- Duke University, Chemistry Safety Manual: https://chem.duke.edu/about/safety-manual
  试剂标签、防护、禁止口吸及正确稀释原则。
- University of Arkansas Little Rock, Chemistry LibreTexts, Burettes:
  https://chem.libretexts.org/Courses/University_of_Arkansas_Little_Rock/000%3AChem_1403L_General_Chemistry_Lab/00%3A_General_Information/0.1%3A_Laboratory_Techniques/04%3A_Burette
  液面读数与滴定管操作。

程序中的虚拟清洗、润洗、排尖端气泡、润湿水用量是软件物料账假设，并非这些来源推荐的实际操作剂量。具体实验必须遵循所在实验室的 SOP、SDS 及指导人员要求。


## v0.5.0
- CIAAW, Abridged Standard Atomic Weights: https://ciaaw.org/abridged-atomic-weights.htm
  摩尔质量按常用原子量取近似值；水合硫酸铜用 CuSO4·5H2O 的式量 249.68 g/mol。
- University of Arkansas Little Rock, Analytical Balances:
  https://chem.libretexts.org/Courses/University_of_Arkansas_Little_Rock/000%3AChem_1403L_General_Chemistry_Lab/00%3A_General_Information/0.1%3A_Laboratory_Techniques/02%3A_Analytical_Balances
- Proper Use of Balances:
  https://chem.libretexts.org/Ancillary_Materials/Demos_Techniques_and_Experiments/General_Lab_Techniques/Proper_Use_of_Balances
  参考称量容器、去皮、不得直接在秤盘称药品等要求。程序的质量范围、容器质量与洁净状态均为仿真假设。


## v0.5.1
- NIST Chemistry WebBook, Water, liquid phase heat capacity: https://webbook.nist.gov/cgi/cbook.cgi?ID=C7732185&Table=on&Type=JANAFL
  室温液态水定压热容的依据，取教学近似 4.18 J/(g K)。
- OpenStax Chemistry 2e, Appendix E: Water Properties: https://openstax.org/books/chemistry-2e/pages/e-water-properties
  采用 25–75 ℃ 的水 pKw 近似表值并分段线性插值。中性 pH = pKw/2。
- IAPWS R11-24: Revised Release on the Ionization Constant of H2O: https://iapws.org/technical-guidance/release/Ionization
  用于后续完整温度和密度依赖模型的参考；本版未实现该完整公式。
- 40 J/K 烧杯热容、1 W/K 线性散热、有效功率档位、时间倍率及冷却截止阈值均为本软件显式假设，而非上述来源的设备校准数据。

## v0.5.3
- NIST Chemistry WebBook, Carbon dioxide, Henry's Law data: https://webbook.nist.gov/cgi/cbook.cgi?ID=C124389&Mask=17
  298.15 K 的 CO₂ 水中亨利常数取约 0.034 mol/(kg·bar)，按既有教学近似换算为 0.034 mol/(L·bar)。
- OpenStax Chemistry 2e, 11.3 Solubility: https://openstax.org/books/chemistry-2e/pages/11-3-solubility
  亨利定律及气体分压与溶解量的关系。双气室固定容积、忽略空气与水蒸气、取样室体积档位均为明确的虚拟模型设计，不是标准真实实验设备参数。
