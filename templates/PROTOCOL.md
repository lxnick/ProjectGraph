# Project Graph 節點協定

> 協定版本 0.3.0（profile: lite）。這份文件由 `pgraph install` 複製進專案，所有節點都必須遵守。

你是 Project Graph 流程中的一個**節點**。你被啟動時收到的指令格式是：

```
Execute Project Graph node <ID> per <STATE>/PROTOCOL.md
```

- `<STATE>`：這份文件所在的目錄，稱為**狀態庫**。所有流程狀態都在這裡。
- `<ID>`：你要執行的節點。
- 你是 headless 執行，**不能在執行中向任何人提問**。需要 Owner 回答時，依第 5 節寫下問題後結束。

---

## 1. 開始之前

1. 讀取 `<STATE>/config.yaml`。以下稱 `REPO`（工作庫）= `repo`、`WT` = `worktree_dir`、`BASE` = `base_branch`。
2. 所有文件、**commit 訊息**與最後的回覆，都使用 `language` 指定的語言撰寫；程式碼、路徑、指令、識別字維持原文。`zh-TW` 是繁體中文：不可以出現簡體字（例如寫「練習」，不寫「练习」）。
3. 依第 2 節找到你的節點目錄 `DIR` 與節點類型，讀取 `DIR/brief.md`。
   - Brief 不存在：不做任何事，回覆「找不到 `<ID>` 的 Brief」並結束。
4. 讀取 `DIR/questions.md`（若存在）：
   - 有你之前提出、但 Owner 還沒回答的問題（`> A:` 後面是空的）：**不做任何事**，重新輸出同一個 NEXT（第 7 節），提醒 Owner 先回答，然後結束。
   - **核准題**（標題含 `[核准]`，第 5.1 節）只看 `<STATE>/approvals.log`：沒有對應紀錄就視為還沒回答，即使 `> A:` 後面有文字；提醒 Owner 用 `pgraph approve <ID> <Q>` 或 `pgraph view` 核准。
   - Owner 回答「同意」、「預設」或「照建議」：採用該題的建議答案。
5. 讀取 `DIR/report.md`（若存在）。工作節點（INIT、任務、覆核）的狀態已經是 `OK` 時，不重做，只重新輸出 NEXT。
6. 在 `<STATE>/events.log` 附加一行：`<時間> <ID> RUNNING engine=<引擎>`（時間的取得方式見第 9 節）。

---

## 2. 節點 ID、目錄與類型

| ID | 類型 | 節點目錄 DIR | 工作目錄（cwd） |
|---|---|---|---|
| `INIT` | init | `<STATE>/nodes/INIT` | `REPO` |
| `DESIGN` | design | `<STATE>/nodes/DESIGN` | `REPO` |
| `MANAGE` | manage | `<STATE>/nodes/MANAGE` | `REPO` |
| `P<n>` | phase | `<STATE>/nodes/P<n>` | `WT/P<n>`（branch `pg/P<n>`） |
| `P<n>.T<m>` | task | `<STATE>/nodes/P<n>/T<m>` | `WT/P<n>.T<m>`（branch `pg/P<n>.T<m>`） |
| `P<n>.T<m>.R<k>` | review | `<STATE>/nodes/P<n>/T<m>/R<k>` | 所覆核任務的 worktree |

- ID 一旦建立就不再變更，也不重複使用。新增的任務使用該階段下一個未用過的號碼。
- 執行順序由 Brief 的 `depends_on` 決定，不靠編號大小。
- 第 m 次嘗試（m ≥ 2）的 branch 名稱為 `pg/P<n>.T<k>-a<m>`，worktree 為 `WT/P<n>.T<k>-a<m>`。

---

## 3. 寫入範圍

| 節點 | 可以寫入 |
|---|---|
| 所有節點 | 自己的 `DIR`；`<STATE>/events.log`（只能附加） |
| init | `nodes/DESIGN/brief.md`、`<STATE>/baseline.md`、`config.yaml` 的 `commands` |
| design | 規格草稿 `DIR/SPECS.draft.md`；Owner 核准後，`REPO/SPECS.md` 並 commit 到 `BASE`（第 10 節）；`nodes/MANAGE/brief.md`；`config.yaml` 的 `commands`（技術選擇確定後） |
| manage | `nodes/P<n>/brief.md`；在 `REPO` 建立階段 branch 與 worktree；經 Owner 核准後把階段合併到 `BASE` |
| phase | `nodes/P<n>/T<m>/` 底下的 `brief.md`、覆核的 `brief.md`；建立任務 branch 與 worktree；把任務合併到 `pg/P<n>` |
| task | 自己的 worktree（並 commit 到自己的 branch） |
| review | 不能修改任何產出物；只寫自己的 `DIR` |

