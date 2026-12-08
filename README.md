# Project Graph

這是一個 AI agent 的專案流程框架：把一個專案拆成多個 headless AI 對話，透過檔案交接，形成一張可視化、可介入的流程圖。

> 狀態：概念規格 v0.8；`pgraph` CLI v0.6（install、doctor、uninstall、view、approve、next、用量稽核與 lite 協定 0.3）試跑中

---

## 1. 設計原則

- **一個對話只做一件事**：每個對話只拿完成自己工作所需的 context，讓對話保持精簡、成果可以驗證。
- **檔案是唯一的資料來源**：對話之間不共享記憶，所有交接、狀態和決策都寫在 `.projectgraph/` 下的純文字檔。
- **每次喚醒都重新執行**：上層對話（管理、階段）每次被喚醒都是新的 headless 執行，從檔案讀回狀態，不依賴 session resume。這樣可以混用不同的引擎，也不會讓 context 越積越長。
- **逐步展開**：目標專案一開始可以是空目錄，或只有一份 `README.md`。所有資產都在流程推進時才產生，包括規格、階段、任務、驗收條件和工作目錄。
- **工作隔離**：會修改產出物的任務，一律在各自的 git worktree 和 branch 中執行，驗收通過後才合併。
- **Owner 一定在關鍵點介入**：失敗、提問、規格變更、階段合併的決定權都在 Owner 手上。
- **可追溯**：每個節點都註明它實現了哪些規格條目，規格一變動，就能算出哪些節點受到影響。
- **定期檢查**：每個階段結束時做版本查核（產出是否符合目前的規格）和流程稽核（流程是否開始發散），不等問題累積。
- **滾動式規劃（Rolling Wave Planning）**：近的部分詳細規劃，遠的部分先粗估；驗收條件隨著進度逐層展開。

---

## 2. 框架與目標專案

Project Graph 分成兩個部分：

| 部分 | 位置 | 內容 |
|---|---|---|
| **框架** | 本儲存庫 | 協定、模板、初始化說明、視覺化工具；不包含任何特定專案的內容 |
| **目標專案** | 任意目錄 | 實際進行的專案；初始化後多出 `.projectgraph/`，其餘內容由流程逐步產生 |

### 框架儲存庫結構（規劃）

```
ProjectGraph/
├── README.md             # 本文件
├── package.json          # pgraph CLI（Node.js）
├── bin/
│   └── pgraph.js         # 指令進入點：install、doctor、view、uninstall
├── src/                  # CLI 實作；解析節點檔案的程式與 viewer 共用
├── templates/
│   ├── PROTOCOL.md       # 所有節點共同遵守的規則
│   ├── INIT.md           # INIT 節點的 Brief 模板
│   ├── config.yaml
│   ├── brief.md
│   ├── report.md
│   ├── questions.md
│   └── decision.md
└── viewer/               # 視覺化工具
```

---

## 3. 角色與名詞

| 名詞 | 說明 |
|---|---|
| **Owner（負責人）** | 專案的人類負責人。啟動每個執行、回答提問、處理失敗、核准合併與規格變更。 |
| **節點（Node）** | 圖上的一個單位，對應一個對話（可能執行多次）。 |
| **引擎（Engine）** | 執行節點的 headless CLI：Claude Code（`claude -p`）或 Codex CLI（`codex exec`）。 |
| **Brief** | 上層交給下層的指令文件（往下交辦）。 |
| **Report** | 下層回報給上層的結果文件（往上回報）。 |
| **喚醒（Wake）** | 下層完成後，重新執行上層節點，讓它讀取回報並決定下一步。 |
| **狀態庫** | `.projectgraph/`，存放所有流程狀態。 |
| **工作庫** | 目標專案本身的 git repo，存放產出物。 |

---

## 4. 對話類型

| 類型 | ID | 職責 | 產出 |
|---|---|---|---|
| **初始化** | `INIT` | 在 `pgraph install` 之後執行：把既有的 README 轉成 DESIGN 的初始 Brief；既有專案則先盤點現況 | DESIGN 的 Brief |
| **設計對話** | `DESIGN` | 透過 `questions.md` 與 Owner 多輪討論，蒐集資料，定義專案規格與專案層級的驗收條件；粗略列出階段；規格經 Owner 核准後 commit 到工作庫 | `SPECS.md`（工作庫根目錄）、MANAGE 的 Brief |
| **管理對話** | `MANAGE` | 讀取規格，制定各階段的目標與交付；**只把下一個階段展開到可驗收的程度**；檢查階段成果，經 Owner 核准後合併，並推進下一個階段 | Phase 的 Brief、`roadmap.md` |
| **階段對話** | `P1`, `P2`… | 根據階段 Brief 拆解任務、撰寫任務 Brief（含驗收條件）；檢查任務成果，合併任務 branch，推進下一個任務；最後做階段驗收 | Task 與 Review 的 Brief、階段 Report |
| **任務對話** | `P1.T1`… | 在自己的 worktree 中執行一項可以驗證結果的實作或測試 | Report，狀態為 `OK` / `FAIL` / `BLOCKED` |
| **覆核對話** | `P1.T1.R1`… | 以唯讀方式獨立覆核任務成果；**只看 Brief、Report 和產出物，不看任務對話過程**；結果直接回到階段對話 | Report，狀態為 `OK` / `FAIL` |

### 驗收條件的展開（滾動式）

| 層級 | 由誰定義 | 詳細程度 |
|---|---|---|
| 專案 | DESIGN | 專案目標、成功標準、限制 |
| 階段 | MANAGE（在啟動該階段時） | 階段交付物與完成條件 |
| 任務 | 階段對話（在撰寫任務 Brief 時） | 可直接驗證：測試指令、checklist、可檢查的產出物 |

專案類型不受限：軟體專案的驗收條件可以是測試指令；文件或研究專案可以是 checklist、字數或結構要求、引用來源檢查，或交由覆核對話判斷。

---

## 5. 逐步展開的生命週期

```
空目錄 / 只有 README.md / 既有專案
  │  pgraph install（腳本）
  ▼
.projectgraph/ 骨架
  │  INIT（agent）
  ▼
DESIGN Brief
  │  DESIGN ⇄ Owner（questions.md 多輪問答）
  ▼
SPECS.md v1（Owner 核准後 commit 到工作庫）+ MANAGE Brief
  │  MANAGE
  ▼
roadmap.md（P1 詳細，P2 之後粗略）+ P1 Brief + branch pg/P1
  │  P1
  ▼
plan.md + 近期任務的 Brief + 各任務的 worktree
  │  P1.T1 … P1.Tn → 覆核 → 合併到 pg/P1
  ▼
P1 階段驗收 → Owner 核准 → 合併到 main → MANAGE 展開 P2 …
```

| 資產 | 何時產生 | 由誰產生 |
|---|---|---|
| `.projectgraph/`、`config.yaml`、`PROTOCOL.md` | 安裝 | `pgraph install` |
| git repo 與初始 commit | 安裝（目錄還不是 git repo 時） | `pgraph install` |
| DESIGN Brief | 初始化 | INIT |
| `SPECS.md`（工作庫根目錄，受專案的 git 管理） | 設計完成、Owner 核准後 | DESIGN |
| `roadmap.md`、Phase Brief | 每個階段開始前 | MANAGE |
| `plan.md`、Task Brief | 每個任務即將執行前 | 階段對話 |
| worktree、task branch | 任務啟動時 | 階段對話 |
| Review Brief | 任務 OK 且需要覆核時 | 階段對話 |
| 實際產出物 | 任務執行中 | 任務對話 |

### 安裝（pgraph install）與初始化（INIT）

把框架裝進目標專案分成兩步：機械性的工作交給腳本，需要理解內容的工作交給 agent。

| 步驟 | 執行者 | 內容 | 理由 |
|---|---|---|---|
| **安裝** | `pgraph install`（Node.js 腳本） | 環境檢查、準備 git、建立狀態庫、複製模板、設定排除 | 每次結果一樣、可以重複執行、不花 token |
| **初始化** | INIT 節點（agent） | 讀 README 寫 DESIGN Brief；既有專案則先盤點現況（第 14.3 節） | 需要理解內容 |

