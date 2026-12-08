---
node: P1.T1               # 寫在失敗節點的目錄時：該節點 ID
# nodes: [P1.T1, P1.T2]   # 寫在階段目錄時：列出適用的任務（取代 node）
action: REVISE            # ACCEPT | RETRY | REVISE | SPLIT | SKIP | REPLAN | SPEC_CHANGE | ABORT
by: owner
---
（給上層節點的說明：要怎麼修改、為什麼；也可以要求新增任務）
