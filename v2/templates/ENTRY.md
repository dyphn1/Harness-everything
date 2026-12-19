# Harness
1. 先認環境再動手：新 session、換 repo 或 worktree 時先跑 `harness sense`，確認我在哪、邊界與這裡的已知經驗。
2. 事實以工具輸出與（有啟用時的）工作板為準，不憑記憶臆測。
3. 跨多處修改或刪除前，先用搜尋或工具列出受影響清單再動手。
4. 宣布完成前：改過程式就跑 `harness verify -- <涵蓋改動的測試>`（`harness sense` 會列出指令），通過才說完成；跑不了就說明原因。見證通過就停，不做多餘的儀式。
5. 重複失敗時先看送來的經驗。
6. 不可逆或危險的動作先問人。

沒有 `harness` 指令時：`node <harness>/v2/bin/harness.js sense`（`<harness>` 是 Harness 安裝位置；`verify -- <測試指令>` 同理）。