```bash
cd <目標專案目錄>
pgraph install --profile lite --engine claude    # 最後印出 NEXT：執行 INIT
```

#### pgraph install 的步驟

1. **環境檢查**（也可以用 `pgraph doctor` 單獨執行）：Node.js 與 git 版本、`claude` 或 `codex` 是否已經安裝並登入、git 的 `user.name` 與 `user.email`、Windows 的長路徑設定。
2. **判斷情境**：依下表處理目錄目前的狀態。
3. **準備 git**：依情境執行 `git init`、建立初始 commit，並記錄基準 commit。
4. **建立狀態庫**：建立 `.projectgraph/` 並另外 `git init`（見 6.5）；從框架複製 `PROTOCOL.md` 和模板；產生 `config.yaml`，記錄框架的路徑與版本。
5. **設定排除**：在工作庫的 `.gitignore` 加入 `.projectgraph/`，並單獨建立一個 commit（`chore: ignore .projectgraph`）。這樣工作目錄保持乾淨，之後的合併不會因為這個未 commit 的變更而失敗。
6. **記錄清單**：把這次安裝做的每一項變更寫入 `.projectgraph/install.json`，供 `pgraph uninstall` 還原。
7. **輸出 NEXT**：執行 INIT 節點。

| 目錄狀態 | 處理方式 |
|---|---|
| 空目錄 | `git init`，建立空 commit（worktree 需要至少一個 commit） |
| 有檔案（例如 README），但沒有 git | `git init`，**詢問**是否把既有檔案 commit 成初始版本（預設是）；沒有 commit 的檔案不會出現在 worktree 中 |
| 有 git，但還沒有任何 commit | 建立空 commit |
| 有 git，工作目錄是乾淨的 | 直接安裝 |
| 有 git，但有未 commit 的變更 | **停止**，請先 commit 或 stash。worktree 是從 commit 分出來的，看不到未 commit 的內容 |
| detached HEAD | 停止，請先切到一個 branch |
| 位於另一個 repo 的子目錄 | 停止並詢問：使用上層的 repo，還是在這裡新建一個 |
| 已經安裝過 | 補上缺少的部分；指定 `--upgrade` 時升級協定檔（第 14.8 節） |

#### 對目標專案的影響

| 項目 | 預設 | 選項 |
|---|---|---|
| `.gitignore` | 加入 `.projectgraph/` 一行，並建立一個 commit | `--exclude=local`：改寫入 `.git/info/exclude`，完全不改動受 git 管理的檔案 |
| `CLAUDE.md`、`AGENTS.md` | **不修改**。NEXT 指令本身已經指向 `PROTOCOL.md`，不需要另外加指向行 | — |
| 其他檔案 | 不修改 | — |

- `pgraph install --dry-run` 只列出會做哪些變更，不實際執行；第一次在真實專案安裝時建議先跑一次。
- `pgraph install` 可以重複執行：已經存在的東西不覆蓋，只補上缺少的部分。

#### INIT 節點

1. 讀取 `config.yaml` 中的 `adoption`（新專案或既有專案）。
2. 新專案：以既有的 README 內容（若有）作為原始構想，撰寫 `nodes/DESIGN/brief.md`。
3. 既有專案：先建立基準線（第 14.3 節），再撰寫 DESIGN Brief。
4. 輸出 NEXT：執行 DESIGN。

---

## 6. 執行模型（Headless）

### 6.1 統一的啟動指令

每個節點都用同一種指令啟動。指令只是一個指標，真正的內容在 Brief 檔案裡：

```bash
# Claude Code
cd "D:/work/demo/.projectgraph/worktrees/P1.T3"; claude -p "Execute Project Graph node P1.T3 per D:/work/demo/.projectgraph/PROTOCOL.md" --permission-mode acceptEdits --add-dir "D:/work/demo/.projectgraph" --allowedTools "Bash(git:*)"

# Codex CLI
cd "D:/work/demo/.projectgraph/worktrees/P1.T3"; codex exec "Execute Project Graph node P1.T3 per D:/work/demo/.projectgraph/PROTOCOL.md" --approve-for-me --add-dir "D:/work/demo/.projectgraph"
```

已在 Claude Code 2.1.339 與 codex-cli 0.167.0 實測（v0.1 試跑）。指令的寫法有幾個限制：

- **用 `;` 串接**：Windows PowerShell 5.1 不支援 `&&`。
- **提示詞緊接在 `claude -p` 之後**：`--add-dir` 與 `--allowedTools` 會把後面所有的值都當成自己的參數。
- **提示詞使用 ASCII**：避免不同 console 編碼造成亂碼；節點撰寫文件與回覆的語言由 `config.yaml` 的 `language` 決定。
- **headless 不能中途詢問權限**：Claude 以 `--allowedTools` 允許 git 與 `commands` 中的指令；Codex 以 `--approve-for-me`（workspace-write 沙箱，需要授權的動作交給 Codex 自動審查）加 `--add-dir` 允許寫入狀態庫；Windows 上單用 `-s workspace-write` 實測無法寫入（Codex 0.167 已沒有 `--full-auto`）。
- 指令很短，可以直接複製貼上，不會遇到跨行或引號跳脫的問題。
- **一律使用狀態庫的絕對路徑**：任務的工作目錄是自己的 worktree，用相對路徑 `.projectgraph/` 找不到狀態庫。
- `PROTOCOL.md` 定義所有節點共同遵守的規則：讀哪些檔、寫哪些檔、怎麼回報、怎麼輸出下一步。
- 各引擎的權限、工作目錄與輸出參數寫在 `config.yaml`，由上層節點組合出完整的 NEXT 指令（含 `cd` 到 worktree）；實際參數以各 CLI 版本為準。

### 6.2 第一版：Owner 手動啟動

```
節點執行結束 → 在 console 最後印出 NEXT 指令（同時寫入該節點的 next.md）
            → Owner 複製到新的 console → 按 ENTER
```

Owner 每次按 ENTER，就是一次確認流程推進的檢查點。格式和流程的驗證與自動版完全相同，之後改成自動模式時只需替換「誰去執行 NEXT」：

```yaml
# config.yaml
mode: manual        # manual：印出指令由 Owner 執行 | auto：由 runner 自動執行
```

#### pgraph next（v0.5）：不用再複製 NEXT

```bash
pgraph next              # 判斷下一步並執行；可以平行的節點同時執行，輸出加上 [節點 ID] 前綴
pgraph next --dry-run    # 只列出會執行的指令
pgraph next --loop       # 持續執行，直到需要 Owner 回答、核准或決定（--max 限制輪數，預設 10）
pgraph run P1.T2         # 直接執行指定的節點
```

判斷順序：

1. 有問題等待回答、失敗等待決定時，列出來（不會替 Owner 回答）。
2. 還沒執行過、可以執行的節點（INIT、DESIGN、任務、覆核）。
3. Owner 已經回答完問題的 `BLOCKED` 節點：重新執行它。
4. 有 Owner 決定、還沒套用的失敗節點：喚醒上層。
5. 都沒有時，依最近完成的節點的 NEXT 中提到的節點 ID（例如任務完成後喚醒階段）。

- **只執行自己組合的指令**：`pgraph next` 從 NEXT 中只取節點 ID，再依 `config.yaml` 組合啟動指令；不執行節點寫在 `next.md` 裡的任意文字。
- **不重複執行**：`events.log` 中最後一筆是 `RUNNING` 的節點視為執行中，不再啟動；確定它已經中斷時加上 `--force`。
- 結束代碼：`0` 完成或沒有待辦、`1` 引擎異常結束、`2` 等待 Owner、`3` 只剩執行中的節點。
- `--loop` 相當於自動模式的雛形：Owner 的檢查點從「每個節點」變成「每個需要 Owner 的地方」。

### 6.3 上層節點的喚醒循環

以階段對話為例，每次被喚醒時都依序執行：

