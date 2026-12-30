/**
 * The order of the workspace's own readings (annotation-workspace-open
 * api-contract §畫面怎麼處理每一種回應 「重讀都有次數上限」): the cases that need an
 * exact order of answers. The rest is proved through the hook.
 */
import { describe, expect, it, vi } from "vitest";

import { WorkspaceCourse, type CoursePorts } from "./workspace-course";
import type { FrameAnswer } from "./workspace-rules";

function answer(serial: number, asked: string, opened: string, position = 1): FrameAnswer {
  return {
    serial,
    asked,
    askedAt: serial,
    frame: {
      taskName: "CANARY-任務",
      outputTypes: [],
      itemNames: [],
      itemCount: 200,
      submittedCount: 0,
      guidelineText: "",
      guidelineId: null,
      guidelineFiles: [],
      guidelineConfirmationRequired: false,
      cycleNo: 1,
      roundNo: 1,
      currentItem: { datasetItemId: opened, position },
    },
  };
}

function ports() {
  return {
    askFrame: vi.fn<CoursePorts["askFrame"]>(),
    readItem: vi.fn<CoursePorts["readItem"]>(),
    moveTo: vi.fn<CoursePorts["moveTo"]>(),
    showPage: vi.fn<CoursePorts["showPage"]>(),
    fail: vi.fn<CoursePorts["fail"]>(),
  };
}

describe("WorkspaceCourse", () => {
  it("judges an answer once, and one that was there before the page not at all", () => {
    const course = new WorkspaceCourse("a", 4);
    const to = ports();

    course.onFrame(answer(4, "a", "b"), to);
    expect(to.moveTo).not.toHaveBeenCalled();
    course.onFrame(answer(5, "a", "b"), to);
    course.onFrame(answer(5, "a", "b"), to);
    expect(to.moveTo).toHaveBeenCalledExactlyOnceWith("b");
  });

  it("never moves him by an answer about an item he has left, however often that happens", () => {
    const course = new WorkspaceCourse("a", 0);
    const to = ports();

    course.onMoved("b", 1);
    course.onFrame(answer(1, "a", "x"), to);
    expect(to.askFrame).toHaveBeenCalledTimes(1);
    // He moved on again while that was read: no third reading, and still no move.
    course.onMoved("c", 1);
    course.onFrame(answer(2, "b", "x", 60), to);
    expect(to.askFrame).toHaveBeenCalledTimes(1);
    expect(to.moveTo).not.toHaveBeenCalled();
    expect(to.showPage).toHaveBeenCalledWith(1, 0);

    // His item is not on that page: the column fails, and nothing is read for it.
    course.onUnplaced(to);
    expect(to.fail).toHaveBeenCalledExactlyOnceWith("queue");
    expect(to.askFrame).toHaveBeenCalledTimes(1);
  });

  it("asks the frame once for two refusals at the same time", () => {
    const course = new WorkspaceCourse("a", 0);
    const to = ports();

    course.onRefused("item", to);
    course.onRefused("queue", to);
    expect(to.askFrame).toHaveBeenCalledTimes(1);
    expect(to.fail).not.toHaveBeenCalled();

    course.onFrame(answer(1, "a", "a"), to);
    expect(to.showPage).toHaveBeenCalledWith(0, 1);
    expect(to.readItem).toHaveBeenCalledTimes(1);
  });

  it("fails the item the second time, and Retry gives it one more round", () => {
    const course = new WorkspaceCourse("a", 0);
    const to = ports();
    course.onRefused("item", to);
    course.onFrame(answer(1, "a", "a"), to);
    course.onRefused("item", to);
    expect(to.fail).toHaveBeenCalledExactlyOnceWith("item");

    course.onRetry();
    course.onRefused("item", to);
    expect(to.askFrame).toHaveBeenCalledTimes(2);
  });

  it("forgets what waited for a frame that could not be read", () => {
    const course = new WorkspaceCourse("a", 0);
    const to = ports();
    course.onRefused("item", to);
    course.onFrameFailed();

    course.onRetry();
    course.onFrame(answer(1, "a", "a"), to);
    expect(to.readItem).not.toHaveBeenCalled();
  });

  it("does not compare pages that were read before the last drop, nor while the frame is asked", () => {
    const course = new WorkspaceCourse("a", 0);
    const to = ports();
    course.onFrame(answer(1, "a", "b"), to);

    course.onCompared(false, 0, to);
    expect(to.askFrame).not.toHaveBeenCalled();
    course.onCompared(false, 1, to);
    expect(to.askFrame).toHaveBeenCalledTimes(1);
    course.onCompared(false, 1, to);
    course.onUnplaced(to);
    expect(to.askFrame).toHaveBeenCalledTimes(1);
  });
});