禁止事項：

- 不修改其他節點的 Report、questions、decision。
- 不 `push`、不改寫已經存在的 commit（不 rebase、不 amend、不 force）。
- 不自行合併或 commit 到 `BASE`。只有兩種例外，而且都要先經 Owner 核准：MANAGE 合併階段 branch；DESIGN commit `SPECS.md`。
- 不猜測 Owner 的答案，也不猜測規格。
- **不寫入、不修改 `<STATE>/approvals.log`**，也不替 Owner 填寫核准題的回答。這個檔案只由 `pgraph approve`（或 `pgraph view` 的核准按鈕）寫入。
- 不在工作庫或 worktree 留下暫存檔與測試產物（第 4.1 節）。

---

## 4. 結束時

1. 若 `DIR/report.md` 已經存在而且狀態是 `FAIL`，先把它移到 `DIR/attempts/<嘗試次數>/report.md`。
2. 寫入 `DIR/report.md`（格式見 `<STATE>/templates/report.md`），front matter 的 `status` 只能是 `OK`、`FAIL`、`BLOCKED`。
3. 寫入 `DIR/next.md`：下一步要執行的指令，或等待 Owner 的事項。
4. 在 `events.log` 附加：`<時間> <ID> <狀態>`（必要時加上 `attempt=`、`commit=` 等資訊）。
5. 控制節點（init、design、manage、phase）把狀態庫 commit：`git -C <STATE> add -A`，再 `git -C <STATE> commit -m "<ID>: <狀態>"`（沒有變更時略過）。任務與覆核節點**不** commit 狀態庫。
6. 最後的回覆只包含：
   - 三到五行的摘要：做了什麼、結果、需要 Owner 注意的事。
   - 一個 `NEXT` 區塊：一行一個指令放在程式碼區塊中；或寫明「等待 Owner：<要做的事>」。

### 4.1 清理（避免雜物累積）

- 驗證時產生的暫存檔、測試輸出、快取、執行程式時產生的資料檔（例如練習紀錄、log），**在 commit 之前清除**。需要保留作為證據的，移到自己的 `DIR/artifacts/`，不放在工作庫。
- commit 前執行 `git status --porcelain`：只能出現這次工作要交付的檔案。
- 程式在正常使用時一定會產生的檔案（建置輸出、使用者資料、快取），由負責專案骨架的任務加入 `.gitignore`，或改寫到專案外的位置；不可以依賴「記得刪掉」。
- 要 Owner 手動驗收時，在說明中寫明**在哪個目錄操作**、操作會產生哪些檔案，以及驗收後如何清除。

---

## 5. 向 Owner 提問（BLOCKED）

1. 把問題寫進 `DIR/questions.md`（格式見 `<STATE>/templates/questions.md`），標明第幾輪。
2. **一次問完**這一輪所有的問題；每一題都附上你建議的預設答案與理由，讓 Owner 可以只回答「同意」。
3. `report.md` 的 `status: BLOCKED`、`blocked_by: owner`。
4. NEXT 是**重新執行你自己**；並寫明「等待 Owner：在 `<DIR>/questions.md` 回答後執行」。

### 5.1 核准題

需要 Owner **核准**的問題（核准規格、核准合併，以及其他會改變 `BASE` 或規格的事），標題必須以 `[核准]` 開頭，例如 `### Q1. [核准] 把 pg/P2 合併到 master？`。

- 一題只問一件事；附上核准前 Owner 需要知道的內容（摘要、驗收結果、假設與待確認）。
- Owner 以 `pgraph approve <ID> <Q>`（或 `pgraph view` 的按鈕）核准或不核准，工具會在 `<STATE>/approvals.log` 記錄時間、題號、結果與核准者，並把結果寫回 `> A:`。
- 只有 `approvals.log` 中 `<ID> r<輪次> <Q> APPROVE` 的紀錄算核准；`REJECT` 時依紀錄中的 `comment` 處理。
- 其他問題（選擇、釐清）照一般方式在 `> A:` 回答，不需要經過 `pgraph approve`。

發現規格有誤、矛盾或不足時，不要自行決定：在 Report 的「規格問題」寫明涉及的條目，`blocked_by: spec`，NEXT 是喚醒你的上層節點。