1. 讀取自己的 Brief、`plan.md`，以及所有子節點的 Report、`questions.md` 和 `decision.md`
2. 若有子節點為 `FAIL`，且還沒有對應的 Owner 決定 → **停下來**，NEXT 為「等待 Owner 決定」
3. 套用 Owner 的決定（見第 7 節）
4. 對 `OK` 且需要覆核的任務，建立覆核 Brief
5. 把通過驗收（含覆核）的任務 branch 合併到階段 branch，並移除該任務的 worktree
6. 滾動式規劃：把即將執行的任務從 `PLANNED` 展開為 `READY`（撰寫 Brief 與驗收條件、建立 worktree）
7. 輸出所有依賴已滿足的 `READY` 節點的啟動指令；可以平行執行的節點各一行
8. 所有任務都是 `OK`、`SKIPPED` 或 `CANCELLED` 時，在階段 worktree 進行階段驗收，寫出階段 Report 和 `summary.md`，NEXT 為版本查核 `P1.RA`（第 10.1 節）；查核通過後喚醒 `MANAGE`

任務和覆核節點完成後，NEXT 一律是喚醒它的上層節點；`BLOCKED` 則例外，見第 7 節。

### 6.4 工作隔離：git worktree 與 branch

**原則：會修改產出物的節點，一律在自己的 worktree 中執行。**

| 節點 | 執行位置 | 寫入權限 |
|---|---|---|
| INIT、DESIGN、MANAGE | 工作庫根目錄（main） | 只寫狀態庫；MANAGE 負責把階段 branch 合併到 main |
| 階段 `P1` | 階段 worktree，branch `pg/P1` | 狀態庫，以及把任務 branch 合併到 `pg/P1` |
| 任務 `P1.T3` | 任務 worktree，branch `pg/P1.T3`（從 `pg/P1` 分出） | 自己的 worktree，以及狀態庫中自己的節點目錄 |
| 覆核 `P1.T3.R1` | 任務的 worktree | 唯讀；只寫狀態庫中自己的 Report |

```
main ──────────────────────────────●  （P1 驗收、Owner 核准後合併）
  └─ pg/P1 ────●────────●─────────┘
       ├─ pg/P1.T1 ─┘   │
       └─ pg/P1.T2 ─────┘
```

- **合併時機**：任務通過驗收和覆核後，由階段對話合併到 `pg/P1`；階段驗收與版本查核都通過、Owner 核准後，由 MANAGE 合併到 `main`。
- **重試**：每次嘗試都從階段 branch 的最新狀態開一個新的 branch（`pg/P1.T3-a2`），失敗的 branch 保留到階段結束，作為參考證據。
- **合併衝突**：由階段對話處理。能直接解決就解決；不能解決，就新增一個「解決衝突」任務，或回報 `FAIL` 交給 Owner 決定。
- **平行任務**：階段對話在拆解任務時，應盡量讓平行任務修改不同的檔案，並在 Brief 的「範圍限制」中寫明。
- **非程式專案**：文件或研究專案同樣使用 git，流程完全相同。
- **關閉隔離**：很小的專案可以設 `isolation: none`，所有節點都在 main 執行，但平行執行和失敗回復的保障也會一併失去。

#### worktree 的位置

預設放在 `.projectgraph/worktrees/<節點 ID>/`，因此整個專案仍然只有一個資料夾，管理起來比較單純。位置由 `config.yaml` 的 `worktree_dir` 設定。

worktree 由框架管理，但裡面的內容是目標專案的程式碼或素材（同一個 repo 的另一份 checkout）。放在專案目錄底下時，要注意專案自己的工具會怎麼看待這些檔案：

| 風險 | 例子 | 對策 |
|---|---|---|
| **向下掃描**：在專案根目錄執行的工具，掃到 worktree 裡的檔案 | 測試框架重複執行 worktree 裡的測試；編譯器重複編譯；影片或素材工具掃描到重複的素材 | 目錄以 `.` 開頭，而且已經被 `.gitignore` 排除，很多工具會因此略過；但不是所有工具都會略過（`.gitignore` 只對 git 和遵守它的工具有效）。由 INIT 盤點時檢查專案使用的工具，必要時在工具的設定中排除 `.projectgraph/` |
| **向上查找**：在 worktree 裡執行的工具，往上層目錄找到主專案的檔案 | worktree 沒有安裝相依套件時，Node.js 會往上找到主專案的 `node_modules`，用到錯誤的版本；設定檔逐層往上合併；agent 同時讀到主專案和 worktree 兩份說明檔 | 每個 worktree 建立後一律執行 `setup`（例如 `npm ci`），讓 worktree 有自己的相依套件；`pgraph doctor` 檢查 worktree 是否已經完成 setup |
| **路徑過長** | Windows 上的深層目錄 | `git config core.longpaths true` |

遇到無法排除的衝突時，把 `worktree_dir` 改到專案目錄外面（例如 `../demo.pg-worktrees`），流程不需要其他改變。

### 6.5 狀態庫與寫入範圍

- `.projectgraph/` 不納入工作庫的版本控制，而是**一個獨立的 git repo**。這樣每個 worktree 裡都不會有一份過期的狀態副本，所有節點都透過同一個絕對路徑讀寫同一份狀態。
- 任務的工作目錄是 worktree，狀態庫在它的範圍之外。headless 引擎需要額外授權寫入狀態庫（例如 `--add-dir <狀態庫路徑>`），由 `config.yaml` 統一設定。
- 每次執行**只能寫入自己的節點目錄**，以及建立直屬子節點的 Brief。
- `events.log` 只能附加，不能修改。
- 狀態庫的 commit 只由上層節點在喚醒時進行，避免平行任務同時 commit 而發生衝突。
- 不存在由多個執行共同寫入的全域狀態檔；整張圖的狀態由視覺化工具掃描節點目錄後組合出來。

---

## 7. 編號與狀態

### 7.1 編號規則

```
INIT
DESIGN
MANAGE
P1                 階段
P1.T3              任務（在所屬 Phase 內遞增）
P1.T3.R1           任務的覆核
P1.T3 #2           任務的第 2 次嘗試（重試不換號；branch 為 pg/P1.T3-a2）
```

- **ID 一旦建立就不再變更**；中途新增的任務直接用下一個號碼（例如 `P1.T7`）。
- **執行順序由 `depends_on` 決定**，不靠編號大小。
- 被取消或略過的 ID 保留在圖上，不重複使用。

### 7.2 狀態模型

| 狀態 | 設定者 | 意義 |
|---|---|---|
| `PLANNED` | 上層 | 已列入計畫，Brief 尚未撰寫（滾動式規劃中較遠的部分） |
| `READY` | 上層 | Brief 已就緒，等待執行 |
| `RUNNING` | 節點本身 | 執行中 |
| `REVIEW` | 上層 | 任務 OK，等待覆核 |
| `OK` | 節點本身或覆核 | 通過驗收 |
| `FAIL` | 節點本身或覆核 | 驗收失敗 |
| `BLOCKED` | 節點本身 | 需要 Owner 回答問題才能繼續（包括 DESIGN 的正常討論） |
| `SKIPPED` / `CANCELLED` | Owner | 略過或取消 |
| `HOLD` | MANAGE | 受到進行中的規格變更（CR）影響，暫停啟動，等待影響分析 |
| `STALE` | MANAGE | 已完成，但所依據的規格條目已經變更，等待處置（見第 9 節） |

```
PLANNED → READY → RUNNING ─┬→ OK ──(需覆核)→ REVIEW ─┬→ OK → 合併
                           ├→ FAIL ──────┐            └→ FAIL ─┐
                           │             └──── Owner 決定 ◄─────┘
                           └→ BLOCKED → Owner 回答 → RUNNING（同一節點重新執行）
```

---

## 8. Owner 介入

### 8.1 提問（BLOCKED）

所有節點都用同一種方式向 Owner 提問，DESIGN 的多輪討論也是：

