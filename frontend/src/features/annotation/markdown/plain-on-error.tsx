import { Component, type ReactNode } from "react";

/** Props of {@link PlainOnError}. */
export interface PlainOnErrorProps {
  /** What stands there when the children cannot be shown. */
  plain: ReactNode;
  /** What may fail while it is loaded or drawn. */
  children: ReactNode;
}

/** Shows `plain` in the place of children that fail; what is around them goes on. */
export class PlainOnError extends Component<PlainOnErrorProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.plain : this.props.children;
  }
}