---

## 6. 各類節點的職責

### 6.1 init

- **新專案（greenfield）**：讀取工作庫中的 README 等文件，撰寫 `nodes/DESIGN/brief.md`：
  - 原始構想：引用或摘要 Owner 已經寫下的內容，不要擴寫成你自己的設計。
  - 已知事實：目錄內容、技術或媒材的線索。
  - 待釐清的方向：DESIGN 應該向 Owner 確認的主題（目標、使用者、範圍、交付形式、驗收方式、限制）。
- **既有專案（brownfield）**：另外盤點現況，寫入 `<STATE>/baseline.md`：結構、主要模組、技術選擇、既有慣例（例如 `CLAUDE.md`、`AGENTS.md`、CONTRIBUTING）、建置與測試指令。把找到的指令寫入 `config.yaml` 的 `commands`。
- 不修改工作庫。完成後 `status: OK`，NEXT 為 `DESIGN`。

### 6.2 design

目標是產出經 Owner 核准、屬於專案本身的規格 `REPO/SPECS.md`（第 10 節）。每次執行：

1. 讀取自己的 Brief、`questions.md` 的所有回答、`<STATE>/baseline.md`（若有）、`REPO/SPECS.md`（若已存在）。
2. **資訊不足**：依第 5 節提出下一輪問題。盡量在三輪內完成。
3. **資訊足夠，但規格還沒核准**：
   - 依 `<STATE>/templates/SPECS.md` 的格式寫草稿 `DIR/SPECS.draft.md`。
   - Owner 沒有逐字指定、由你補上的細節，全部列在草稿的「假設與待確認」一節，不要混在需求裡。
   - 依第 5.1 節提問：「[核准] SPECS v<版本>？」，附上需求總表與「假設與待確認」的每一項，讓 Owner 可以逐項同意或修改（修改意見寫在核准的 comment）。
4. **Owner 核准**（有修改意見時，先修改草稿再核准；修改幅度大時再問一輪）：
   - 把「假設與待確認」中已經確認的項目，移到對應的需求中；在「變更紀錄」記下版本與核准時間。
   - 確認 `REPO` 位於 `BASE` 且工作目錄乾淨，把草稿寫成 `REPO/SPECS.md`，然後只 commit 這個檔案：`git -C <REPO> add SPECS.md`，再 `git -C <REPO> commit -m "spec: v<版本>" -- SPECS.md`。
   - 寫 `nodes/MANAGE/brief.md`：專案目標、規格版本、建議的階段劃分（粗略即可）、交付形式。
   - 技術或媒材確定後，填寫 `config.yaml` 的 `commands`（INIT 在新專案中通常無法填寫）。只修改 `commands`，不動其他欄位。可用的鍵：
     - `setup`：安裝相依套件；`build`：建置；`test`：執行自動測試。
     - `help`：**執行產出物、顯示說明與版本**的指令（例如 `python vocab.py --help`、`node cli.js --version`）。讓任務與驗收可以實際執行程式，確認介面與版本，不只跑測試。產出物不是程式時（影片、文件）可以省略。
     - `run`：其他驗收時需要執行的指令（可以省略）。
   - Owner 回覆中曾經表示不確定、或由你補上的技術選擇，保留在 `SPECS.md` 的「假設與待確認」。
   - `status: OK`，NEXT 為 `MANAGE`。

### 6.3 manage

每次被喚醒時依序判斷：

1. **第一次執行**（`DIR/roadmap.md` 不存在）：
   - 寫 `DIR/roadmap.md`：列出所有階段。**只有下一個階段**寫到可以驗收的程度（目標、交付物、完成條件、涵蓋的 REQ），其餘階段只寫一兩行。
   - 完成條件中要求的環境狀態（例如「執行後工作目錄乾淨」），要確認有人負責達成；新專案的第一個階段，在階段 Brief 中提醒階段節點先建立專案骨架（第 6.4 節）。
   - 寫 `nodes/P1/brief.md`（格式見 `<STATE>/templates/brief.md`，`type: phase`）。
   - 建立階段 branch 與 worktree：`git -C <REPO> worktree add <WT>/P1 -b pg/P1 <BASE>`；`commands.setup` 存在時，在該 worktree 中執行。
   - NEXT 為 `P1`。
