# System Design

change `iaa-computing`（issue #1419）的後端設計。脈絡基準是同目錄的 `system-analysis.md`；它的 13 個待決問題都照建議定案（主 session 依維護者的概括授權裁定，維護者可覆核），本文以「待決 N」引用；`clarification.md` 的 Q2 與 P1 到 P5 已寫進本文。

本次補上七種輸出類型的真正算法，沿用已有的排入、重試、收尾與狀態推進（`openspec/specs/iaa-calculation/`）。沒有新端點、沒有 migration、沒有新套件。

用詞照 system-analysis：「有效作答」「配對」「替身」。另外，「共同樣本」指至少兩位標記員有有效作答的樣本；「連續體」指一段原文（一般輸入一筆一段，項目對一筆兩段）。

## 指標的算法

### 共同規則

| 項目                     | 規則                                                                                                                                                                                                                          |
| :----------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 一位標記員               | 一個平台帳號（待決 11）。同一人在同一筆有兩份作答時，**先選紀錄**：在已提交、沒被排除的紀錄裡取 `submitted_at` 較早的，同時間取 `id` 較小的。選定之後才看有沒有效                                                             |
| 缺值                     | 沒交、被排除、選定的那一份 `bypassed` 為真，都是沒有這一格；不補值，也不當成空白答案。較早的那一份是「無法判定」時就是缺值，**不改用較晚的那一份**                                                                            |
| 有效標記員數、有效樣本數 | 有至少一筆有效作答的人數；至少一人有有效作答的樣本數。都含只有一個人標的樣本                                                                                                                                                  |
| 進入公式的樣本           | 七種都只用共同樣本。ICC 也一樣，只有一個人標的樣本不進 ICC（sd 的選擇，和 Alpha 一致）                                                                                                                                        |
| 巨集平均                 | 算得出來的對象取簡單平均；一個都不剩才是「無法計算」（待決 2、05-02 Q16）                                                                                                                                                     |
| `std`                    | 每一對有共同樣本的標記員，只用兩人都有效的樣本算同一個主指標；算不出來的那一對略過；取樣本標準差（除以對數減 1）。少於兩對，或主指標「無法計算」時是 `null`（待決 4）。多標籤、多維度的每一對先對「主指標有採用的對象」取平均 |
| 尾數                     | 存之前四捨五入到小數第 12 位，負零存成 `0.0`（待決 13）。達標仍以存下的值比門檻，`0.796` 是未達標                                                                                                                             |
| 精確度                   | 全程用精確的數，不看容差。Alpha、uα、F1 的加總是整數；ICC 的分數以 `Decimal(repr(x))` 轉成十進位的精確值，加總時換成同一個小數位數的整數。最後都以 `fractions.Fraction` 相除，存之前才轉成浮點數                              |

**「無法計算」的原因代碼**，依序判斷，取第一個成立的：

| 順序 | 代碼                   | 什麼時候                                                                                                            |
| ---: | :--------------------- | :------------------------------------------------------------------------------------------------------------------ |
|    1 | `too_few_annotators`   | 有效標記員少於 2 位                                                                                                 |
|    2 | `too_few_items`        | 有效樣本少於 2 筆                                                                                                   |
|    3 | `no_shared_items`      | 沒有共同樣本                                                                                                        |
|    4 | `too_few_shared_items` | 只有 ICC：共同樣本只有 1 筆                                                                                         |
|    5 | `all_labels_rare`      | 只有多標籤：每個標籤都被當成稀有標籤排除                                                                            |
|    6 | `no_variation`         | 共同樣本裡的值全都相同：所有人選同一個標籤、**所有分數都相同**，或 uα 整份只有一種值                                |
|    7 | `undefined_estimate`   | 只有 ICC：聯立式無解、分母小於或等於 0，或結果**大於 1**。低於 -1 照樣給數值，也就是未達標（`clarification.md` Q2） |
|    8 | `no_computable_target` | 巨集平均的對象各自因 4、6、7 算不出來，而且原因不只一種；只有一種時就用那一種                                       |

1 到 3 對應 05-02 已定的三句原因文字。4 到 8 沒有字，由 #784 帶著補進 05-02；在那之前概覽只寫「無法計算」。

### 單一標籤：`nominal_alpha`

- **單位與配對**：一筆樣本一個單位；值是那條標籤路徑，整條相同才相同
- **公式**（Krippendorff 2011, _Computing Krippendorff's Alpha-Reliability_）：樣本 u 有 m_u 個值，其中標籤 c 有 n_uc 個；n = Σ m_u，n_c = Σ n_uc，只加共同樣本

  α = 1 − (n − 1) · Σ_u [ (m_u² − Σ_c n_uc²) / (m_u − 1) ] ÷ (n² − Σ_c n_c²)

- **算例 A**（05-02-S209，規格寫定）：`0.5625`，畫面 `0.56`；三對是 1、0、0，`std` 是 `0.577350269190`
- **算例 B**（公開）：上述論文第 9 頁的 4 人 12 筆、有缺值的資料，值是 `0.743`；本設計的公式得 113/152 = `0.743421052632`，測試以論文的三位小數比對
- **代價**：O(標記數 ＋ 各筆的配對數)

### 多標籤：`label_set_alpha`

- **單位與配對**：每條完整路徑各算一次 Alpha，值只有「選」與「沒選」；不併進祖先
- **公式**：樣本 u 有 p_u 人選了路徑 k；n₁ = Σ p_u，n = Σ m_u

  α_k = 1 − (n − 1) · Σ_u [ p_u (m_u − p_u) / (m_u − 1) ] ÷ (n₁ (n − n₁))

- **稀有標籤**：正例次數是回合全部有效作答選到它的次數，含只有一個人標的樣本；少於 5 就排除，設定裡沒人選過的是 0 次也列出（待決 6）。設定裡的路徑沿用 `answer_rules` 的 `options`，不另寫一份走樹的程式
- **算例**（手算）：3 人 4 筆，依序選 `x/x/x`、`x/y/xy`、`y/y/y`、`yz/y/x`。正例 x 6、y 7、z 1，z 排除；n = 12，兩者的分歧和都是 2。α_x = 1 − 11·2/36 = `0.3889`，α_y = 1 − 11·2/35 = `0.3714`，巨集平均 `0.380158730159`
- **代價**：只累加有選到的路徑，和標籤總數無關；配對的計數最多「配對數 × 用到的標籤數」格

### 單維度、多維度：`dimension_icc`