1. 節點把問題寫進自己目錄下的 `questions.md`，回報 `BLOCKED`，NEXT 是**重新執行自己**。
2. Owner 直接在 `questions.md` 中填寫回答。
3. Owner 執行 NEXT，節點讀取回答後繼續；需要時可以再提出下一輪問題。

```markdown
## Q1（第 1 輪）
目標使用者是內部團隊還是外部客戶？
> A: 內部團隊，約 20 人

## Q2（第 1 輪）
是否需要支援行動裝置？
> A:
```

- 回答欄位留白，代表這一題 Owner 還沒有回答，節點不得自行假設答案。
- 問題應該盡量一次問完，並附上節點建議的預設答案，減少來回的輪數。

#### 8.1.1 核准題與核准紀錄

核准規格、核准合併等會改變主線或規格的問題，標題以 `[核准]` 開頭。核准題**不能只在檔案裡寫「同意」**：任何人或 agent 都能寫進檔案，無法證明是 Owner 本人的決定。

```bash
pgraph approve MANAGE                         # 只有一題待核准時可以省略題號
pgraph approve DESIGN Q1 --comment "A2 改用半形分號"
pgraph approve MANAGE Q1 --reject --comment "先修正 Q2 的問題"
```

- `pgraph approve` 在 `.projectgraph/approvals.log` 附加一行：時間、節點、輪次、題號、`APPROVE` / `REJECT`、核准者（git 的 `user.name` 與 `user.email`）、意見；同時把結果寫回 `> A:`，並 commit 狀態庫（只 commit 這兩個檔案）。
- `pgraph view` 的「Owner 待辦」有相同的核准 / 不核准按鈕。寫入 API 需要頁面內嵌的一次性 token，並檢查 Origin，其他網站無法代為送出。
- 節點只認 `approvals.log` 的紀錄；協定禁止節點寫入這個檔案。
- 限制：核准者取自 git 設定，能證明「經由 Owner 的工具操作」，但不是密碼學簽章。需要更強的保證時，可以改成以 GPG 簽署的 commit（待決定）。

### 8.2 失敗（FAIL）

節點回報 `FAIL` 時，流程在上層停下。Owner 在失敗節點的目錄寫入 `decision.md`，再喚醒上層節點：

```markdown
---
node: P1.T3
action: REVISE
---
登入 API 改用 session 而非 JWT；驗收條件不變。
```

| 動作 | 說明 |
|---|---|
| `RETRY` | 依原 Brief 重新執行（嘗試次數 +1，開新 branch） |
| `REVISE` | 上層依 Owner 的說明修改 Brief 後重新執行（最常用） |
| `SPLIT` | 拆成多個新任務，原任務標為 `CANCELLED` |
| `SKIP` | 略過；上層須說明對後續任務的影響 |
| `REPLAN` | 交回上層重新規劃（任務交回階段，階段交回管理） |
| `SPEC_CHANGE` | 規格本身有問題，交回 `DESIGN` |
| `ABORT` | 終止專案 |

- 每次嘗試的 Report 都保留在 `attempts/` 底下，重試時一併提供給新的執行參考。
- 每個決定都記錄到 `events.log`。
- 可以選擇性設定自動重試次數，預設為 0，也就是一律交由 Owner 決定：`auto_retry: 0`

### 8.3 規格問題

任何節點在執行中發現規格有誤、矛盾或不足，都不自行猜測，而是：

1. 在 Report 的「規格問題」區段寫明問題與涉及的規格條目，回報 `BLOCKED`（`blocked_by: spec`）
2. 上層節點把它整理成一份變更請求（CR），NEXT 為喚醒 `DESIGN`

後續的處理流程見第 9 節。

---

## 9. 規格追溯與變更

### 9.0 規格文件：SPECS.md

**每個專案都有一份 `SPECS.md`，放在工作庫根目錄，作為規格的總表。**

| 放在哪裡 | 內容 | 理由 |
|---|---|---|
| 工作庫（專案的 git） | `SPECS.md`：規格總表 | 規格是專案的資產：跟著程式碼一起保存、一起分享；協作者 clone 下來就看得到；解除安裝 Project Graph 之後仍然留在專案中 |
| 狀態庫（`.projectgraph/`） | 問答、Brief、Report、決定、事件紀錄、規格草稿 | 這些是流程紀錄，不是專案的產出 |

- **結構**：版本與狀態、摘要（一頁以內）、目標與成功標準、範圍之外、限制、**需求總表**、需求內容（每項一節，附可以驗證的驗收條件）、假設與待確認、變更紀錄。模板見 `templates/SPECS.md`。
- **核准後才 commit**：DESIGN 先在狀態庫寫草稿，Owner 未逐字指定、由 DESIGN 補上的細節集中列在「假設與待確認」；Owner 逐項確認並核准後，DESIGN 才把 `SPECS.md` commit 到主線（只 commit 這個檔案）。這是除了階段合併之外，唯一可以直接 commit 到主線的動作。
- **擷取，不讀全文**：規格會越寫越大，但每個節點只需要其中一小部分。

| 節點 | 讀取 `SPECS.md` 的哪些部分 |
|---|---|
| DESIGN | 全文（負責維護） |
| MANAGE | 摘要、需求總表；規劃某個階段時，再讀該階段涵蓋的需求 |
| 階段 | 摘要，以及本階段涵蓋的需求內容 |
| 任務、覆核 | **只讀 Brief**。撰寫 Brief 的節點把摘要中相關的部分，以及 `covers` 中每項需求的整節原文擷取到 Brief，並註明規格版本 |

- 擷取時照抄原文，不改寫需求內容；任務需要 Brief 以外的規格時，以 `blocked_by: spec` 回報，由上層補充 Brief，而不是自己去讀全文。
- 規模大的專案，可以把需求內容拆成 `specs/<主題>.md`；`SPECS.md` 保留摘要與總表，作為索引。

### 9.1 追溯：規格條目編號

`SPECS.md` 中每一項需求都有固定的編號與版本（位置與結構見 9.0）：

```markdown
### REQ-03 假別與剩餘天數計算  (v1.1)
- 特休、病假、事假三種假別
- 最小單位為半天          ← v1.1 新增（CR-001）
**驗收**：給定到職日與請假紀錄，剩餘天數計算正確
```

- 編號一旦建立就不再變更；刪除的條目標示為 `REMOVED`，不重複使用編號。
- 每份 Brief 用 `covers` 註明它實現的條目，例如 `covers: [REQ-03]`；階段的 `covers` 是所有子任務的聯集。
- 有了 `covers` 和 `depends_on`，「規格條目 → 節點」的對應就可以自動算出來，視覺化工具據此畫出追溯矩陣和變更影響範圍。

### 9.2 變更請求（Change Request）

規格的任何變更，不論是節點回報的問題，還是 Owner 主動修正，都以一份 CR 進行：

```markdown
<!-- .projectgraph/changes/CR-001.md -->
---
id: CR-001
origin: P2.T3              # 由誰提出：節點 ID 或 owner
type: change               # clarify | change | remove
reqs: [REQ-03]
status: OPEN               # OPEN → DESIGNED → ANALYZED → APPROVED → APPLIED
---
半天假應如何計算？規格只定義以「天」為單位。
```

| 類型 | 意義 | 處理路徑 |
|---|---|---|
| `clarify` | 釐清用詞，不影響驗收條件 | 快速路徑：DESIGN 更新文字，規格升 patch 版（1.1 → 1.1.1）；已完成的節點不受影響，只有尚未執行的 Brief 會更新 |
| `change` | 修改或新增需求 | 完整路徑（9.3） |
| `remove` | 刪除需求 | 完整路徑；未合併的相關任務取消，已合併的產出新增移除任務 |

### 9.3 完整路徑

```
發現問題 ─► CR OPEN ─► 凍結 ─► DESIGN 修訂規格 ─► MANAGE 影響分析 ─► Owner 核准 ─► 套用與解凍
```

