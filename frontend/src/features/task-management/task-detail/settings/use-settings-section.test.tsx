/**
 * The settings tab's own URL parameter (task-settings-edit design D13; ui-design
 * §網址狀態; spec task-settings 「設定分頁的區塊座標寫在網址並安靜整理」).
 */
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigationType } from "react-router";
import { afterEach, describe, expect, it } from "vitest";

import { storedDataset } from "./basic-info/basic-dataset";
import { settingsData } from "./settings-fixtures.test-helper";
import { settingsEditKey, pruneSettingsEdits, startSettingsEdit } from "./settings-edit-store";
import { SETTINGS_SECTIONS, useSettingsSection } from "./use-settings-section";

const DETAIL = "/task-management/task-detail";

function renderAt(url: string) {
  let location = "";
  let navigation = "";
  function Probe({ children }: { children: ReactNode }) {
    const current = useLocation();
    location = `${current.pathname}${current.search}`;
    navigation = useNavigationType();
    return children;
  }
  const view = renderHook(() => useSettingsSection(), {
    wrapper: ({ children }) => (
      <MemoryRouter useTransitions={false} initialEntries={[url]}>
        <Probe>{children}</Probe>
      </MemoryRouter>
    ),
  });
  return { ...view, location: () => location, navigation: () => navigation };
}

afterEach(() => {
  pruneSettingsEdits([]);
});

describe("useSettingsSection", () => {
  it("knows the five sections in order", () => {
    expect(SETTINGS_SECTIONS).toEqual(["basic", "labeling", "guideline", "sampling", "review"]);
  });

  it("reads each section from the URL, the basics without one", () => {
    expect(renderAt(`${DETAIL}?task_id=T&tab=settings`).result.current.section).toBe("basic");
    for (const section of ["labeling", "guideline", "sampling", "review"] as const) {
      expect(
        renderAt(`${DETAIL}?task_id=T&tab=settings&section=${section}`).result.current.section,
      ).toBe(section);
    }
  });

  it("不認得的區塊名稱退回基本資料: drops the value by replacing", () => {
    const view = renderAt(`${DETAIL}?task_id=T&tab=settings&section=nope&zz=1`);

    expect(view.result.current.section).toBe("basic");
    expect(view.location()).toBe(`${DETAIL}?task_id=T&tab=settings&zz=1`);
    expect(view.navigation()).toBe("REPLACE");
  });

  it("drops section=basic, the default, by replacing", () => {
    const view = renderAt(`${DETAIL}?task_id=T&tab=settings&section=basic`);

    expect(view.location()).toBe(`${DETAIL}?task_id=T&tab=settings`);
  });

  it("切區塊不留瀏覽歷史: writes the section by replacing, keeping the rest in place", () => {
    const view = renderAt(`${DETAIL}?task_id=T&tab=settings&ap_stage=r2`);

    act(() => {
      view.result.current.selectSection("review");
    });
    expect(view.location()).toBe(`${DETAIL}?task_id=T&tab=settings&ap_stage=r2&section=review`);
    expect(view.navigation()).toBe("REPLACE");

    act(() => {
      view.result.current.selectSection("basic");
    });
    expect(view.location()).toBe(`${DETAIL}?task_id=T&tab=settings&ap_stage=r2`);
  });

  it("編輯內容不進網址: drafts in the store never reach the URL", () => {
    const key = settingsEditKey("tab-1", "T");
    startSettingsEdit(key, {
      section: "basic",
      revision: "r1",
      base: {
        name: "舊名稱",
        categoryKeys: [],
        inputTypeKey: null,
        outputTypeKeys: [],
        data: storedDataset(settingsData()),
      },
      draft: {
        name: "新名稱-CANARY",
        categoryKeys: [],
        inputTypeKey: null,
        outputTypeKeys: [],
        data: storedDataset(settingsData()),
      },
      outcome: null,
    });
    const view = renderAt(`${DETAIL}?task_id=T&tab=settings`);

    act(() => {
      view.result.current.selectSection("labeling");
    });
    startSettingsEdit(key, {
      section: "labeling",
      revision: "r1",
      base: { outputSettings: {}, itemNames: [] },
      draft: { outputSettings: {}, itemNames: [] },
      editor: { format: "yaml", text: "label: CANARY", status: "unapplied", loadedFileName: null },
      fileName: null,
      outcome: null,
    });
    act(() => {
      view.result.current.selectSection("review");
    });

    const query = new URLSearchParams(view.location().split("?")[1]);
    expect([...query.keys()]).toEqual(["task_id", "tab", "section"]);
    expect(decodeURIComponent(view.location())).not.toContain("CANARY");
  });
});
