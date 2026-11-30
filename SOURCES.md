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