兩型用同一個算法，單維度就是只有一個對象的巨集平均。

- **公式**：ICC(2,1) ＝ σ²_a / (σ²_a + σ²_b + σ²_e)，a 是樣本、b 是標記員。變異數成分用 Henderson 第一法（待決 1），允許缺格。N 是格數，a、b 是樣本數與標記員數，k_a = Σ n_i² / N，k_b = Σ n_j² / N；T₀ = Σx²，T_a = Σ x_i.²/n_i，T_b = Σ x_.j²/n_j，T_μ = x..²/N，解：

  | 等式左邊             | σ²_a    | σ²_b    | σ²_e          |
  | :------------------- | :------ | :------ | :------------ |
  | T_a − T_μ            | N − k_a | a − k_b | a − 1         |
  | T_b − T_μ            | b − k_a | N − k_b | b − 1         |
  | T₀ − T_a − T_b + T_μ | k_a − b | k_b − a | N − a − b + 1 |

- 負的變異數成分**不歸零**：這樣每個人都標滿時，結果和 Shrout–Fleiss 的 ICC(2,1) 完全相同
- 用精確的數計算（見共同規則），所以剛好 -1、1 或分母剛好 0 都判斷得準
- **算例 A**（公開）：Shrout 與 Fleiss 1979 的 6 筆 4 人資料（列為 `9 2 5 8`、`6 1 3 2`、`8 4 6 8`、`7 1 2 6`、`10 5 6 9`、`6 2 4 7`），發表值 `0.29`，得 `0.289763779528`
- **算例 B**（手算，標滿）：`(1,2)`、`(3,3)`、`(5,4)` → 4 ÷ 4.6667 = `0.857142857143`，沒有 `std`
- **算例 C**（手算，缺格）：3 人標 `(1,2,–)`、`(3,–,4)`、`(–,6,5)`。聯立式是 16 = 4A+B+2E、7 = A+4B+2E、−5.5 = −A−B+E，得 A = 4、B = 1、E = −0.5，ICC = `0.888888888889`
- **算例 D**（手算，低於 -1）：`(1,5)`、`(3,3)`、`(5,1)`。每一筆的平均都是 3、兩位標記員的平均也都是 3，MSR = MSC = 0，MSE = 16 ÷ 2 = 8，ICC = (0 − 8) ÷ (0 + 8 + ⅔·(0 − 8)) = `-3.0`，是數值，未達標
- **算例 E**（手算，分母是 0）：`(1,3)`、`(3,1)`。成分是 −2、−2、4，合計 0 → `undefined_estimate`
- **代價**：O(格數 ＋ 配對數) × 維度數；每個維度、每一對各 5 個數

### 實體辨識、關係識別：`entry_f1`

- **單位與配對**：一個片段或一個三元組；兩筆相同就是 `answer_values.merge_key` 相等，形狀由輸出類型清單給。段落、所屬發言、關係觸發詞與「沒有位置時用文字」都已在合併鍵裡，本次不另寫規則
- **公式**：一對標記員 i、j 把共同樣本的片段合起來，F1_ij ＝ 2·|相同| ÷ (|i| + |j|)；主指標是各對的簡單平均（待決 5）
- **沒有定義**：只會是代碼 1 到 3；提交至少一筆，所以分母不會是 0
- **算例**（手算）：第 1 筆甲 `{1,2}`、乙 `{1,3}`、丙 `{1,2}`，第 2 筆甲 `{4}`、乙 `{4}`。甲乙 4/6、甲丙 1、乙丙 2/4，平均 `0.722222222222`，`std` `0.254587538609`
- **代價**：O(片段數 × 每筆人數)

### 序列標註：`unitizing_alpha`（uα）

用 Krippendorff、Mathet、Bouvry、Widlöcher 2016 年的 uα：沒標的區段也是一個值（φ），以字元長度加權（待決 3）。

- **單位與配對**：每段原文依標記切成區段；兩人在同一段的同一個字元上，標籤相同（或都沒標）就是相同。不同段、不同則各是一個連續體，永遠不相交
- **公式**：先算一致與不一致的**重合長度**，其他的量都由它來，不由區段的長度直接加總。

  | 記號 | 定義                                                                                                                         |
  | :--- | :--------------------------------------------------------------------------------------------------------------------------- |
  | m_t  | 連續體 t 上有有效作答的標記員數。m_t < 2 的連續體**整段不進入任何一個量**，S 也不算它                                        |
  | ℓ_ck | Σ_t [ 1 ÷ (m_t − 1) ] · Σ_{i≠j} （i 標 c、j 標 k 的重合長度）。i、j 是 t 上有有效作答的標記員，有順序，一對算兩次；c、k 含 φ |
  | ℓ_c  | Σ_k ℓ_ck，重合矩陣的邊際                                                                                                     |
  | ℓ    | Σ_c ℓ_c                                                                                                                      |
  | D    | Σ_c ℓ_cc，矩陣的對角線                                                                                                       |
  | S    | 上述連續體裡，每位有有效作答的標記員的每一個區段：有標籤的加長度²，沒標的加長度（一次方）。只有 S 直接用區段的長度           |

  uα ＝ 1 − (ℓ − D)(ℓ² − S) ÷ [ ℓ (ℓ² − Σ_c ℓ_c²) ]

  這是原作者勘誤的寫法：公式 6 的 ℓ_φ·、ℓ_·≠φ、ℓ.. 是矩陣的邊際與總和，扣除項才是區段長度 L(S_ig)；讀過的兩份公開實作也這樣算

- **本專案可以直接加區段長度**：每位有效標記員的區段（含沒標的）恰好鋪滿整段原文，沒有縫也不重疊，所以 ℓ_c 等於 Σ_t Σ_i（i 在 t 上標 c 的總長度），ℓ 等於 Σ_t m_t · t 的長度。證明兩步：
  1. i 標 c 的每一個字元，在其他 m_t − 1 位標記員那裡各恰好落在一個區段，所以對 j、k 加總是 (m_t − 1) × i 標 c 的長度
  2. 除以 m_t − 1，再對 i、t 加總，就是上式。沒有作答的人不在 i、j 裡，也不在 m_t 裡，所以有缺值時一樣成立

  區段之間有縫時不成立：縫裡的字元沒有值可以比，矩陣會少算，兩種加法得到不同的數

