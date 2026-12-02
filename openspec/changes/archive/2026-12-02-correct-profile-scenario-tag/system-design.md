# System Design

## 分層與類別

在 `frontend/src/app/profile-page.test.tsx` 的「載入時平台沒有回應」測試標題移除 `[01-04-S59]` 及後續空格。保留標題其餘文字、測試設定與所有斷言。該測試仍依 `account-profile` 的同名技術情境驗證個人資料 GET 失敗時的頁首提示、可重試及重試成功後的區塊。後端組裝及類別沿用現有設計。

## 關鍵情境

| 驗證       | 預期                                                                                                                                                                                                                                            |
| :--------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 前端測試   | 執行 `profile-page.test.tsx`，以及 `profile-info-section.test.tsx`、`password-section.test.tsx`、`notification-preferences/notification-section.test.tsx`，與基準相同的 84 個案例皆通過。另執行完整前端測試及現有 lint、typecheck、build 檢查。 |
| 來源標記   | 用 `scanTestTags` 比對前後的 Scenario 命中，唯一差異是整頁讀取測試的一筆 S59 誤標。S59 從五筆減為四筆，仍由個人資料一筆、密碼兩筆、通知一筆提供送出後失敗的證據。                                                                               |
| 規格頁報告 | `node scripts/check-scenario-coverage.mjs --check-input` 通過。比對兩次 `node scripts/check-scenario-coverage.mjs --offline --page 01-04 --json`，頁面結果維持相同，S59 狀態維持 `covered`，位置維持 `frontend/src`。                           |

兩個現有情境連同其行為契約沿用 OpenSpec 主規格。此修正限定於測試標題的追溯資料，無規格 delta。

## 常駐文件異動

本次無常駐文件異動

## 資料模型異動

本次無資料模型異動

## 權限檢查點

本次無權限異動。
