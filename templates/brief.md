---
id: P1.T1                 # 節點 ID
type: task                # init | design | manage | phase | task | review
parent: P1
engine:                   # 留白時使用 config.yaml 的 defaults
spec_version: "1.0"
covers: [REQ-01]          # 涵蓋的規格條目
depends_on: []
review: false             # 是否需要覆核（task 才有）
branch: pg/P1.T1          # phase / task
base: pg/P1
attempt: 1
---
## 目標
（一兩句話：完成後會有什麼）

## 背景
（只摘錄這個節點需要的規格內容，不要整份貼上）

## 輸入
（依賴的前置產出：檔案、介面、素材）

## 驗收條件
- [ ] （可以實際驗證：一條指令、一個可檢查的產出物，或一項 checklist）

## 範圍限制
- （可以修改的範圍；不可以做的事）
