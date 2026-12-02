## Context

API 規則 A8 是規劃及實作會讀取的共用規則。兩套代理人環境分別維護一份 clarify skill，檢查項需要對齊。

## Goals / Non-Goals

- 讓 API 契約、範例與測試皆能追溯至 A8。
- 產品程式、產品規格與架構圖由各自的交付處理。

## Decisions

- A8 集中說明共用回應外層、語言選擇、`Content-Language` 與例外。ADR-003 D11 保留分層理由。
- 角色、OpenSpec 編撰規則與 clarify 檢查項引用 A8。兩份 clarify 保留各自的工具指示。

## Risks / Trade-offs

- 兩份 clarify 容易只改到其中一份。交付前直接比對 §4.2 新增的檢查項。
- 產品變更先到位。驗收時對照 #910 已確認的語言案例。
