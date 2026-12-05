import { Logic } from "@app/common/features/core/logic/logic";
import type { FrontendLogicProps } from "../../core/logic/types.js";

type ScrollTopProps = FrontendLogicProps<never, "device">;

interface ScrollTopState {
  visible: boolean;
}

const SHOW_AFTER_SCROLL_Y = 240;

/** Tracks whether the page has scrolled past the top controls and can jump back up. */
export class ScrollTopLogic extends Logic<ScrollTopProps, ScrollTopState> {
  constructor(deps: ScrollTopProps) {
    super({
      deps,
      initialState: {
        visible: deps.services.device.scrollY() >= SHOW_AFTER_SCROLL_Y,
      },
    });
  }

  protected override async onInitialize(): Promise<void> {
    const { device } = this.deps.services;
    this.update();
    this.registerCleanup(device.listenScroll(() => this.update()));
  }

  scrollToTop(): void {
    this.deps.services.device.scrollToTop({ smooth: true });
  }

  private update(): void {
    const visible = this.deps.services.device.scrollY() >= SHOW_AFTER_SCROLL_Y;
    if (visible !== this.state.visible) {
      this.setState({ visible });
    }
  }
}