- **多段原文合併是本專案的延伸，不是論文的公式**：各連續體的 ℓ、D、S 先加總再算一個 uα，m 逐段取。每一段的標記員數都相同時，它等於把各段接成一條長文再用論文公式（隨機 300 組比對，差距小於 10⁻¹⁵）；標記員數不同時沒有發表的公式可對照。需要讓維護者知道
- **原文長度**：畫面給標記員看的那段文字的 Unicode 碼位數，和存檔時檢查位置走同一條路：
  1. 以 `content_columns` 取**全部**欄位，輸入與參考都要；JSON 要不要縮排由全部欄位一起決定，只量輸入會算出不同的長度
  2. 數字照檔案原本的寫法解開（`1.10` 不變成 `1.1`）
  3. `item_fields` 轉成文字之後才只留 `role` 是 `input` 的，依序就是第 0 段、第 1 段
- **算例**（都是長度 10 的原文；只有一筆的用來測累加器，走整條計算會先遇到「有效樣本少於 2 筆」）：
  - 手算：甲 `P[0,4)`、乙 `P[2,4)`。ℓ = 20、D = 16、S = 34、ℓ_P = 6、ℓ_φ = 14 → 1 − 4·366 ÷ (20·168) = `0.564285714286`
  - 手算，**延伸**：第 1 筆同上；第 2 筆甲、乙、丙都是 `P[0,4)`。ℓ = 50、D = 46、S = 100、ℓ_P = 18、ℓ_φ = 32 → 1 − 4·2400 ÷ (50·1152) = `0.833333333333`
  - 手算，三人：長度 55 的原文，三人標 `k` 在 `[3,14)` 與 `[22,52)`、`[3,9)` 與 `[22,52)`、`[22,45)`。ℓ = 165、D = 129、S = 2551、ℓ_k = 100、ℓ_φ = 65 → 1 − 36·24674 ÷ (165·13000) = `0.585890909091`
  - 手算，05-02-S198：一筆兩段，甲在第一段、乙在第二段標 `P[0,4)` → `-0.2`；同樣的資料在 `entry_f1` 是 `0`
- **代價**：每一對以雙指標走過排序後的區段，是片段數的一次方，沒有片段數平方的步驟

**來源查到哪裡**

| 來源                                                                         | 讀到了嗎             | 證實什麼                                                                                                                                              |
| :--------------------------------------------------------------------------- | :------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 論文本文（doi `10.1007/s11135-015-0266-1`）                                  | **沒有**，不開放     | 主公式沒有對照原文；沒有取得論文自己的算例                                                                                                            |
| 原作者的勘誤（doi `10.1007/s11135-015-0289-7`，免費全文）                    | 有                   | 公式 6 的正確版本：扣除項 S 的寫法（有標的平方、沒標的一次方）與分母。只有一個標籤時 uα 就等於公式 6；隨機資料比對，差距小於 10⁻¹⁵                    |
| 公開實作 `zeljkobekcic/KrippendorffUnitizedAlpha`、`lindanna/unitized_alpha` | 只讀，沒有執行       | 兩份都註明實作這篇論文，多標籤的公式和上面相同                                                                                                        |
| 前者 README 的算例，印出 `0.5671992508994135`                                | 把資料打進自己的程式 | 用矩陣的邊際算，**完全相同**；直接加區段長度會得 `0.521178`，因為它的區段之間各缺一個字元。只有一個標籤。怎麼當測試見下                               |
| 後者 README 的算例，印出 `0.474`                                             | 同上                 | **對不上**，得 `0.398298`。印出的資料和印出的結果不是同一組：它說標記涵蓋 38.33%，但那組資料的標記只有 24 ÷ 180 = 13.3%。所以不能當驗證，也不列入測試 |

**公開算例只測收尾的函式**：`unitizing.py` 把「由五個量算 uα」寫成獨立的函式，累加器與算例都經過它。測試的輸入就是矩陣算出的量：ℓ_φ = 51.5、ℓ_k = 98.5（ℓ = 150）、D = 117、S = 2541，期望 `0.5671992508994135`（差小於 10⁻¹²）。輸入可以是分數。原始區段**不得**餵給累加器：累加器的前提是鋪滿，這組資料有縫，產品裡也不會出現。累加器由上面的手算算例，與「逐字元算出整個矩陣」的對照測試（隨機資料，含缺人的連續體）守住。

結論：公式有原作者的勘誤與一個公開算例支持，兩者都只有一個標籤；多標籤的部分靠兩份公開實作寫法一致。這一型沒有門檻，算錯不會影響達標。拿得到論文時再補對一次。

## 分層與類別

### 誰指名算法（Hard Rule 5）

`output_types.json` 每一項加 `iaa_calculator`，名稱是算法，不是輸出類型：

| 輸出類型                                        | `iaa_calculator`             | `algorithm_version`   |
| :---------------------------------------------- | :--------------------------- | :-------------------- |
| `single_label`                                  | `nominal_alpha`              | `nominal-alpha/1`     |
| `multi_label`                                   | `label_set_alpha`            | `label-set-alpha/1`   |
| `single_dimension`、`multi_dimension`           | `dimension_icc`              | `icc-2-1-henderson/1` |
| `entity_recognition`、`relation_identification` | `entry_f1`                   | `pairwise-entry-f1/1` |
| `sequence_tagging`                              | `unitizing_alpha`            | `u-alpha/1`           |
| `free_text`                                     | 不放；`iaa_metric` 是 `null` | —                     |

`IaaCalculatorSelector.for_output` 改回 `IaaCalculator | None`，依序判斷：

1. 替身開著：一律替身，包含自由文字（現有契約不變）
2. 清單列了這一種，而且 `iaa_metric` 是 `null`：回 `None`，不列入計算、不留 `per_output`
3. 清單有指名算法：回那個實作
4. 其他（有指標卻沒指名、不在清單上）：永久性失敗 `calculator_unavailable`

全部不列入時（只有自由文字的任務），`per_output` 是空陣列、`algorithm_version` 是 `none`，回合是算完。程式裡沒有任何輸出類型的名稱。

### 元件

都在 `backend/app/modules/task/`，另外標明的除外。