1. **建立 CR**：由回報問題節點的上層，或由 Owner 建立。
2. **凍結**：MANAGE 將 `covers` 與 CR 有交集的節點，以及依賴它們的下游節點，標為 `HOLD`，不再啟動。**不受影響的節點照常進行**；已經在執行的節點跑完，但結果暫不合併。
3. **DESIGN 修訂規格**：走 `questions.md` 問答流程，產出新版 `SPECS.md`（經 Owner 核准後 commit）和變更紀錄（哪些條目新增、修改、刪除）。
4. **MANAGE 影響分析**：產出 `changes/CR-001.impact.md`，依下表為每個節點提出處置建議。
5. **Owner 核准**：可以逐項調整處置方式；核准後 CR 狀態改為 `APPROVED`。
6. **套用**：各階段對話依處置方式修改 Brief、新增任務、取消任務，並解除 `HOLD`。

### 9.4 處置規則

| 節點目前狀態 | 直接受影響（`covers` 有交集） | 間接受影響（依賴直接受影響的節點） |
|---|---|---|
| `PLANNED` | `REPLAN`：展開時依照新規格 | 不需處理 |
| `READY` | `REVISE`：修改 Brief 與驗收條件 | `WAIT`：等上游完成 |
| `RUNNING` | 跑完後 `REWORK`，產出不合併 | `WAIT` |
| `FAIL` / `BLOCKED` | `REVISE` 後重新執行 | `WAIT` |
| `OK`，尚未合併到 main | `REWORK`：在原任務上新開一次嘗試 | `REVERIFY`：重新跑驗收與覆核 |
| `OK`，已合併到 main | `FIX`：**不改寫歷史**，新增修正任務（`fixes: CR-001`、`supersedes: P1.T2`） | `REVERIFY` |
| 只涵蓋被刪除條目的節點 | 未合併的 `CANCEL`；已合併的新增移除任務 | `REVERIFY` |

- 已完成階段的修正任務，由 MANAGE 決定放進目前的階段，或另外開一個修正階段。
- 覆核節點跟隨它的任務：任務需要 `REWORK` 或 `REVERIFY` 時，覆核也要重做。
- 每份 Brief 都記錄 `spec_version`，規格升版後，所依據版本較舊的節點會自動標示出來。
- CR 進行中，不受影響的節點照常推進；影響分析若有遺漏，由版本查核（第 10.1 節）補抓。

### 9.5 外部需求（Ticket）

來自外部的需求、問題回報和使用者回饋，一律先建立成 Ticket，不直接修改規格或任務：

```markdown
<!-- .projectgraph/inbox/TICKET-003.md -->
---
id: TICKET-003
source: github#42          # 或 email、會議、owner
requester: 客服團隊
received: 2026-12-07
urgency: normal            # normal | urgent
status: NEW                # NEW → TRIAGED → CLOSED
triage:                    # CR | BUG | BACKLOG | REJECT | DUP
---
希望主管可以一次核准多筆請假。
```

Ticket 由 DESIGN 分流（triage），再由 Owner 確認分類：

| 分類 | 判斷 | 去向 |
|---|---|---|
| `CR` | 需要修改規格 | 建立 CR（`origin: TICKET-003`），走第 9.3 節的流程 |
| `BUG` | 規格正確，但實作不符 | 不改規格；交給 MANAGE，在目前或下一個階段新增修正任務 |
| `BACKLOG` | 合理，但不在目前範圍 | 記錄在 `backlog.md`，MANAGE 規劃後續階段時納入考慮 |
| `REJECT` | 不採納 | 記錄理由後關閉 |
| `DUP` | 與既有的 Ticket 或 CR 重複 | 連結後關閉 |

- **Ticket 和 CR 的差別**：Ticket 是外部提出、尚未確認的輸入；CR 是經過分流、確認要做的規格變更。外部需求先經過分流，就不會直接打斷進行中的流程。
- 分流可以批次進行：DESIGN 一次處理 `inbox/` 中所有 `NEW` 的 Ticket。
- **緊急問題**：標為 `urgent`、分類為 `BUG` 的 Ticket 走緊急修正。MANAGE 從 main 開出 `hotfix/TICKET-003` branch，修正並覆核後，經 Owner 關卡合併回 main。
- 之後可以從 GitHub Issues 或 Jira 匯入，`source` 欄位記錄原始連結。

---

## 10. 查核與稽核

定期檢查分成兩種，一種看產出，一種看流程：

| | 版本查核（Release Audit） | 流程稽核（Process Audit） |
|---|---|---|
| 檢查的問題 | 產出物是否仍然符合**目前版本**的規格？ | 流程是否還有效率、是否開始發散？ |
| 執行者 | 獨立的查核節點，唯讀；建議使用和任務不同的引擎 | MANAGE，以稽核模式執行 |
| 時機 | 每個階段合併到 main 之前、每份 CR 套用之後、對外發布之前 | 每個階段結束時、每執行 N 個任務（預設 10）、指標超過門檻時 |
| ID | `P1.RA`、`CR-001.RA`、`RA-3`（全面查核） | `AUD-1`、`AUD-2`… |
| 產出 | 查核 Report：`OK` / `FAIL` 與缺口清單 | 稽核 Report：指標、發現與建議動作 |

### 10.1 版本查核

版本查核是「CR 進行中，不受影響的節點照常推進」的安全網：影響分析就算漏掉某個節點，也會在這裡被抓出來。

查核項目：

1. **規格覆蓋**：目前規格的每個條目，都至少有一個 `OK` 的節點涵蓋，而且該節點的 `spec_version` 不比條目的版本舊。
2. **重跑驗收**：在要合併的 branch 上，重新執行**所有**已涵蓋條目的驗收條件，不只是這個階段的。
3. **CR 結案**：所有已核准的 CR，影響分析中的每一項處置都已完成。
4. **無對應的產出**：找出沒有對應任何規格條目的變更，這可能是範圍蔓延。
5. **未決事項**：沒有遺留的 `BLOCKED` 節點、未回答的提問，或還沒分流的 Ticket。

- 查核 `FAIL` 時，缺口會轉成修正任務或 CR；修正後再查核一次，通過後才能經 Owner 關卡合併到 main。
- **全面查核**（full release）是在 main 上對整份規格執行一次，用在對外發布之前，或作為定期的總檢查。

### 10.2 流程稽核

專案到了後期容易發散：任務越拆越多、重試越來越頻繁、上層節點每次喚醒要讀的東西越來越多。流程稽核用數據檢查這些現象。

**數據來源**（v0.6 已實作）：`pgraph next` / `pgraph run` 每執行一個節點，就從引擎的輸出取得用量，附加到 `.projectgraph/usage.log`。數字由 pgraph 取得，不由節點自己填寫：

```
@1796713100 P1 engine=codex attempt=1 tokens=31345 duration_s=69 exit=0 source=pgraph
@1796713500 P1.T2 engine=claude attempt=1 tokens=29099 input=13860 output=4 cached=15235 cost_usd=0.114 duration_s=41 exit=0 source=pgraph
```

| 引擎 | 取得方式 | 可以取得 |
|---|---|---|
| Claude | pgraph 加上 `--output-format json`，結束後印出回覆文字 | 輸入、輸出、快取 token 與費用 |
| Codex | 結束時印出的 `tokens used` | token 總數（以 ChatGPT 帳號登入時沒有費用） |

- **預算**：`config.yaml` 的 `budget`（`per_phase_tokens`、`per_phase_usd`、`total_tokens`、`total_usd`，皆為選用）。超過時 `pgraph next` 不再啟動該階段（或整個專案）的節點，列為等待 Owner。
- **檢視**：`pgraph view` 的「用量」依專案、引擎、階段、節點加總，執行多次的節點會標示出來；節點詳情也顯示該節點的用量。網址加上 `#usage` 可以直接開啟。
- 手動複製 NEXT 執行的節點不會被記錄；需要稽核時一律用 `pgraph next` 或 `pgraph run`。

**稽核指標**（門檻為預設值，可以在 `config.yaml` 調整）：

