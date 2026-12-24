# Design

## Context

畫面見 [ui-design.md](./ui-design.md)，理由見 [proposal.md](./proposal.md)。條件列由純函式組好字，`ConditionList` 只負責畫；現在每一列都必須有目前值。

## Goals / Non-Goals

**Goals:** 沒有話要說的列就沒有目前值。

**Non-Goals:** 不改判定、分組、按鈕與連結。

## Decisions

### D1. 目前值可以省略，而不是空字串

`ConditionItem` 的 `value` 改成可省略，`ConditionRow` 的 `met` 也是；`conditionItem` 在滿足而沒有 `met` 時不放 `value`。`ConditionList` 沒有 `value` 時不畫那個元素，連前面的空格也不畫。

- **放棄**：給空字串。會留下空的元素，測試也分不出「沒有」和「忘了給」
- **放棄**：在 `ConditionList` 看到「已滿足」就不畫。資料池與人數滿足時仍有數字

### D2. 未滿足的列一定有目前值

它們的字是停用按鈕的原因，也用在標記完成被擋下的通知。`lifecycle-errors.ts` 只取未滿足而且有值的列；`completion-conditions.test.ts`「every unmet condition is explained」那一組照舊守著。

### D3. `iaaRows` 一起拿掉

「IAA 計算完成」那一列只在沒算完時出現，滿足時的字從來沒有顯示過；省略之後，`values.done` 沒有人用，從兩種語言檔刪掉。

## Risks / Trade-offs

- [#1406 或 #1258 新增的列忘了給目前值] → 未滿足的由 D2 的測試擋下；滿足的在審查時對規格 §概覽 第 15 條。
- [原型 #1464 還沒合併就比對] → 只比樣式屬性，合併前後都相同；「沒有那個元素」用眼睛看合併後的原型。

## Migration Plan

無。回滾只要還原程式。