| 層                | 元件                                                                                                   | 異動       | 職責                                                                                                                                                                                                            |
| :---------------- | :----------------------------------------------------------------------------------------------------- | :--------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 計算（純函式）    | `iaa_measures/` 的 `nominal.py`、`label_set.py`、`icc.py`、`entry_f1.py`、`unitizing.py`、`summary.py` | 新增       | 五個累加器與共同的平均、`std`、尾數、原因判斷。不碰資料庫、不知道輸出類型                                                                                                                                       |
| 計算介面          | `iaa_calculation.py`                                                                                   | 修改       | `IaaOutcome` 加 `std`、`annotator_count`、`item_count`、`targets`，都有預設值；`IaaRequest` 加 `config`（整份凍結設定，讀原文欄位要用）；新增 `IaaTarget`                                                       |
| 計算介面          | `iaa_calculators.py`                                                                                   | 修改       | 只留 `IaaCalculatorSelector`；對照表與 `selector_for` 移到 `service/iaa_registry.py`，因為實作要用 repository，放這裡會循環 import                                                                              |
| Service（worker） | `service/iaa_registry.py`                                                                              | 新增       | `IAA_CALCULATORS`（五個名稱 → 實作）、`selector_for`，與 import 時的檢查                                                                                                                                        |
| Service（worker） | `service/iaa_answer_calculators.py`                                                                    | 新增       | 五個 `IaaCalculator`：讀一頁、轉成累加器要的值、累加、收尾                                                                                                                                                      |
| Service（worker） | `service/iaa_answer_source.py`                                                                         | 新增       | `RoundAnswers`：分頁讀、每人每筆先選定一份紀錄、再挑出一種輸出類型的有效作答、數人數與樣本數、算 `input_digest`                                                                                                 |
| Service（worker） | `service/iaa_text_lengths.py`                                                                          | 新增       | 照存檔檢查位置的同一條路量原文長度；唯一呼叫 `dataset` 的檔                                                                                                                                                     |
| Service（worker） | `service/iaa_recompute.py`                                                                             | 新增       | `IaaRecomputeService`：把替身的回合重新排入，並同步送出                                                                                                                                                         |
| Service（worker） | `service/iaa_computation.py`                                                                           | 修改       | 略過 `None`；寫第 2 版的 `per_output`；`RESULT_SCHEMA_VERSION = 2`                                                                                                                                              |
| Repository        | `repository/iaa_answers.py`                                                                            | 新增       | `IaaAnswerRepository`（同步 session）：一頁 100 筆樣本的作答，作答是還沒解開的 JSON 文字                                                                                                                        |
| Repository        | `repository/iaa_recompute.py`                                                                          | 新增       | `IaaRecomputeRepository`（同步 session）：`computed_by` 找回合；`requeue` 一次做完移動回合、刪結果與新增工作，任一步改不到就回 `None`，由呼叫者 rollback。`iaa_jobs.py` 接近 400 行的上限，所以放新檔           |
| Repository        | `repository/iaa_jobs.py`                                                                               | 修改       | **共用 SQL 的唯一所在**：移動回合狀態、下一次的次數、新增工作、讀既有工作這幾句的建構函式留在這裡，兩個檔都用；`iaa_recompute.py` 只有「找替身的回合」與「刪舊結果」兩句是自己的。`IaaJobRepository` 的方法不變 |
| Task              | `tasks.py`、`app/worker.py`                                                                            | 修改       | 每日工作 `requeue_stand_in_iaa_rounds`                                                                                                                                                                          |
| `dataset` 模組    | `service/public_lengths.py`、`repository/public_items.py`                                              | 新增、修改 | `iter_public_lengths`（見下）                                                                                                                                                                                   |

`answer_values.py` 另加一個公開函式 `answer_entries(presentation, value) -> list[Any]`，回傳一個作答值裡的各筆（標籤、分數、片段、三元組）；檢查作答與本次的算法都用它，鍵名仍只寫在 `_LIST_KEYS` 一處，不讓別的檔讀私有的對照表。

沿用不改：`merge_key`、`answer_rules`、`dimension_names`、`item_fields`、`content_columns`、`round_agreement`（已經讀 `std`）、`worker_session`、`dialect_insert`、`Clock`。搜過 `krippendorff`、`stdev`、`icc`、`f1`，後端沒有現成的一致性或統計函式。

**跨模組取用**：只有 u-α 讀原文長度。`dataset` 現有的讀取函式都是非同步 session，worker 是同步的，所以加一個最小的：

```python
def iter_public_lengths(
    db: Session,
    item_ids: Collection[uuid.UUID],          # at most 100
    columns: Collection[str],
    measure: Callable[[Mapping[str, object]], tuple[int, ...]],
) -> Iterator[tuple[uuid.UUID, tuple[int, ...]]]: ...
```

它一次解開一筆、交給 `measure`、只回長度，內容不出這個函式。`measure` 由 `task` 給，因為「畫面顯示成什麼文字」的規則在 `item_fields`，不能有第二份。只讀公開的那一半；受保護欄位在另一張表，指名了也讀不到。解開一筆的程式和 `iter_public_values` 共用，數字保留原本的寫法。要加一條 `ignore_imports`：`app.modules.task.service.iaa_text_lengths -> app.modules.dataset.service`，跨模組的放行由 11 條變成 **12 條**；主規格 `backend-code-boundaries`「業務模組之間不得互相 import」寫死了條數與清單，要由本 change 的 spec delta 一起改。`SCORING_READ_GRANTS` 不動，本工作沒有讀標準答案的權利。

