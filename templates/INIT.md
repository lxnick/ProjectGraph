---
id: INIT
type: init
engine: {{engine}}
adoption: {{adoption}}
created: {{date}}
---
## 目標
理解這個專案目前的內容，撰寫 DESIGN 節點的初始 Brief，讓 DESIGN 可以開始與 Owner 討論規格。

## 背景
- 專案目錄：{{repo}}
- 安裝時的類型：{{adoption}}
- 安裝時目錄中的檔案：{{files}}
- 基準 commit：{{baseline}}（branch {{base_branch}}）

## 驗收條件
- [ ] 已建立 `nodes/DESIGN/brief.md`，包含：原始構想、已知事實、待釐清的方向
- [ ] 既有專案（brownfield）：已建立 `baseline.md`，並把找到的建置與測試指令寫入 `config.yaml` 的 `commands`
- [ ] 沒有修改工作庫中的任何檔案

## 範圍限制
- 只讀取工作庫，不修改、不 commit。
- 不向 Owner 提問；需要釐清的事項列在 DESIGN Brief 的「待釐清的方向」，由 DESIGN 提問。