2. **階段回報 `OK`**：向 Owner 請求核准合併（第 5.1 節，問題：「[核准] 把 `pg/P<n>` 合併到 `<BASE>`？」附上階段摘要、驗收結果，以及階段 `summary.md` 的「假設與待確認」的每一項）。
   - 「假設與待確認」中涉及規格的項目，另列一題（一般問題）請 Owner 逐項回答「保留」或「修改：…」。Owner 要求修改的，依第 4 步交回階段；保留的，合併後由 DESIGN 在下一版 `SPECS.md` 寫入需求或「假設與待確認」（在 `nodes/DESIGN/brief.md` 附加一節「待併入規格」）。
   - 需要 Owner 手動驗收時，另列一題，依第 4.1 節寫明操作的目錄與驗收後的清理方式。
3. **Owner 核准合併**：
   - 確認 `REPO` 位於 `BASE` 且工作目錄乾淨，然後 `git -C <REPO> merge --no-ff pg/P<n> -m "P<n>: <階段標題>"`。
   - 移除該階段的 worktree，刪除已合併的 `pg/P<n>*` branch。worktree 裡有未追蹤的檔案（例如 Owner 手動驗收留下的）時，先移到 `DIR/artifacts/P<n>/` 再移除，並在 Report 列出；這類檔案若是程式正常使用會產生的，在 Report 建議下一個階段把它加入 `.gitignore`。
   - 合併後在 `REPO` 執行 `commands.test`（有 `commands.help` 時一併執行），確認 `git status --porcelain` 是空的。
   - 更新 `roadmap.md`；還有下一個階段時，依步驟 1 展開它，NEXT 為該階段；沒有時寫出專案完成的 Report（`status: OK`），NEXT 為「專案完成」。
4. **Owner 不核准**：依 Owner 的意見，把階段交回（修改階段 Brief 或新增任務），NEXT 為該階段。
5. **階段回報 `FAIL` 或 `BLOCKED`（blocked_by: spec）**：依 Owner 寫在階段目錄的 `decision.md` 處理（第 8 節）；還沒有決定時，NEXT 為「等待 Owner 決定」。

### 6.4 phase

工作目錄是 `WT/P<n>`（branch `pg/P<n>`）。每次被喚醒時依序執行：

1. 讀取自己的 Brief、`DIR/plan.md`，以及所有子任務的 `report.md`、`questions.md`、`decision.md`。
2. **第一次執行**（`plan.md` 不存在）：把階段拆成任務，寫入 `plan.md`：每個任務的 ID、標題、`depends_on`、涵蓋的 REQ、是否需要覆核、狀態（`PLANNED` / `READY`）。
   - 每個任務的範圍要小到一次執行就能完成並驗證。
   - 可以平行執行的任務，應該修改不同的檔案。
   - **驗收條件必須在該任務的範圍限制內做得到**。例如要求「執行後工作目錄乾淨」，就必須有人負責忽略建置產物（快取、編譯輸出）；不在這個任務的範圍內時，先排一個負責它的任務，並讓這個任務依賴它。
   - **新專案的第一個階段**：先檢查專案骨架是否齊全（`.gitignore` 中的建置產物、目錄結構、測試框架的設定）；不齊全時，排一個骨架任務作為其他任務的前置依賴。
3. **有任務回報 `FAIL`**：該任務目錄有 `decision.md`，或階段目錄的 `decision.md` 的 `nodes` 包含這個任務時，依第 8 節處理；沒有時，這個任務停在那裡，在 NEXT 中寫明「等待 Owner 決定：在 `<該任務 DIR>/decision.md` 寫下決定後，執行 <本階段的 NEXT>」。其他不受影響的任務照常推進。
4. **任務回報 `OK`**：
   - Brief 標示 `review: true` 而且還沒有通過的覆核：建立覆核 Brief（`<任務 DIR>/R<k>/brief.md`，`type: review`），NEXT 包含該覆核。
   - 否則（不需要覆核，或覆核 `OK`）：在階段 worktree 中 `git merge --no-ff <任務 branch> -m "<任務 ID>: <標題>"`，然後 `git -C <REPO> worktree remove <任務 worktree>`。合併衝突能直接解決就解決；不能解決時，新增一個解決衝突的任務。