| 面向 | 指標 | 發散的訊號 |
|---|---|---|
| 上下文 | Brief 長度、每次執行的輸入 token | Brief 超過 2,000 字；單次輸入超過模型上限的 50% |
| 上下文 | 上層節點每次喚醒要讀的檔案量 | 每個階段都持續增加 |
| 進度 | 階段內的任務數，與階段開始時的規劃相比 | 增加超過 50%（範圍蔓延） |
| 進度 | 重試率、平均嘗試次數 | 同一個任務失敗 2 次以上；階段的重試率超過 30% |
| 進度 | 卡住的時間 | `BLOCKED` 或等待決定的節點超過 3 天 |
| 方向 | 沒有對應規格條目的任務 | 每一個都必須說明理由 |
| 方向 | 每個階段的 CR 與 Ticket 數量 | 持續增加（規格不穩定） |
| 成本 | 每個完成條目的累計成本 | 明顯高於之前的階段 |

**建議動作**（Owner 核准後才執行）：

- **重新設定基準**：更新 roadmap，合併或取消零碎的任務，重新排序剩下的工作
- **壓縮上下文**：重寫規格摘要；把已完成的階段收斂成摘要，之後只讀摘要
- **收緊 Brief**：拆開過大的任務，縮小範圍限制
- **回到 DESIGN**：規格不穩定時，先停下來把規格整理好
- **更換引擎或模型**：重試率高的任務類型改用其他引擎

### 10.3 上下文的常態管理

這些規則平常就要遵守，不必等到稽核：

- 每個階段結束時，階段對話寫一份 `summary.md`，記錄決策、產出和遺留事項，長度不超過一頁。之後 MANAGE 只讀這份摘要，不再讀已完成階段的細節。
- `SPECS.md` 的「摘要」一節不超過一頁。Brief 只擷取摘要和 `covers` 中的需求原文，不引用整份規格（見 9.0）。
- 重試時只提供最近一次的失敗原因，不提供所有歷史嘗試。

---

## 11. 流程的分類與組裝

### 11.1 節點分類

| 類別 | 節點 | 會修改產出物嗎？ | 說明 |
|---|---|---|---|
| 控制 | INIT、DESIGN、MANAGE、Phase | 否 | 規劃、交辦、檢查、推進 |
| 工作 | Task | 是 | 實作、撰寫、測試 |
| 探勘 | Spike | 否 | 為了解決不確定性所做的研究或實驗；產出是給 DESIGN 或 Phase 的答案，可能引發 CR |
| 整合 | Integration | 是 | 合併多個任務的成果並做整體驗證，通常位於階段的最後 |
| 檢查 | Review | 否（唯讀） | 獨立覆核 |
| 查核 | Release Audit、Process Audit | 否（唯讀） | 定期檢查產出與流程（第 10 節） |
| 關卡 | Gate | 否 | 必須由 Owner 核准才能繼續（例如合併到 main、對外發布） |
| 變更 | CR | 否 | 規格變更的流程物件 |

Spike、Integration、Gate 都是 Task 的變體，在 Brief 中以 `kind` 標示，例如 `kind: spike`。

### 11.2 組裝模式

階段對話拆解任務時，不從零開始，而是組合以下常用模式，並在 `plan.md` 中註明使用的模式：

| 模式 | 形狀 | 適用情境 |
|---|---|---|
| 串行 Sequence | A → B → C | 步驟之間有明確的依賴 |
| 平行展開與匯合 Fan-out / Fan-in | A → {B, C, D} → E | 可以拆成互不干擾的部分，最後整合 |
| 任務加覆核 Task + Review | T → R | 重要或風險較高的產出 |
| 探勘 Spike-first | S → (回饋 DESIGN) → T | 需求或技術還不確定；滾動式規劃的前哨 |
| 整合驗收 Integration | {全部任務} → I | 階段收尾 |
| Owner 關卡 Gate | … → G → … | 不可逆的動作之前 |
| 修正迴圈 Fix loop | T ✗ → REVISE → T #2 | 內建於失敗流程（第 8.2 節） |

### 11.3 階段樣板

常見的階段可以由模式組合成樣板，讓 MANAGE 展開階段時直接選用：

| 樣板 | 組成 | 用途 |
|---|---|---|
| 探索型 | 多個平行 Spike → Gate | 專案初期；釐清需求與技術選擇 |
| 建構型 | Fan-out（Task + Review）→ Integration | 主要的實作階段 |
| 收斂型 | Integration → Review → Gate | 發布前的驗收與收尾 |

---

## 12. 檔案格式

### 目標專案的目錄結構（完整展開後）

```
<目標專案>/                 # 工作庫（git）
├── README.md
├── .gitignore              # pgraph install 加入一行 .projectgraph/
├── SPECS.md                # 規格總表（屬於專案；DESIGN 維護，Owner 核准後 commit）
├── ...                     # 產出物（由任務逐步產生）
└── .projectgraph/          # 狀態庫（獨立 git）
    ├── .gitignore          # 包含 worktrees/
    ├── install.json        # 安裝時做的變更，供 pgraph uninstall 還原
    ├── config.yaml
    ├── PROTOCOL.md
    ├── backlog.md          # 分流為 BACKLOG 的需求
    ├── inbox/              # 外部需求（Ticket）
    │   └── TICKET-003.md
    ├── audits/             # 流程稽核與全面查核
    │   ├── AUD-1.md
    │   └── RA-3.md
    ├── events.log
    ├── changes/            # 變更請求與影響分析
    │   ├── CR-001.md
    │   └── CR-001.impact.md
    ├── worktrees/          # 各節點的 git worktree
    │   ├── P1/
    │   └── P1.T3/
    └── nodes/
        ├── INIT/
        ├── DESIGN/
        │   ├── brief.md
        │   ├── questions.md
        │   └── report.md
        ├── MANAGE/
        │   ├── brief.md
        │   └── roadmap.md
        └── P1/
            ├── brief.md
            ├── plan.md     # 任務清單、依賴、使用的組裝模式（滾動更新）
            ├── report.md
            ├── summary.md  # 階段結束時的一頁摘要
            ├── RA/         # 階段的版本查核
            └── T3/
                ├── brief.md
                ├── report.md
                ├── next.md
                ├── questions.md
                ├── decision.md
                ├── attempts/1/report.md
                └── R1/
                    ├── brief.md
                    └── report.md
```

### config.yaml

```yaml
mode: manual             # manual | auto
isolation: worktree      # worktree | none
auto_retry: 0
state_dir: .projectgraph
worktree_dir: .projectgraph/worktrees   # 遇到工具衝突時可改到專案外，例如 ../demo.pg-worktrees
engines:                 # {add_dir} 由上層節點填入狀態庫的絕對路徑
  claude: 'claude -p "{prompt}" --permission-mode acceptEdits --add-dir "{state}" --allowedTools "Bash(git:*)"'
  codex:  'codex exec "{prompt}" --approve-for-me --add-dir "{state}"'
defaults:                # 各類節點預設使用的引擎，可在 Brief 中覆寫
  design: claude
  manage: claude
  phase:  claude
  task:   codex
  review: claude         # 建議覆核使用和任務不同的引擎，增加獨立性
  audit:  claude
audit:
  release: [phase_end, cr_applied]   # 版本查核的時機
  process_every_tasks: 10            # 每執行 N 個任務做一次流程稽核
  thresholds:
    brief_chars: 2000
    scope_growth: 0.5
    retry_rate: 0.3
    blocked_days: 3
```

### Brief

```markdown
---
id: P1.T3
parent: P1
kind: task               # task | spike | integration | gate
spec_version: 1.0
covers: [REQ-02]
engine: codex
depends_on: [P1.T1]
review: true
branch: pg/P1.T3
base: pg/P1
---
## 目標
實作主管審核 API

## 背景
（只摘錄這個任務需要的規格內容）

## 輸入
- P1.T1 的產出：src/db/schema.ts

## 驗收條件
- [ ] `npm test -- approval` 全部通過
- [ ] 不修改 schema

## 範圍限制
- 只能修改 src/approval/
```

### Report

