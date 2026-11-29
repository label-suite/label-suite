// Fixture for scripts/tests/check-scenario-coverage.test.mjs; never run by Playwright.
test("[01-01-S01] 登入頁顯示完整的登入入口", async () => {});

for (const { mail, tag } of [
  { mail: false, tag: "[01-01-S07]" },
  { mail: true, tag: "[01-01-S08]" },
]) {
  test(`${tag} Google 登入 (mail: ${mail})`, async () => {});
}
