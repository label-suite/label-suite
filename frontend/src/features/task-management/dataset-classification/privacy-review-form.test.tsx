/** One file's personal data review (spec dataset-classification 「每個檔案一份個資審查」「證明文件選填…」). */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import {
  BLANK_CLASSIFICATION,
  fileClassification,
  setReviewBasis,
  setReviewEvidence,
  setReviewOutcome,
  type ClassificationState,
} from "./classification-state";
import { PrivacyReviewForm } from "./privacy-review-form";
import { checkOf, classified, fileOf } from "./classification.test-helper";

const FILE = fileOf("a", "a.json", ["text"]);
const MAX_BYTES = 20_971_520;

function Form({
  initial = classified(BLANK_CLASSIFICATION, "a", { text: "public" }),
  evidenceLost = false,
}: {
  initial?: ClassificationState;
  evidenceLost?: boolean;
}) {
  const [state, setState] = useState(initial);
  return (
    <PrivacyReviewForm
      fileName="a.json"
      review={fileClassification(state, "a").review}
      problems={checkOf(FILE, state).review}
      place="wizard"
      basisMaxLength={500}
      evidenceMaxBytes={MAX_BYTES}
      evidenceLost={evidenceLost}
      onOutcomeChange={(outcome) => {
        setState((current) => setReviewOutcome(current, "a", outcome));
      }}
      onBasisChange={(basis) => {
        setState((current) => setReviewBasis(current, "a", basis));
      }}
      onEvidenceChange={(evidence) => {
        setState((current) => setReviewEvidence(current, "a", evidence));
      }}
    />
  );
}

const basis = () => screen.getByRole("textbox", { name: "審查依據" });
const outcomes = () => screen.getByRole("group", { name: "審查結果" });

function sized(name: string, size: number): File {
  const file = new File(["x"], name);
  Object.defineProperty(file, "size", { value: size });
  return file;
}

/** Chooses a file past the picker's own filter, as 「所有檔案」 in it allows. */
function choose(file: File): void {
  fireEvent.change(screen.getByTestId("review-evidence-input"), { target: { files: [file] } });
}