```mermaid
classDiagram
  direction LR
  class IaaComputationService {
    <<修改>>
    +run(submission_id UUID, celery_task_id str | None) IaaRunOutcome
    +fail(submission_id UUID, code str) bool
  }
  class IaaCalculatorSelector {
    <<修改 iaa_calculators.py>>
    +for_output(output_key str) IaaCalculator | None
  }
  class IaaCalculator {
    <<Protocol>>
    +algorithm_version str
    +calculate(db Session, request IaaRequest) IaaOutcome
  }
  class AnswerCalculators {
    <<新增 五個實作 iaa_answer_calculators.py>>
    +calculate(db Session, request IaaRequest) IaaOutcome
  }
  class Measure {
    <<新增 五個累加器 iaa_measures/>>
    +add(answers Mapping) None
    +result() MeasureResult
  }
  class RoundAnswers {
    <<新增 iaa_answer_source.py>>
    +annotator_count int
    +item_count int
    +pages() Iterator~AnswerPage~
    +digest() str
  }
  class IaaTextLengths {
    <<新增 iaa_text_lengths.py>>
    +of(item_ids Collection~UUID~) Mapping~UUID, tuple~
  }
  class IaaAnswerRepository {
    <<新增 repository/iaa_answers.py>>
    +answer_page(run_id UUID, after int, items int) IaaAnswerPage
  }
  class IaaRecomputeService {
    <<新增 iaa_recompute.py>>
    +run() IaaRecomputeOutcome
  }
  class IaaJobRepository {
    <<沿用 repository/iaa_jobs.py>>
    +complete(context IaaJobContext, result IaaResultValues, at datetime) bool
    +fail_job(submission_id UUID, from_statuses Collection~str~, code str, at datetime) bool
  }
  class IaaRecomputeRepository {
    <<新增 repository/iaa_recompute.py>>
    +computed_by(versions Collection~str~, limit int) list~IaaRound~
    +requeue(trial_round IaaRound, versions Collection~str~, job Callable) UUID | None
  }
  class dataset_service {
    <<dataset 模組的公開函式>>
    +iter_public_lengths(db Session, item_ids Collection, columns Collection, measure Callable) Iterator
  }
  class IaaOutcome {
    <<修改>>
    +value float | None
    +uncomputable_reason str | None
    +input_digest str
    +std float | None
    +annotator_count int | None
    +item_count int | None
    +targets tuple~IaaTarget~
  }
  class AnnotationRecord {
    <<model 沿用>>
    +run_id UUID
    +assignment_id UUID
    +author_membership_id UUID
    +answer_payload dict
    +version int
    +status str
    +submitted_at datetime
  }
  class TaskTrialIaaResult {
    <<model 沿用>>
    +trial_round_id UUID
    +result_schema_version int
    +algorithm_version str
    +result_payload dict
  }
  IaaComputationService --> IaaCalculatorSelector
  IaaComputationService --> IaaJobRepository
  IaaCalculatorSelector ..> IaaCalculator
  AnswerCalculators ..|> IaaCalculator
  AnswerCalculators --> RoundAnswers
  AnswerCalculators --> Measure
  AnswerCalculators --> IaaTextLengths
  AnswerCalculators ..> IaaOutcome
  RoundAnswers --> IaaAnswerRepository
  IaaTextLengths ..> dataset_service
  IaaAnswerRepository ..> AnnotationRecord
  IaaRecomputeService --> IaaRecomputeRepository
  IaaRecomputeService --> IaaJobRepository : fail_job
  IaaRecomputeRepository ..> IaaJobRepository : 共用 SQL
  IaaRecomputeRepository ..> TaskTrialIaaResult
  IaaJobRepository ..> TaskTrialIaaResult
```

### 讀作答

