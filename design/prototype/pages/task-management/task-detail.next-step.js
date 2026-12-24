/* task-detail.next-step.js
 * 「下一步」卡片：未滿足的條件帶你去處理（規格 03-03 §未滿足的條件帶你去處理、Q125，#1413）。
 * 由 task-detail.html 呼叫；文案在那一頁的 I18N。審核員看不到條件清單，所以也沒有連結。
 *
 * 示範狀態（網址參數，不帶時畫面不變，只改這一頁的記憶體）：
 *   sim_reviewers=none              任務裡沒有審核員
 *   sim_reviewers=unselected        任務裡有兩位審核員，都沒有勾選
 *   sim_reviewers=arbiters          兩位裡勾選了一位，他也是仲裁者
 *   sim_reviewers=account_disabled  兩位裡勾選了一位，他的平台帳號已停用
 *   sim_reviewers=account_deleted   只有一位，已勾選，他的平台帳號已刪除
 *   sim_sampling=all                每回合抽樣筆數等於總筆數
 */

/* ── 誰能審核 ─────────────────────────────────────────────────────
   任務裡啟用中的審核員，扣掉平台帳號已停用或刪除的人（`accountStatus`，沒寫就是啟用）。畫面只寫人數，不提帳號，也不說原本有誰。 */
function getAbleReviewerIds(ids) {
  var able = getActiveReviewerMembers().filter(function(member) { return (member.accountStatus || 'active') === 'active'; }).map(function(member) { return member.id; });
  return ids ? ids.filter(function(id) { return able.indexOf(id) >= 0; }) : able;
}

/* 還差幾位審核員。發布被擋的通知只說這一句（§試標回合與修訂紀錄 第 23 條，#1450）；怎麼處理寫在卡片上。 */
function countReviewerGap(gap) { return interpolate(t('memberGapReviewerTpl'), { count: gap }); }

/* 名冊裡沒有能審核的人時，卡片怎麼說。「已有 N 位」只在草稿寫；離開草稿後審核設定不能改，
   當初沒勾選的人要移除後重新加入才會排進名冊。 */
function describeReviewerGap(gap) {
  var unselected = getAbleReviewerIds().length;
  var short = countReviewerGap(gap);
  if (!unselected) return short;
  if (TASK_DATA.status === 'draft') return interpolate(t('reviewersUnselectedTpl'), { count: unselected });
  return short + t('reviewersRejoinNote');
}

/* ── 連結 ───────────────────────────────────────────────────────── */
/* `section` 是設定分頁的區塊；基本資料是預設的那一個，不寫進網址（§網址與畫面狀態同步 第 5 條，#1450）。 */
var NEXT_STEP_PLACES = {
  basic: { tab: 'settings', section: 'basic', labelKey: 'goToBasic' },
  sampling: { tab: 'settings', section: 'sampling', labelKey: 'goToSampling' },
  review: { tab: 'settings', section: 'review', labelKey: 'goToReview' },
  members: { tab: 'member-management', labelKey: 'goToMembers' },
  progress: { tab: 'annotation-progress', labelKey: 'goToProgress' }
};

function nextStepLinkHtml(place) {
  var target = NEXT_STEP_PLACES[place];
  var params = new URLSearchParams(window.location.search);
  params.set('tab', target.tab);
  if (target.section && target.section !== 'basic') params.set('section', target.section); else params.delete('section');
  return '<a class="next-step-go" data-place="' + place + '" href="?' + escapeHtml(params.toString()) + '">' + escapeHtml(t(target.labelKey)) + '</a>';
}

/* 草稿的資料池那一列：資料集的問題到基本資料，抽樣筆數太大到抽樣設定。離開草稿後沒有連結。 */
function draftPoolLinkHtml(poolKey) {
  return nextStepLinkHtml(poolKey === 'draftPoolEmptyReason' ? 'sampling' : 'basic');
}

/* 草稿時，有人可以勾選、或勾選的都是仲裁者，到審核設定；其餘到成員管理。 */
function reviewerLinkHtml() {
  return nextStepLinkHtml(TASK_DATA.status === 'draft' && getAbleReviewerIds().length ? 'review' : 'members');
}

/* 品質指標還在算，別頁處理不了。 */
function completionLinkHtml(key) {
  return key === 'quality-metrics' ? '' : nextStepLinkHtml('progress');
}

/* 效果和自己點分頁、選區塊一樣：按上一頁回到概覽。連結跟著概覽一起收起，焦點放到那個分頁。
   要另開頁籤（按著 Ctrl、Command 或 Shift）時照瀏覽器的做法。 */
document.addEventListener('click', function(event) {
  var link = event.target.closest && event.target.closest('.next-step-go');
  if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  var target = NEXT_STEP_PLACES[link.getAttribute('data-place')];
  var tabButton = document.getElementById(TAB_BUTTON_IDS[target.tab]);
  tabButton.click();
  if (state.activeTab !== target.tab) return;
  if (target.section) selectSettingsSection(target.section);
  tabButton.focus();
});

/* ── 示範狀態 ── */
function applyNextStepDemo(params) {
  if (params.get('sim_sampling') === 'all') TASK_DATA.samplingValue = TASK_DATA.datasetTotal;
  var demo = params.get('sim_reviewers');
  if (['none', 'unselected', 'arbiters', 'account_disabled', 'account_deleted'].indexOf(demo) < 0) return;
  var first = getActiveReviewerMembers()[0];
  TASK_DATA.reviewerIds = demo === 'none' || demo === 'unselected' ? [] : [first.id];
  TASK_DATA.arbiterIds = demo === 'arbiters' ? [first.id] : [];
  var kept = demo === 'none' ? [] : getActiveReviewerMembers().slice(0, demo === 'account_deleted' ? 1 : 2);
  TASK_MEMBERS = TASK_MEMBERS.filter(function(member) { return member.taskRole !== 'reviewer' || kept.indexOf(member) >= 0; });
  if (demo === 'account_disabled') first.accountStatus = 'disabled';
  if (demo === 'account_deleted') first.accountStatus = 'deleted';
}