describe("PrivacyReviewForm", () => {
  it("marks the result and the basis as required, and has its title above the box", () => {
    render(<Form />);

    expect(outcomes().querySelector("legend")).toHaveTextContent(/^審查結果\*$/);
    expect(screen.getByText("審查依據")).toHaveTextContent(/^審查依據\*$/);
    expect(basis()).toBeRequired();
    const title = screen.getByRole("heading", { level: 3, name: "個資審查：a.json" });
    expect(title.nextElementSibling).toContainElement(outcomes());
    expect(title.nextElementSibling).toHaveClass("bg-surface-subtle");
  });

  it("draws the radio buttons for the theme, so that the chosen one can be told in the dark", () => {
    render(<Form />);

    for (const radio of within(outcomes()).getAllByRole("radio")) {
      expect(radio).toHaveClass("dark:scheme-dark");
    }
  });

  it("[03-02-S259] 審查結果是三個固定選項: exactly three, none chosen", () => {
    render(<Form />);

    const radios = within(outcomes()).getAllByRole("radio");
    expect(radios.map((radio) => radio.closest("label")?.textContent)).toEqual([
      "這個檔案沒有個資或敏感內容",
      "有，相關欄位都已標成受保護",
      "有，上傳前已經去識別化",
    ]);
    for (const radio of radios) expect(radio).not.toBeChecked();
    expect(screen.getByRole("region", { name: "個資審查：a.json" })).toBeInTheDocument();
  });

  it("[03-02-S242] 沒完成個資審查不能前進: asks for the result until one is chosen", async () => {
    render(<Form />);

    expect(outcomes()).toHaveAccessibleDescription("請選擇審查結果。");
    await userEvent.click(screen.getByRole("radio", { name: "有，上傳前已經去識別化" }));

    expect(screen.queryByText("請選擇審查結果。")).toBeNull();
    expect(screen.getByRole("radio", { name: "有，上傳前已經去識別化" })).toBeChecked();
  });

  it("says that the result contradicts the classification", async () => {
    render(<Form />);
    await userEvent.click(screen.getByRole("radio", { name: "有，相關欄位都已標成受保護" }));

    expect(outcomes()).toHaveAccessibleDescription(
      "還沒有任何欄位標成受保護，請修改分類或審查結果。",
    );
  });

  it("asks for the basis, describes the field, and keeps what is too long", () => {
    render(<Form />);
    expect(basis()).toBeInvalid();
    expect(basis()).toHaveAccessibleDescription(
      "只寫依據，不要貼上資料裡的真實個資。最多 500 字。 請寫下審查依據。",
    );

    fireEvent.change(basis(), { target: { value: "字".repeat(501) } });
    expect(basis()).toHaveValue("字".repeat(501));
    expect(basis()).toHaveAccessibleDescription(/審查依據最多 500 字，目前 501 字。/);

    fireEvent.change(basis(), { target: { value: "字".repeat(500) } });
    expect(basis()).toBeValid();
  });

  it("[03-02-S261] 證明文件不符格式或大小時擋下: not added, the reason below, the rest unchanged", async () => {
    render(<Form />);
    await userEvent.click(screen.getByRole("radio", { name: "有，上傳前已經去識別化" }));
    await userEvent.type(basis(), "依程序");

    choose(sized("proof.docx", 10));
    expect(screen.getByRole("status")).toHaveTextContent(
      "「proof.docx」不是支援的格式，沒有加入。附件只接受 PDF、圖片（PNG、JPG、JPEG、WebP）或 Markdown。",
    );
    choose(sized("proof.pdf", MAX_BYTES + 1));
    expect(screen.getByRole("status")).toHaveTextContent(
      "「proof.pdf」超過 20 MB，沒有加入。每個附件最多 20 MB。",
    );

    expect(screen.queryByRole("listitem")).toBeNull();
    expect(screen.getByRole("radio", { name: "有，上傳前已經去識別化" })).toBeChecked();
    expect(basis()).toHaveValue("依程序");
  });

  it("[03-02-S270] 證明文件每個檔案最多一份: the second is refused, the first stays", () => {
    render(<Form />);
    choose(sized("a.pdf", 10));
    expect(screen.getByRole("listitem")).toHaveTextContent("a.pdf");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();

    choose(sized("b.pdf", 10));

    expect(screen.getByRole("listitem")).toHaveTextContent("a.pdf");
    expect(screen.getByRole("status")).toHaveTextContent(
      "「b.pdf」沒有加入，這個檔案已經有一份證明文件。要換的話，請先移除原本的。",
    );
  });

  it("removes the document, clears the note and moves the focus to 「選擇檔案」", async () => {
    render(<Form />);
    choose(sized("a.pdf", 10));
    choose(sized("b.pdf", 10));

    await userEvent.click(screen.getByRole("button", { name: "移除「a.pdf」" }));

    expect(screen.queryByRole("listitem")).toBeNull();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(screen.getByRole("button", { name: /選擇檔案/ })).toHaveFocus();
  });

  it("只有證明文件存不下: says to attach it again until one is attached", () => {
    render(<Form evidenceLost />);
    const note = "重新整理後需要重新附上「a.json」的證明文件。不附也可以繼續。";
    expect(screen.getByText(note)).toBeInTheDocument();

    choose(sized("a.pdf", 10));

    expect(screen.queryByText(note)).toBeNull();
  });

  it("只用鍵盤完成: one Tab stop for the three results, arrows between them", async () => {
    const user = userEvent.setup();
    render(<Form />);

    await user.tab();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("radio", { name: "有，相關欄位都已標成受保護" })).toBeChecked();
    await user.tab();
    expect(basis()).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: /選擇檔案/ })).toHaveFocus();
  });

  it("writes English", async () => {
    await act(() => i18n.changeLanguage("en"));
    try {
      render(<Form />);
      expect(screen.getByRole("group", { name: "Review result" })).toHaveAccessibleDescription(
        "Choose a review result.",
      );
      expect(screen.getByText("Evidence (optional)")).toBeInTheDocument();
    } finally {
      await act(() => i18n.changeLanguage("zh-TW"));
    }
  });
});