- **哪些列**：`annotation_record` 的 `run_id` 等於這一回合的試標執行、`status = 'submitted'`，而且名額沒有 `task_annotation_exclusion`。不看成員現在的狀態，所以停用、移除的人照算；例外池不影響（待決 10）
- **哪些欄**：樣本識別與清單位置、帳號識別、`submitted_at`、紀錄識別與版本、`answer_payload`。**不 join** 審核、仲裁、資料切分或受保護內容的表
- **分頁**：以 `task_run_item.list_position` 每 100 筆樣本一頁，位置往後推，不用 `OFFSET`；只有一頁的作答在記憶體裡，而且是文字。**輪到一筆樣本才解開它的作答**，算完就放掉：一次解開一頁時，每筆 273 人的多維度要 789 MB，見[§記憶體的上限](#記憶體的上限)。現有索引夠用，不加索引
- **交易**：每讀完一頁就 `rollback` 結束讀取交易再計算。回合結束後作答、設定與排除都不會再變，跨頁不需要同一個快照
- **`input_digest`**：算法識別、輸出類型、設定版本，加上依序的（紀錄識別、版本）的 SHA-256，不含答案
- **資料壞掉**：uα 的位置超出原文，記永久性失敗 `answer_out_of_text`；序列標註的作答帶著所屬發言，記 `unsupported_position`（目前存不進去，#1318 開放時一併補每一則的長度）

### 替身的回合重新排入（待決 12）

每日工作 `requeue_stand_in_iaa_rounds`，登記在 `fail_overdue_iaa_jobs` 之後：

1. 替身還開著：什麼都不做
2. 找結果的 `algorithm_version` 恰好是 `stand-in/1`、回合是 `done` 的，由舊到新。一次最多 100 個回合；**背景工作在行程內立刻執行時（`task_always_eager`）一次只排 1 個**，因為送出就等於當場算完，一百個會塞進同一支每日工作
3. 每個回合一個交易：回合 `done → pending`、刪掉舊結果、新增 `iaa:<n>` 工作，觸發成員沿用那次執行最新一份工作的人。任何一步改不到列就整筆 rollback。鎖的順序和人工重試相同：先回合、再新增工作
4. commit 之後**同步送出**，再處理下一個回合。每日工作用的是 worker 的同步 session，不能用 `IaaScheduleService.dispatch`（非同步），所以在 `IaaRecomputeService` 寫同步的那一份；工作名稱、`scoring` 佇列、訊息只帶工作識別、訊息識別等於工作識別，由兩邊共用的一個函式給
5. 送出時的三種結果：

| 送出的結果             | 做什麼                                                                                                                      | log                            |
| :--------------------- | :-------------------------------------------------------------------------------------------------------------------------- | :----------------------------- |
| 成功                   | 繼續下一個                                                                                                                  | `outcome=queued`               |
| 丟出 `QUEUE_ERRORS`    | 以 `IaaJobRepository.fail_job` 把還在等待的工作與回合記為算失敗 `queue_unavailable`，commit；停止，其餘回合不動，留給下一次 | `outcome=queue_unavailable`    |
| 記失敗時資料庫也不能用 | rollback，停止；工作留在等待中，由 `fail_overdue_iaa_jobs` 收尾                                                             | `ERROR`，`reason=not_recorded` |

每日工作最後寫一行 `iaaRecompute queued=<n> complete=<布林>`；還有剩、或中途停止時是 `false`。

本機的 `pnpm run dev` 沒有排程器，要用 `run_daily_jobs --job requeue_stand_in_iaa_rounds` 觸發；行程內執行時一次一個回合，重複執行到 `complete=true`。寫進 `docs/development/workflow/local-development.mdx` §每日工作。

一定要刪舊結果：「有結果列就是算完」是既有的保證，重算失敗時不能留著替身的結果。要認哪些算法識別是一個常數集合，#784 加輔助指標時可以加進 `*/1`，不必另寫一套。

### 時間上限

- **單次**：軟上限 270 秒、硬上限 300 秒，不改。軟上限到了是暫時性失敗，重試三次後算失敗
- **同一份工作只有一個背景工作在算**（`repository/iaa_attempts.py`）：`start()` 只接受等待中的，或正在算而符合其中一項的：這是它的自動重試（`celery_task_id` 記著是第幾次，寫成 `<訊息識別>#<次數>`），或上一次開始已滿 300 秒。**開始時間由資料庫的時鐘寫入與比較**，兩台機器的時鐘不同也不影響；`start()` 把存下的時間交回來，當作這一次嘗試的記號。寫結果、記失敗與送出重試之前都要核對這個記號，所以被換手的那一次什麼都不會改。不加欄位
- **背景工作中斷**：訊息在開始計算時就已確認，通常不會再送達，由每日的 `fail_overdue_iaa_jobs` 滿一小時後記為算失敗，專案負責人再按重試。真的再送達時，未滿 300 秒的不算，滿了就重算
- **一小時**：四次嘗試加等待最多 4 × 300 ＋ 780 秒 ＝ 33 分鐘，在一小時內。排隊太久的工作仍可能被每日收尾記為 `overdue`；它一天才跑一次，而且重新排入的那一批是在收尾之後建立的，要到隔天還沒算完才會碰到

## 量測

2026-12-24 以完成的程式在 GitHub 的機器上量（4 顆 CPU、15 GB，負載 0.2 到 1.7，沒有別的工作）。作答與原文以 `python -m tests.support.iaa_volume` 寫進真的資料表，PostgreSQL 先跑過 `ANALYZE`；每一列開一個新的行程，經 `IaaComputationService.run` 算一次。記憶體是整個行程的最高值，其中 Python 與應用程式約 120 MB。兩種資料庫算出的數值與 `std` 每一列都相同。

片段、三元組、多標籤與多維度每人 20 個，原文 2,000 字，多標籤有 500 個標籤。每一格是牆鐘／記憶體最高：

| 輸出類型 | 資料庫     | 10,000 筆，5 人都標 | 10,000 筆，50 人裡每筆 5 人 | 1,000 筆，每筆 50 人 |
| :------- | :--------- | ------------------: | --------------------------: | -------------------: |
| 單一標籤 | SQLite     |      0.7 秒／124 MB |              1.0 秒／122 MB |       1.2 秒／129 MB |
|          | PostgreSQL |      1.4 秒／127 MB |              1.7 秒／125 MB |       2.1 秒／133 MB |
| 多標籤   | SQLite     |      1.5 秒／122 MB |              4.6 秒／237 MB |      12.7 秒／220 MB |
|          | PostgreSQL |      2.8 秒／126 MB |              7.7 秒／239 MB |      21.3 秒／225 MB |
| 單維度   | SQLite     |      0.7 秒／122 MB |              1.2 秒／122 MB |       1.2 秒／130 MB |
|          | PostgreSQL |      1.4 秒／123 MB |              2.1 秒／125 MB |       2.1 秒／133 MB |
| 多維度   | SQLite     |      2.3 秒／122 MB |             21.6 秒／131 MB |      12.2 秒／146 MB |
|          | PostgreSQL |      4.4 秒／124 MB |             33.8 秒／133 MB |      20.3 秒／151 MB |
| 序列標註 | SQLite     |      2.2 秒／122 MB |              6.2 秒／124 MB |       8.1 秒／144 MB |
|          | PostgreSQL |      5.0 秒／125 MB |             11.0 秒／126 MB |      13.3 秒／155 MB |
| 實體辨識 | SQLite     |      1.5 秒／123 MB |              1.5 秒／122 MB |       2.4 秒／143 MB |
|          | PostgreSQL |      3.6 秒／125 MB |              3.5 秒／126 MB |       5.1 秒／155 MB |
| 關係識別 | SQLite     |      3.0 秒／127 MB |              3.0 秒／127 MB |       5.8 秒／179 MB |
|          | PostgreSQL |      8.0 秒／131 MB |              7.9 秒／132 MB |      12.0 秒／208 MB |

最大的筆數，與剛好在 750,000 格以下的兩種：

| 情況                                                  |                SQLite |            PostgreSQL |           上限 |
| :---------------------------------------------------- | --------------------: | --------------------: | -------------: |
| 序列標註，200,000 筆、每筆 5 人                       |   46 到 53 秒，126 MB |  60 到 104 秒，129 MB | 270 秒，512 MB |
| 三元組，200,000 筆、每筆 5 人                         |   61 到 77 秒，130 MB |  89 到 166 秒，136 MB |           同上 |
| 多維度，300 筆、每筆 273 人、20 個維度                | 148 到 189 秒，446 MB | 141 到 225 秒，483 MB |           同上 |
| 多標籤，300 筆、每筆 55 人、500 個標籤、每人選 250 個 |   46 到 60 秒，301 MB |   51 到 70 秒，320 MB |           同上 |

- **兩種資料庫的時間不能直接比**：每一次分到的 CPU 不同，同一件事最多差到 1.9 倍，範圍就是這樣來的。改成一筆一筆解開之前，多維度那一列在最慢的一台量到 251 秒；在同一台上比，改之後快 2 到 6%
- **語句數只跟頁數有關**：200,000 筆是 2,007 句，序列標註多讀原文，是 4,007 句。`test_iaa_volume.py` 守住這件事
- **讀一頁作答**：PostgreSQL 的 `EXPLAIN (ANALYZE, BUFFERS)` 在 200,000 筆的正中間是 5.8 毫秒、2,423 個緩衝區，全部走索引；沒有統計資料時一樣快（三元組 91 秒，有統計資料時 89 秒）

**界線**（待決 8）：

- 常見大小沒有問題：10,000 筆、每筆 5 人，每一型都在 34 秒內
- 規格允許的最大筆數 200,000 筆、每筆 5 人，最慢 166 秒
- 一個回合的時間是各輸出類型相加，但 270 秒是整個回合的上限
- **每筆人數多的時候隨人數平方成長，格數的上限管不到時間**。照上表最慢的一台等比推算，270 秒大約是：每筆 50 人時，多標籤或多維度 1.3 萬筆、序列標註 2 萬筆；每筆 273 人的 20 個維度只有 300 多筆

所以不加新的上限，也不改 300 秒。超過界線的回合會算失敗，列進風險。

### 記憶體的上限

筆數不影響記憶體，會長大的是每一對標記員的累加器。以「格」計：一對標記員在一個對象上的計數是一格，對象是標籤或維度，`entry_f1` 每一對一格。序列標註是一對用到的標籤數加一，加的那一格是「沒有標」；第一版只算配對，273 人與 500 個標籤會記下 1,860 萬個長度卻只算 3.7 萬格（Codex 審查發現）。

- **通過標準**：一個 worker 行程的記憶體最高不超過 **512 MB**，含 Python、應用程式與一頁作答。實測最高 483 MB
- **上限 750,000 格**，是一個常數，五個算法共用。實測扣掉程式本身之後，一格連同一頁作答約是：維度 460 到 510 位元組（最大的一型），多標籤 260 到 280 位元組
- **一筆一筆解開作答**：第一次量時一頁 100 筆一次解開，多維度 789 MB、多標籤 684 MB，超過標準；三元組每筆 50 人只有 1,225 格也要 420 MB。改成輪到那一筆才解開之後，分別是 483、320 與 214 MB，格數、分頁與公式都不變
- **換算成人數**（每兩人都有共同樣本時）：500 個標籤（多標籤或序列標註）約 55 人，20 個維度約 274 人，只有一個對象時約 1,225 人
- **超過時**：要新增第 750,001 格的那一刻停止，記永久性失敗 `too_many_pairs`，不重試，log 只有代碼。不改成略過 `std`：那會和「只有兩位標記員」分不出來；也不任它耗盡記憶體，那樣 worker 會被砍掉，回合要到隔天才顯示失敗。專案負責人看到「計算失敗」，能做的是退回草稿，減少標記員或標籤

### 為什麼不用套件

`architecture.mdx` §非同步任務 寫的三個套件都不加：`krippendorff` 沒有 uα、會帶進 NumPy，沒有變異時的行為由它決定；`scipy` 沒有現成的 ICC(2,1)；`seqeval` 評的是逐格標籤，不認得合併鍵。七個主指標都是計數與加總，標準函式庫就夠快，而且「無法計算」的條件由我們控制。

## 關鍵情境

### Scenario: 被移除的標記員的既有標記仍計入

也涵蓋 05-02-S111 到 S114：讀取的條件相同。

```mermaid
sequenceDiagram
  participant T as compute_round_iaa
  participant S as IaaComputationService
  participant C as nominal_alpha
  participant R as IaaAnswerRepository
  participant DB
  T->>S: run(submission_id)
  S->>DB: 工作轉為 running，COMMIT
  S->>DB: 讀回合、執行與凍結的設定，ROLLBACK
  loop 設定裡的每一種輸出類型
    S->>S: for_output（沒有自動指標就略過）
    S->>C: calculate(db, request)
    loop 每 100 筆樣本
      C->>R: page(run_id, after)
      R->>DB: SELECT 已提交、沒被排除的作答（不看成員狀態）
      C->>DB: ROLLBACK
      C->>C: 去掉無法判定的，累加
    end
    C-->>S: 0.5625、std、人數、筆數
  end
  S->>DB: 工作 done、回合 done、寫入結果，COMMIT
```

### Scenario: 無法計算不阻擋正式標記

```mermaid
sequenceDiagram
  participant S as IaaComputationService
  participant C as 計算實作
  participant DB
  S->>C: calculate(db, request)
  alt 有效標記員少於 2 位
    C-->>S: 無法計算 too_few_annotators
  else 有效樣本少於 2 筆
    C-->>S: 無法計算 too_few_items
  else 沒有共同樣本
    C-->>S: 無法計算 no_shared_items
  else 公式沒有定義
    C-->>S: 無法計算 no_variation 等
  else 算得出來
    C-->>S: 數值
  end
  S->>DB: 回合 done（算完），結果寫 status 與原因，COMMIT
  Note over S,DB: 任何一種都不是算失敗，所以「IAA 已算完」成立
```

### Scenario: 只有兩位標記員時沒有標準差

```mermaid
sequenceDiagram
  participant Client
  participant Auth as 認證與任務角色
  participant Router
  participant Service as 概覽 service
  participant DB
  Client->>Router: getTaskOverview
  Router->>Auth: 登入者與任務成員身分
  alt 沒有登入
    Auth-->>Client: 401
  else 不是成員
    Auth-->>Client: 404
  else 標記員
    Auth-->>Client: 403
  else 專案負責人、審核員
    Router->>Service: 讀概覽
    Service->>DB: 回合與 result_payload
    Service->>Service: round_agreement：value 與 std（兩人時是 null）
    Service-->>Router: 不含原因代碼、targets、人數與算法識別
    Router-->>Client: 200
  end
```

### Scenario: 替身算過的回合重新排入

規格頁沒有這一條；名稱由本 change 的 spec delta 定。

```mermaid
sequenceDiagram
  participant B as 每日工作
  participant S as IaaRecomputeService
  participant DB
  participant Q as 佇列 scoring
  B->>S: run
  alt 替身開著
    S-->>B: 沒有動作
  else 替身關著
    S->>DB: 找 stand-in/1 的回合，最多 100 個（行程內執行時 1 個）
    loop 每個回合
      S->>DB: 回合 done → pending、刪結果、新增工作，COMMIT
      S->>Q: 同步送出工作識別
      opt 送不進佇列
        S->>DB: 工作與回合轉 failed，COMMIT
        S-->>B: 停止，其餘留給下一次
      end
    end
  end
```

## 測試的審核來源（待決 9）

產品目前每一筆提交都算「待審」，回合走不到「等待 IAA 確認」。端到端的整合測試這樣走，不改產品的 `REVIEW_PROGRESS`：

1. 以真的端點發布試標；標記員以真的端點送出作答
2. 用 `tests/support/closing.py` 的 `Closer` 加 `FixedReviews`（審核、爭議、例外都是 0），以「排除一筆未指派的作業」當最後一個收尾動作，經真的 `ClosingActionRunner` 結束回合並排入計算
3. 替身關著，以行程內執行算完；再用負責人身分讀概覽，確認數值與 `std`
4. 以真的端點開始正式標記，任務轉為正式標記中

真的從畫面走一遍移交 #1350。

## 後面的工作接什麼

| Issue                | 用到什麼                                                                                                          | 不得做什麼                                                 |
| :------------------- | :---------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------- |
| #784 分析詳情        | 讀 `per_output[]` 的數值、原因、人數、`targets[]`；補 4 到 8 的原因文字；加輔助指標時把算法版本加一，沿用重新排入 | 在讀取時另算一次主指標；把 05 頁的內容給專案負責人以外的人 |
| #1260 匯出           | 只需要回合是 `done`；數值直接讀結果                                                                               | 自己重算                                                   |
| #1406 最少標記者數 1 | 得到 `no_shared_items`，回合是算完，可以開始正式標記                                                              | 替這種情況加分支                                           |
| #1258 排除作業       | 讀取已略過排除的名額                                                                                              | 重新指派給已標過同一筆的人（待決 11，要在那裡擋）          |
| #1318 對話串序列標註 | `measure` 改回每一則的長度                                                                                        | 把整串對話當一條連續體                                     |

## 常駐文件異動

這次只寫規劃，依派工指示**還沒有改 `docs/`**；下列由 apply 的第一個群組改，`pnpm check:er` 在那時跑。

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                    | 異動 | 摘要                                                                                    |
| :------------------------------------ | :--- | :-------------------------------------------------------------------------------------- |
| §試標 IAA 計算                        | 改   | 五個算法與指名方式、不列入的規則、讀作答的條件與分頁、第 2 版結果、每日重新排入、類別圖 |
| §dataset                              | 改   | 加 `iter_public_lengths`                                                                |
| 已知限制「試標 IAA 還沒有真正的算法」 | 改   | 換成最大回合的時間界線                                                                  |

其他要一起改的檔：

| 檔案                                                              | 異動                                                                                                                                                                                                                                                                                                                                |
| :---------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/development/architecture.mdx` §非同步任務                   | 拿掉三個套件的那一句                                                                                                                                                                                                                                                                                                                |
| `docs/development/workflow/local-development.mdx` §每日工作       | 替身的回合怎麼手動重新排入                                                                                                                                                                                                                                                                                                          |
| `openspec/specs/backend-code-boundaries/spec.md`（經 spec delta） | 放行 11 條 → 12 條                                                                                                                                                                                                                                                                                                                  |
| `scenario-ledger.json`                                            | 現在記著 #784、屬於本單的 13 筆：`05-02-S198` 到 `S202`、`S209`、`S212`、`S222`，`03-03-S370`、`S371`、`S372`、`S376`，`04-02-S101`。整條由本單驗的結清；還有畫面或別的部分的，照 `clarification.md` §移出本次的驗收標準 改指接手的 issue。帳上沒有的 `05-02-S93`、`S94`、`S95`、`03-03-S227`，本單只驗計算那一半，要新增移交的項目 |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                      | 異動                                                             | 欄位／索引             | 波及的表（依字典 FK 與被參照） | Alembic migration 可逆                                            | SQLite 與 PostgreSQL 的差異                                           |
| :---------------------- | :--------------------------------------------------------------- | :--------------------- | :----------------------------- | :---------------------------------------------------------------- | :-------------------------------------------------------------------- |
| `task_trial_iaa_result` | `result_payload` 的內容改為第 2 版；`result_schema_version` 寫 2 | 沒有新欄位、索引或限制 | 無                             | **沒有 migration**。舊列維持第 1 版，讀的人遇到沒有的鍵當成沒有值 | 沒有新差異：`jsonb` 與 JSON 文字存同一份內容，都不在 SQL 裡查它的內部 |

第 2 版的 `per_output[]`，每一筆的鍵都一定有：

| 鍵                                                                          | 內容                                                                  |
| :-------------------------------------------------------------------------- | :-------------------------------------------------------------------- |
| `output_key`、`status`、`value`、`uncomputable_reason`、`algorithm_version` | 和第 1 版相同                                                         |
| `std`                                                                       | 數字或 `null`                                                         |
| `annotator_count`、`item_count`                                             | 有效標記員數、有效樣本數；「無法計算」時也有，替身是 `null`           |
| `targets[]`                                                                 | 各標籤或各維度；其他算法是空陣列                                      |
| `targets[].path` 或 `targets[].dimension`                                   | 恰好一個。`path` 和作答一樣存節點識別，要顯示名稱時由凍結的設定換回來 |
| `targets[].status`                                                          | `computed`、`uncomputable`、`excluded`（稀有標籤）                    |
| `targets[].value`、`targets[].uncomputable_reason`                          | 同上層的規則；`excluded` 的原因是 `rare_label`                        |
| `targets[].positive_count`                                                  | 只有標籤有：正例次數                                                  |

使用者取的名稱只放在值裡，不當鍵。字典要拿掉 `small_sample`（由 `annotator_count` 少於 5 得出）與 `method_note`（由顯示的那一邊依規格寫）。

## 給使用者的介面說明

本次無共用元件異動。

## 權限檢查點

- **沒有新的權限**：概覽只給專案負責人與審核員，重試只給專案負責人，檢查點不變
- **不給任何角色**：原因代碼、`targets`、人數、算法識別、失敗代碼。概覽的回應是明確列欄位的 schema，第 2 版多的鍵不會跟著出去；以測試守住
- **標記員**：到得了的端點都不讀 `task_trial_iaa_result`
- **測試集答案**（Hard Rule 6）：計算只讀標記員自己提交的作答、凍結的設定、排除紀錄與公開原文的長度。結果不含樣本識別。失敗代碼與 log 不含作答、標籤、數值或成員
- **沒有指標卻存著值**的舊結果（替身寫過的自由文字）：`round_agreement` 已依發布時記下的指標判斷為「不適用」，不必改，補一個測試

## 風險

| 風險                                      | 影響                                             | 處理                                           |
| :---------------------------------------- | :----------------------------------------------- | :--------------------------------------------- |
| uα 的主公式沒有對照論文本文               | 序列標註的數值；沒有門檻，不影響達標             | 上面寫明證實到哪裡；拿到論文再補對             |
| 多段原文合併是本專案的延伸                | 標記員數不同時沒有發表的公式可對照               | 告知維護者                                     |
| 最大的回合在忙碌的機器上會逾時            | 回合一直算失敗，只能退回草稿                     | 實作後用真的資料表重量；超過時把上限提給維護者 |
| 人數很多又有很多標籤的回合超過 750,000 格 | 回合算失敗，重試也一樣，只能退回草稿             | 上限遠大於常見的人數；要更大時改存法           |
| 全部同意的小回合是「無法計算」            | 概覽寫「無法判定」而不是「已通過」；不擋流程     | 待決 2 已定案                                  |
| 重新排入期間回合是待算                    | 那個任務暫時不能開始正式標記；只有 Lite 層會遇到 | 待決 12 已定案                                 |