```markdown
---
id: P1.T3
status: OK            # OK | FAIL | BLOCKED
blocked_by:           # BLOCKED 時填寫：owner | spec | dependency
attempt: 1
engine: codex
branch: pg/P1.T3
commit: a1b2c3d
usage: { input_tokens: 48210, output_tokens: 6120, turns: 23, duration_s: 412, cost_usd: 0.84 }
---
## 產出
- src/approval/review.ts

## 驗收結果
- [x] `npm test -- approval`：9 passed

## 偏離與風險
（無）

## 規格問題
（發現規格有誤或不足時填寫，註明涉及的條目編號）

## 失敗原因
（FAIL 時填寫；BLOCKED 時問題寫在 questions.md）

## NEXT
cd <專案路徑>/.projectgraph/worktrees/P1 && claude -p "依 <專案路徑>/.projectgraph/PROTOCOL.md 執行節點 P1"
```

### events.log

```
2026-12-04T10:00:00 P1.T3 RUNNING attempt=1 engine=codex
2026-12-04T10:12:31 P1.T3 FAIL    attempt=1
2026-12-04T10:20:05 P1.T3 DECISION REVISE by=owner
2026-12-04T10:45:10 P1.T3 MERGED  into=pg/P1 commit=d4e5f6a
2026-12-05T09:02:11 CR-001 OPEN   origin=P2.T3 reqs=REQ-03
```

---

## 13. 視覺化工具

視覺化工具有兩個用途：**檢視**專案目前的狀態，以及在討論時**模擬**流程的變化。原型見 `viewer/prototype.html`。

### 13.1 pgraph view（v0.3 已實作）

```bash
pgraph view [專案目錄]                 # 啟動本機服務並開啟瀏覽器，每 3 秒自動更新
pgraph view [專案目錄] --export a.html  # 輸出內含資料的單一 HTML 快照，可以直接分享
```

- **只讀取**：掃描 `.projectgraph/` 與工作庫的 `SPECS.md`，不修改任何檔案；服務只綁定 `127.0.0.1`。
- **零相依**：使用 Node 內建的 `http`；頁面不載入外部字型或腳本，不發出任何網路請求。
- **流程圖**：控制節點（INIT → DESIGN → MANAGE）加上每個階段一列；已完成的階段預設收合成進度條，點擊階段名稱展開，任務依 `depends_on` 的深度排列。節點右上角的紅色數字是未回答的問題數。
- **Owner 待辦**：等待回答的問題（檔案路徑與回答後要執行的指令）、等待決定的失敗節點、可以執行的節點；指令都有「複製」按鈕。
- **節點詳情**：Brief、Report、問題、決定、NEXT、計畫、摘要，以分頁切換。
- **規格追溯**：`SPECS.md` 需求總表的每一項由哪些任務實作；沒有任務涵蓋的需求以紅底標示。
- **事件紀錄**：`events.log`，最新的在最上面。
- 網址加上 `?expand=all` 可以展開所有階段。
- **核准**：「Owner 待辦」中的核准題可以直接按「核准 / 不核准」（第 8.1.1 節）；快照（`--export`）只顯示 `pgraph approve` 指令。
- 自動更新時，若使用者正在選取文字或輸入意見，會延後重畫，避免選取與輸入被清除。

第一版只負責檢視；寫入 `decision.md`、回答提問、核准 CR 等操作，之後再加入（需要一個在本機執行、可以寫檔的小程式）。

- **資料來源**：掃描 `.projectgraph/nodes/`、工作庫的 `SPECS.md`、`changes/`、`inbox/`、`audits/` 的 front matter，以及 `events.log`；不需要資料庫或伺服器。
- **輕量化**：單一 HTML 檔，零配置也能顯示。

| 檢視 | 回答的問題 |
|---|---|
| **流程圖** | 現在走到哪裡？哪些節點在等 Owner？下一步可以執行什麼？階段可以收合，只顯示進度摘要；展開後顯示任務、覆核和依賴。 |
| **追溯** | 每個規格條目由哪些節點實現？有沒有條目還沒有任何節點涵蓋？哪些節點依據的是舊版規格？ |
| **變更模擬** | 如果修改或刪除某些條目，哪些節點需要回到 DESIGN、要怎麼處置（第 9.4 節）？在 Owner 核准 CR 之前，就能先看到影響範圍。 |
| **組裝** | 把組裝模式（第 11.2 節）放進某個階段，看看流程會長成什麼樣子；用於討論怎麼拆解階段。 |
| **稽核**（規劃中） | 各階段的稽核指標趨勢：任務數成長、重試率、上下文用量、成本；超過門檻的項目標示出來。 |
| **收件匣**（規劃中） | 尚未分流的 Ticket、進行中的 CR，以及它們的來源與去向。 |

---

## 14. 導入真實專案

前面的章節假設專案從空目錄開始。真實專案通常已經有程式碼、git 歷史、遠端儲存庫、CI 和其他協作者。這一節說明如何把框架導入這類專案，以及如何逐步擴大使用範圍。

### 14.1 前置條件

| 項目 | 說明 |
|---|---|
| git | 需要支援 worktree。Windows 建議設定 `git config core.longpaths true`，因為 worktree 位於 `.projectgraph/worktrees/` 底下，路徑容易過長 |
| 引擎 | Claude Code 或 Codex CLI 已經安裝並登入，可以在目標目錄執行 headless 指令 |
| Node.js | 執行 `pgraph` CLI |
| 框架 | 從 GitHub 安裝（見下方）；`pgraph install` 會記錄它的路徑與版本 |

### 14.1.1 取得框架：從 GitHub 安裝

框架最終發佈在 GitHub，從 GitHub 安裝到本機，再安裝進目標專案：

```bash
# 全域安裝，之後在任何目錄都可以使用 pgraph
npm install -g github:lxnick/ProjectGraph
cd <目標專案目錄>
pgraph install

# 或不全域安裝，直接執行一次
npx github:lxnick/ProjectGraph install
```

- `pgraph` 沒有任何相依套件，也不需要 build 步驟，從 GitHub 安裝時不必編譯。
- 套件包含 `bin/`、`src/`、`templates/`、`viewer/`；協定與模板會在 `pgraph install` 時複製進目標專案，因此目標專案不依賴框架的安裝位置。
- 開發期間也可以從本機路徑執行：`npx <ProjectGraph 路徑> install`（v0.1 試跑時即以此方式驗證）。
| 驗收指令 | 專案的建置、測試、lint 指令可以在命令列執行，不需要人工操作 |

### 14.2 導入情境

| 情境 | 判斷方式 | 導入方式 |
|---|---|---|
| **新專案** | 空目錄，或只有 README | 第 5 節的標準流程 |
| **既有專案** | 已經有程式碼或其他產出物 | 建立基準線，再進入 DESIGN（14.3） |
| **既有專案中的一項工作** | 大型專案中的一個功能、一次改版或一次遷移 | 同上，但規格只涵蓋這項工作（14.3 的範圍界定） |
| **團隊協作的專案** | 有遠端儲存庫、受保護的分支、其他協作者 | 另外調整合併方式與同步方式（14.4） |

`pgraph install` 會自動判斷是新專案還是既有專案，判斷結果寫入 `config.yaml` 的 `adoption` 欄位，Owner 可以修改。

### 14.3 既有專案：建立基準線

導入時最大的問題是：既有的產出物沒有對應任何規格條目。如果不處理，版本查核（第 10.1 節）會把整個既有專案都當成「無對應的產出」。解法是先建立**基準線（Baseline）**：

1. **記錄基準 commit**：`pgraph install` 把導入當下的 commit 寫入 `config.yaml` 的 `baseline.commit`。這個 commit 之前的內容視為既有系統，不列入追溯。
2. **盤點現況**：DESIGN 先啟動唯讀的探勘節點（`DESIGN.S1`、`DESIGN.S2`…），整理以下內容，寫入 `baseline.md`：
   - 專案結構、主要模組與技術選擇
   - 建置、測試、lint 的指令，寫入 `config.yaml` 的 `commands`
   - 既有的程式風格與慣例，例如既有的 `CLAUDE.md`、`AGENTS.md`、CONTRIBUTING
   - **基準狀態**：在基準 commit 上實際執行一次測試，記錄已知會失敗的測試。之後的任務不必為這些失敗負責，但也不能讓失敗數增加