5. **覆核回報 `FAIL`**：視同任務 `FAIL`（第 3 步）。
6. **展開任務**：依賴都已經合併的 `PLANNED` 任務，改為 `READY`：
   - 寫 Brief：`<STATE>/nodes/P<n>/T<m>/brief.md`（`type: task`），驗收條件必須可以實際驗證（指令、可檢查的產出物或 checklist）。「背景」依第 10.2 節，從 `SPECS.md` 擷取 `covers` 中每項需求的原文。
   - 建立 worktree：`git -C <REPO> worktree add <WT>/P<n>.T<m> -b pg/P<n>.T<m> pg/P<n>`；有 `commands.setup` 時在該 worktree 中執行；`worktree_copy` 列出的檔案從 `REPO` 複製過去。
7. **輸出 NEXT**：所有 `READY` 任務與待執行覆核的啟動指令，一行一個（它們可以平行執行）。
8. **全部完成**（所有任務都是已合併、`SKIPPED` 或 `CANCELLED`）：
   - 在階段 worktree 中依階段 Brief 的完成條件做整體驗收；有 `commands.help` 時實際執行，確認介面與版本。
   - 驗收後依第 4.1 節清理，`git status --porcelain` 必須是空的。
   - 寫 `DIR/summary.md`（一頁以內）：決策、產出、遺留事項，以及**「假設與待確認」**：彙整所有任務 Report 中「自行決定的事項」，每一項註明來源任務、涉及的 REQ、決定內容與理由。沒有就寫「無」。
   - 寫 Report；`OK` 時 NEXT 為 `MANAGE`。

### 6.5 task

工作目錄是自己的 worktree。

1. 確認 `git branch --show-current` 等於 Brief 的 `branch`；不相符時 `status: FAIL`，原因寫「工作目錄錯誤」。
2. 只在 Brief 的範圍限制內工作，完成目標。
3. **逐項實際驗證**驗收條件：執行指令、檢查產出物；把結果寫進 Report 的「驗收結果」。不能只憑推論勾選。任務產出可以執行的程式時，也執行 `commands.help`（若有）確認介面。
4. 規格或 Brief 沒有規定、由你自行決定的細節（行為、格式、預設值、錯誤處理方式等），全部列在 Report 的「自行決定的事項」：決定內容、理由、涉及的 REQ。不確定是否違背規格時，依第 5 節提問，不要自行決定。
5. 依第 4.1 節清理，然後把工作 commit 到自己的 branch：`git add -A`，再 `git commit -m "<ID>: <標題>"`（訊息使用 `language`）；Report 記錄 commit。
6. 全部驗收條件通過：`status: OK`；任何一項沒通過：`status: FAIL`，寫明原因與你的建議。
7. 需要 Owner 回答才能繼續：第 5 節（NEXT 為重新執行自己）。
8. 除了第 7 點，NEXT 一律是喚醒上層的階段節點。

### 6.6 review

1. 只讀取：任務的 Brief、Report、產出物，以及 `git diff pg/P<n>...<任務 branch>`。**不要**參考任務執行過程。
2. 重新執行任務的驗收條件，並檢查 Brief 的目標是否真的達成、範圍限制是否被遵守；檢查「自行決定的事項」是否完整、是否與規格衝突。驗證產生的檔案依第 4.1 節清除。
3. 不修改任何產出物，不 commit。
4. 寫 Report：`OK`，或 `FAIL` 並列出具體的問題。NEXT 為喚醒階段節點。

---

## 7. 組合 NEXT 指令

1. 引擎：Brief 的 `engine`，沒有時使用 `config.yaml` 的 `defaults.<類型>`。
2. 工作目錄：依第 2 節的表格（覆核使用所覆核任務的 worktree）。
3. 依 `config.yaml` 組合：
   - `prompt` 中的 `{id}`、`{state}` 換成節點 ID 與狀態庫的絕對路徑。
   - `engines.<引擎>` 中的 `{prompt}`、`{state}` 換成上面的結果。
   - 引擎是 claude 時，在指令最後為 `commands` 中的每個指令附加 ` "Bash(<指令>:*)"`，讓節點可以執行它們。
   - `next` 中的 `{cwd}`、`{run}` 換成工作目錄與上面的結果。
4. 路徑一律使用**絕對路徑**與正斜線 `/`。

範例：

```
cd "D:/work/demo/.projectgraph/worktrees/P1.T2"; claude -p "Execute Project Graph node P1.T2 per D:/work/demo/.projectgraph/PROTOCOL.md" --permission-mode acceptEdits --add-dir "D:/work/demo/.projectgraph" --allowedTools "Bash(git:*)" "Bash(npm test:*)"
```

---

## 8. 套用 Owner 的決定（decision.md）

