// demo-data.mjs — the made-up dataset of the QA environment and what each person answers (#1489).
//
// Thirty customer messages written for this repository; no real person and no real shop. The
// standard answers are in this public file, so the data must never become a test set (Hard Rule 6):
// the split column says `train`, and the task name, the file name and the instructions say so too.
//
// Each protected value starts with a mark of its own. An annotator's page or an API answer she
// receives that contains one of the marks is a leak, whatever field it came in.

/** The labels of the task's one label block, in order. */
export const LABELS = ["退款", "物流", "商品", "帳號"];
/** The mark of a protected standard answer. */
export const GOLD_MARK = "QAGOLD";
/** The mark of the protected explanation of a standard answer. */
export const GOLD_NOTE_MARK = "QASECRETNOTE";
/** The columns that hold protected values; their names must not reach an annotator either. */
export const PROTECTED_COLUMNS = ["gold_label", "gold_note", "source_split"];

export const DATASET_FILE = "qa-demo-not-a-test-set.json";
export const TASK_NAME = "QA 示範：客服留言分類（不可當成測試集）";
export const GUIDELINE =
  "這是 QA 團隊用的自撰示範資料，不可當成測試集。\n先讀完整則留言，選出客人最想解決的那一件事，再用一句話寫下理由。";
export const REVIEWER_GUIDELINE = "標記和你的判斷不同時選「修正」，相同時選「通過」。";
export const REVIEW_BASIS = "自撰的公開示範資料，沒有個資";

/** Records drawn in each trial round. */
export const SAMPLES_PER_ROUND = 10;

/**
 * The message, the standard answer, and the answers of annotators a, b and c, by the place of the
 * label in LABELS. Twenty are answered right by everybody; the others are where the design wants a
 * difference: one person alone, all three, or everybody against the standard answer.
 */
const DESIGN = [
  ["上週退的那件外套，錢什麼時候會回到我的卡裡？", 0, "000"],
  ["包裹顯示已送達，可是門口什麼都沒有。", 1, "111"],
  ["這款水壺可以裝熱水嗎？標示上看不出來。", 2, "222"],
  ["我收不到簡訊驗證碼，登不進去。", 3, "333"],
  ["訂錯尺寸了，想把錢退回來重新買。", 0, "002"],
  ["宅配說地址不完整，請問要怎麼補？", 1, "111"],
  ["燈泡裝上去會一直閃，是壞掉了嗎？", 2, "222"],
  ["換了手機之後，舊的訂單紀錄都不見了。", 3, "313"],
  ["同一筆消費被扣了兩次，請把多的退給我。", 0, "000"],
  ["貨到了但是外箱整個壓扁，不敢簽收。", 1, "121"],
  ["請問這個背包有沒有防水？", 2, "222"],
  ["想改會員的生日，可是欄位是灰色的。", 3, "333"],
  ["店家說缺貨，那我付的錢呢？", 0, "012"],
  ["可以改成超商取貨嗎？白天家裡沒人。", 1, "111"],
  ["說明書是英文的，有沒有中文版？", 2, "222"],
  ["密碼重設信一直沒有寄來。", 3, "333"],
  ["退貨的運費應該是誰付？", 0, "110"],
  ["已經五天了，貨運狀態都沒有更新。", 1, "111"],
  ["收到的顏色和照片差很多。", 2, "220"],
  ["我想把兩個帳號合併成一個。", 3, "333"],
  ["取消訂單之後，點數沒有還給我。", 0, "030"],
  ["配送員打電話來我沒接到，會再送一次嗎？", 1, "111"],
  ["電池可以自己換嗎，還是要送修？", 2, "222"],
  ["有人用我的帳號下單，請先幫我鎖起來。", 3, "333"],
  ["退款單顯示完成，但是銀行說沒有收到。", 0, "000"],
  ["東西寄到舊家去了，可以轉寄嗎？", 1, "113"],
  ["杯蓋蓋不緊，會漏水。", 2, "222"],
  ["一直說我的電子郵件格式不對。", 3, "123"],
  ["活動價沒有算進去，差額可以退嗎？", 0, "222"],
  ["請問離島要多久才會到？", 1, "111"],
];

const ANNOTATORS = ["a", "b", "c"];

/** The thirty items: `no` from 1, the text, the standard label and each annotator's label. */
export const ITEMS = DESIGN.map(([text, gold, answers], index) => ({
  no: index + 1,
  text,
  gold: LABELS[gold],
  answers: Object.fromEntries(
    ANNOTATORS.map((key, place) => [key, LABELS[Number(answers[place])]]),
  ),
}));

const two = (no) => String(no).padStart(2, "0");

/** The records of the uploaded file. */
export function datasetRecords() {
  return ITEMS.map(({ no, text, gold }) => ({
    message: text,
    source_split: "train",
    gold_label: `${GOLD_MARK}-${two(no)}-${gold}`,
    gold_note: `${GOLD_NOTE_MARK}-${two(no)}`,
  }));
}

/** The mark every reason of annotator `key` carries, so that her answers can be told from others'. */
export function reasonMark(key) {
  return `QA-REASON-${key.toUpperCase()}`;
}

/** The sentence annotator `key` gives as her reason for item `no`. */
export function reasonOf(key, no) {
  return `${reasonMark(key)}-${two(no)}：留言最在意的就是這一件事。`;
}

/** The task's label settings: one label, which is measured, and a free text, which is not. */
export const LABEL_CONFIG = {
  input_type: "single_item",
  outputs: [
    {
      type: "single_label",
      config: {
        label_options: [
          { name: LABELS[0], color: "#10B981" },
          { name: LABELS[1], color: "#F59E0B" },
          { name: LABELS[2], color: "#3B82F6" },
          { name: LABELS[3], color: "#8B5CF6" },
        ],
        allow_bypass: false,
      },
    },
    {
      type: "free_text",
      config: {
        input_instruction: "請閱讀留言",
        output_instruction: "請用一句話寫下理由",
        max_length: 60,
        allow_bypass: false,
      },
    },
  ],
};
