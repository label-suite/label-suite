/**
 * What the workspace does by itself when a read says that the reader's share
 * has changed (annotation-workspace-open design D3; api-contract
 * §畫面怎麼處理每一種回應). It holds no screen state: it is told what was read
 * and says what to do next. Every kind of reading again is allowed once, and
 * is allowed again only after the read it was for went well or the person asked
 * for it, so nothing is read in a circle.
 */
import { pageOf, type FrameAnswer } from "./workspace-rules";

/** The two parts that can fail on their own. */
export type CoursePart = "item" | "queue";

/** What the course can ask for. */
export interface CoursePorts {
  /** Reads the frame again, for the item of the address now. */
  askFrame: () => void;
  /** Reads the item of the address again. */
  readItem: () => void;
  /** Puts another item in the address. */
  moveTo: (datasetItemId: string) => void;
  /**
   * Shows the page of the left column a place is on. When all loaded pages go
   * first, `drops` is one more than the last time.
   */
  showPage: (page: number, drops: number) => void;
  /** The part has used up its reading again: it is a failure with Retry. */
  fail: (part: CoursePart) => void;
}

/** The course of one task, role and stage, from the page's mount to its end. */
export class WorkspaceCourse {
  /** The item of the address; set at once by a move, before the page is drawn again. */
  sample: string;
  /** The last item that was read well while it was in the address. */
  confirmed: string | null = null;
  /** The confirmed item he moved away from last; it stays in memory for the way back. */
  left: string | null = null;
  /** Which way the reader moves. */
  direction: -1 | 1 = 1;

  /** What may still be read again without being asked. */
  private readonly may = { item: true, queue: true, follow: true };
  /** The frame is being read because a read was refused or did not agree. */
  private asking = false;
  /** The loaded pages of the left column are of a share he no longer has. */
  private stale = false;
  /** The item that was refused and waits for the frame. */
  private refused: string | null = null;
  /** How often all loaded pages were dropped. */
  private drops = 0;
  /** The newest answer that was judged, or was there before the page. */
  private seen: number;

  constructor(sample: string, seen: number) {
    this.sample = sample;
    this.seen = seen;
  }

  /** A frame arrived. An answer that was judged before, or came out of the cache, changes nothing. */
  onFrame({ serial, asked, frame }: FrameAnswer, ports: CoursePorts): void {
    if (serial <= this.seen) return;
    this.seen = serial;
    const opened = frame.currentItem;
    if (opened === null) return;

    const here = asked === this.sample;
    if (!here && this.may.follow) {
      // It speaks of an item he has left: its place is no use, so ask about this one, once.
      this.may.follow = false;
      ports.askFrame();
      return;
    }
    this.asking = false;
    const moved = here && opened.datasetItemId !== this.sample;
    if (this.stale || moved) this.drops += 1;
    ports.showPage(pageOf(opened.position), this.drops);
    this.stale = false;
    if (here) this.may.follow = true;
    if (moved) {
      ports.moveTo(opened.datasetItemId);
    } else if (this.refused === this.sample) {
      this.may.item = false;
      ports.readItem();
    }
    this.refused = null;
  }

  /** The frame could not be read; whatever waited for it waits no more. */
  onFrameFailed(): void {
    this.asking = false;
    this.refused = null;
  }

  /** The item of the address or a page of the left column answered `404`. */
  onRefused(part: CoursePart, ports: CoursePorts): void {
    if (part === "item") this.refused = this.sample;
    this.askAgain(part, ports);
  }

  /**
   * The loaded left column was compared with the frame.
   *
   * @param agreed Whether they speak of the same share.
   * @param drops How often the pages had been dropped when these were read; older ones say nothing.
   * @param ports What the course can ask for.
   */
  onCompared(agreed: boolean, drops: number, ports: CoursePorts): void {
    if (this.asking || drops !== this.drops) return;
    if (agreed) this.may.queue = true;
    else this.askAgain("queue", ports);
  }

  /** The item of the address is in none of the loaded rows: only the frame knows its place. */
  onUnplaced(ports: CoursePorts): void {
    if (this.asking) return;
    if (!this.may.follow) {
      ports.fail("queue");
      return;
    }
    this.may.follow = false;
    ports.askFrame();
  }

  /** The item of the address was read well. */
  onConfirmed(): void {
    if (this.confirmed !== this.sample) this.left = this.confirmed;
    this.confirmed = this.sample;
    this.may.item = true;
  }

  /** The reader moved to another item himself. */
  onMoved(datasetItemId: string, direction: -1 | 1): void {
    this.sample = datasetItemId;
    this.direction = direction;
    this.may.item = true;
  }

  /** The reader pressed Retry. */
  onRetry(): void {
    this.may.item = true;
    this.may.queue = true;
    this.may.follow = true;
  }

  /** He asked for the left column again: every loaded page goes when the frame is back. */
  dropOnNextFrame(): void {
    this.stale = true;
  }

  private askAgain(part: CoursePart, ports: CoursePorts): void {
    if (this.asking) {
      this.stale = true;
      return;
    }
    if (!this.may[part]) {
      this.refused = null;
      ports.fail(part);
      return;
    }
    this.may[part] = false;
    this.stale = true;
    this.asking = true;
    ports.askFrame();
  }
}