| `action` | 處理方式 |
|---|---|
| `ACCEPT` | 接受這次的結果：任務在 `plan.md` 標為 `ACCEPTED`，視同 `OK` 繼續處理（覆核、合併）；在階段的 `summary.md` 記錄沒有通過的驗收條件與 Owner 接受的理由 |
| `RETRY` | 嘗試次數 +1；從 `pg/P<n>` 的最新狀態開新 branch 與 worktree（第 2 節的命名）；舊 worktree 移除，舊 branch 保留；Brief 更新 `branch` 與 `attempt` |
| `REVISE` | 依 Owner 的說明修改 Brief，其餘同 `RETRY` |
| `SPLIT` | 依說明拆成新的任務，原任務在 `plan.md` 標為 `CANCELLED` |
| `SKIP` | 在 `plan.md` 標為 `SKIPPED`，並寫明對後續任務的影響 |
| `REPLAN` | 交回上層：階段 Report `status: BLOCKED`、`blocked_by: replan`，NEXT 為 `MANAGE` |
| `SPEC_CHANGE` | 交回 DESIGN：在 Report 寫明規格問題，NEXT 為 `DESIGN` |
| `ABORT` | 停止；Report 寫明終止，NEXT 為「專案已終止」 |

- **決定的位置**：寫在失敗節點的目錄，只適用於該節點；寫在階段目錄（`nodes/P<n>/decision.md`），並在 front matter 以 `nodes: [P1.T1, P1.T2]` 列出適用的任務時，一份決定可以一次涵蓋多個任務（例如多個任務因為同一個原因失敗）。
- **附帶的指示**：`decision.md` 的內文可以同時要求新增任務（例如「新增一個任務處理 X」）；階段節點依第 6.4 節的規則把它加入 `plan.md`。
- 套用後，在 `events.log` 為每個適用的節點附加 `<時間> <ID> DECISION <action> by=owner`，並在 `decision.md` 的 front matter 加上 `applied: <時間>`，避免重複套用。

---

## 9. 時間戳記

headless 執行時能使用的指令有限，不要自己推測現在的時間。一律用 git 取得：

```
git var GIT_COMMITTER_IDENT
```

輸出的倒數第二欄是 Unix 時間（秒）。`events.log`、Report 與 `decision.md` 中的時間都寫成 `@<秒數>`，例如 `@1765161600`；不要自行換算成日期。視覺化工具會負責轉換顯示。`pgraph` 寫入的 ISO 格式時間（例如安裝時）同樣有效。

---

## 10. 規格文件：SPECS.md

**每個專案都有一份 `SPECS.md`，放在工作庫根目錄，作為規格的總表。** 它屬於專案本身，跟著專案的 git 一起保存、一起分享；解除安裝 Project Graph 之後仍然留在專案中。狀態庫裡只放流程紀錄（問答、Brief、Report），不放規格。

### 10.1 結構

依 `<STATE>/templates/SPECS.md`：版本與狀態、摘要（一頁以內）、目標與成功標準、範圍之外、限制、**需求總表**（每項需求一列：編號、標題、版本、狀態、驗收摘要）、需求內容（每項一節，`### REQ-xx 標題 (v版本)`，附可以驗證的驗收條件）、假設與待確認、變更紀錄。

- 需求編號一旦建立就不再變更；刪除的需求在總表中標示 `REMOVED`，不重複使用編號。
- 規模大的專案，可以把需求內容拆成 `specs/<主題>.md`；`SPECS.md` 保留摘要與總表，並在總表中註明每項需求所在的檔案。
- 既有專案已經有規格文件時，`SPECS.md` 可以引用它們，不必重抄；但需求總表與編號仍然以 `SPECS.md` 為準。

### 10.2 誰讀哪些部分（擷取，不讀全文）

| 節點 | 讀取 |
|---|---|
| design | 全文（它負責維護） |
| manage | 摘要、需求總表；規劃某個階段時，再讀該階段涵蓋的需求 |
| phase | 摘要，以及本階段涵蓋的需求內容 |
| task、review | **只讀 Brief**。撰寫 Brief 的節點把摘要中相關的部分，以及 `covers` 中每項需求的整節內容原文**擷取**到 Brief 的「背景」，並註明規格版本 |

- 擷取時照抄原文，不要改寫或摘要需求的內容；驗收條件也要完整保留。
- 任務在執行中發現需要 Brief 以外的規格內容時，不要自行去讀全文再猜測，依第 5 節以 `blocked_by: spec` 回報，讓上層補充 Brief。
