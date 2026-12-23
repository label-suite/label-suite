/** Puts the real draft store on the label settings and renders the config tool card's host. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import {
  resetTaskNewDraft,
  setInputTypeKey,
  setOutputTypeKeys,
  setStep,
  setTaskNewOptions,
} from "../../task-new-draft-store";
import { OPTIONS_ZH } from "../../task-new-fixtures.test-helper";
import { ConfigToolsHost } from "./config-tools-host.test-helper";

/** Puts the store on the label settings with `keys` chosen and renders the host. */
export function renderConfigTools(
  keys: readonly string[],
  { inputType = "single_item", options = OPTIONS_ZH } = {},
) {
  resetTaskNewDraft();
  setTaskNewOptions(options);
  setInputTypeKey(inputType);
  setOutputTypeKeys(keys);
  setStep("labelConfig");
  render(<ConfigToolsHost options={options} />);
  return {
    user: userEvent.setup(),
    editor: () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "YAML / JSON 設定" }),
    save: () => screen.getByRole("button", { name: "儲存" }),
    next: () => screen.getByRole("button", { name: "下一步" }),
    notices: () => screen.getByRole("list", { name: "notices" }),
  };
}