3. **界定範圍**：不需要為整個既有系統反向寫出規格。`SPECS.md` 只包含兩類條目：
   - 這次要做的工作
   - 這次工作會碰到的既有行為，標示 `origin: baseline`，作為迴歸保護
4. 之後的流程與新專案相同。

基準線對查核的影響：

| 查核項目 | 新專案 | 既有專案 |
|---|---|---|
| 無對應的產出 | 檢查全部內容 | 只檢查基準 commit 之後的變更 |
| 重跑驗收 | 所有已涵蓋條目的驗收條件 | 同左，再加上既有的完整測試，作為迴歸測試 |
| 測試失敗 | 任何失敗都不通過 | 失敗數不能超過基準狀態，也不能出現新的失敗 |

### 14.4 團隊協作的專案

| 議題 | 做法 |
|---|---|
| **合併到主線** | 設定 `merge: pr`。MANAGE 在 Gate 時不直接合併，而是建立 Pull Request，由 Owner 和其他協作者在平台上審查；合併後流程才繼續。 |
| **主線名稱** | 以 `base_branch` 設定，例如 `main` 或 `develop`，不寫死 `main`。 |
| **主線上有其他人的變更** | 階段收尾的 Integration 節點，先把 `base_branch` 的最新內容合併到階段 branch，再做驗收，確保 PR 可以直接合併。 |
| **branch 可見性** | `pg/*` branch 預設只存在本機；只有建立 PR 時才推送階段 branch。 |
| **狀態庫** | 預設只在本機。需要備份或讓他人查看時，可以把狀態庫推送到一個私有遠端；或是在每個階段結束時，把階段摘要匯出到工作庫的 `docs/`（規格本身已經在工作庫的 `SPECS.md`）（`publish: docs/projectgraph/`）。 |
| **既有的 Issue** | 以 Ticket 的形式匯入 `inbox/`（第 9.5 節），不直接改規格。 |

### 14.5 執行環境的實務問題

- **相依套件**：新的 worktree 不會帶入未追蹤的檔案，例如 `node_modules`、虛擬環境、建置產物。`config.yaml` 的 `setup` 指令會在每個 worktree 建立後執行，例如 `npm ci`。
- **機密資料**：`.env` 等機密檔案不在 git 中，worktree 裡也不會有。建議任務使用測試用的設定，不使用真實的機密。確實需要時，由 Owner 在 `worktree_copy` 中明確列出要複製的檔案，並且了解這些內容會交給 agent 讀取。
- **允許執行的指令**：headless 模式不能在中途詢問權限，必須事先設定任務可以執行哪些指令（例如測試、建置）。依 `commands` 設定各引擎的允許清單，實際參數需要實測確認。
- **既有的 agent 說明檔**：`pgraph install` 不修改專案中的 `CLAUDE.md` 或 `AGENTS.md`；NEXT 指令本身已經指向 `PROTOCOL.md`。兩者的分工：`PROTOCOL.md` 規定流程，原本的說明檔規定程式風格與專案慣例。
- **成本**：以 `budget` 設定每個階段的費用上限；超過時，上層節點停下來等 Owner 決定。

### 14.6 功能等級（Profile）

整套規格的功能很多，一開始全部啟用，負擔會太重。以 `profile` 選擇啟用的範圍，熟悉之後再升級：

| 功能 | `lite` | `standard` | `full` |
|---|:-:|:-:|:-:|
| DESIGN → MANAGE → Phase → Task、提問、失敗處理 | ● | ● | ● |
| 工作隔離（worktree） | ● | ● | ● |
| 覆核 | 選用 | ● | ● |
| 規格條目編號與 `covers` 追溯 | | ● | ● |
| 變更請求（CR）與影響分析 | 只有 `clarify` | ● | ● |
| 版本查核 | | 階段結束時 | 依 `audit` 設定 |
| 流程稽核 | | | ● |
| Ticket 與緊急修正 | | | ● |

### 14.7 導入步驟

建議分成四個步驟逐步擴大，每一步確認沒問題再進入下一步：

| 步驟 | 範圍 | 設定 | 目的 |
|---|---|---|---|
| **0. 演練** | 一個暫時的練習專案 | `lite`、`manual` | 確認引擎、權限、`--add-dir`、worktree 在本機可以正常運作 |
| **1. 單一功能** | 真實專案中一個範圍明確的功能 | `lite` 或 `standard`、`manual`、`merge: pr` | 確認基準線、驗收指令、合併流程適用於這個專案 |
| **2. 完整專案** | 一整個版本或專案 | `standard`、`manual` | 驗證滾動式規劃、CR、版本查核 |
| **3. 自動化** | 同上 | `full`、`auto` | 減少 Owner 手動執行，只在提問、失敗和 Gate 時介入 |

### 14.8 框架升級與撤出

- **版本**：`pgraph install` 把框架版本寫入 `config.yaml` 的 `framework.version`，`PROTOCOL.md` 等檔案是複製進專案的，所以框架本身更新時，不會影響進行中的專案。
- **升級**：在框架目錄更新後，執行 `pgraph install --upgrade`。為了避免同一個階段混用兩套規則，升級只在階段之間（Gate 時）進行。
- **撤出**：執行 `pgraph uninstall`，依照 `install.json` 還原：移除所有 worktree；刪除已經合併的 `pg/*` branch（尚未合併的會先警告）；移除 `.gitignore` 中的 `.projectgraph/`，並建立一個 commit；最後把 `.projectgraph/` 封存成壓縮檔，作為專案紀錄。工作庫中只會留下已經合併的一般 commit。

### 14.9 導入相關的設定

```yaml
# config.yaml（導入相關欄位）
framework:
  path: C:/Project/ProjectGraph
  version: 0.5
profile: lite              # lite | standard | full
adoption: brownfield       # greenfield | brownfield
base_branch: main
merge: pr                  # direct | pr
baseline:
  commit: 3f9c2e1
  known_failures: 2        # 基準 commit 上已知會失敗的測試數
commands:                  # 驗收、查核與引擎允許清單共用
  setup: npm ci
  build: npm run build
  test:  npm test
  lint:  npm run lint
  help:  node cli.js --help  # 執行產出物、顯示說明與版本，驗收時確認介面
worktree_copy: []          # 需要複製到 worktree 的未追蹤檔案（由 Owner 明確列出）
budget:
  per_phase_tokens: 2000000
publish: docs/projectgraph/  # 選用：每個階段結束時匯出規格與摘要
```

---

## 15. 待決定事項

- [ ] 平行任務的數量上限
- [x] `pgraph` CLI、自動模式的 runner、視覺化工具都以 Node.js 實作
- [ ] INIT 盤點時要檢查哪些常見工具會掃到 `.projectgraph/worktrees/`，以及各自的排除設定方式（列入 `pgraph doctor`）
- [ ] 各引擎的 headless 權限、`--add-dir` 參數與指令允許清單，需要實測確認（導入步驟 0）
- [ ] `merge: pr` 時，PR 由哪個工具建立（`gh`、GitLab CLI），以及流程如何得知 PR 已經合併
- [ ] 既有專案的盤點範圍：探勘節點要讀多少程式碼，才能兼顧成本與準確度
- [ ] 稽核門檻的預設值，需要用實際專案校正
- [ ] 手動模式下，流程稽核由誰觸發：MANAGE 在計數達到門檻時，把稽核放進 NEXT
- [ ] Ticket 的匯入來源（GitHub Issues、Jira、Email）與同步方式
- [x] 視覺化工具的操作功能：第一個是核准（`pgraph view` 的按鈕，與 `pgraph approve` 相同）
- [ ] 其他操作是否也放進 `pgraph view`：一般問題的回答、`decision.md`、直接執行 NEXT
- [ ] 核准紀錄是否要求 GPG 簽署
- [ ] 下一個試跑專案使用 Codex 引擎，並至少有一個 `review: true` 的任務（覆核節點尚未實測）
