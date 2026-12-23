/** What is said while the files are sent, and when no result came (ui-design N17, N18, N36). */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { UploadWaitNote } from "./upload-wait-note";

const WAITING = "正在上傳並匯入資料集，檔案較大時可能要幾分鐘，請不要關閉這個分頁。";

describe("UploadWaitNote", () => {
  it("writes into one status that is always there, so it is read once", () => {
    const { rerender } = render(<UploadWaitNote waiting={false} />);
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();

    rerender(<UploadWaitNote waiting />);
    expect(screen.getByRole("status")).toBe(status);
    expect(status).toHaveTextContent(WAITING);

    rerender(<UploadWaitNote waiting={false} warning="還沒有收到儲存的結果" />);
    expect(screen.getByRole("status")).toBe(status);
    expect(status).toHaveTextContent(/^還沒有收到儲存的結果$/);
  });

  it("says only that it is waiting while a new send is out", () => {
    render(<UploadWaitNote waiting warning="還沒有收到儲存的結果" />);

    expect(screen.getByRole("status")).toHaveTextContent(new RegExp(`^${WAITING}$`));
  });
});
