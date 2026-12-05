import { Logic, type TaskState } from "@app/common/features/core/logic/logic";
import type { ActivityGroup } from "@app/common/features/catalog/types";
import type { FrontendLogicProps } from "../../core/logic/types.js";
import { failureMessage } from "../../core/logic/failure-message.js";
import type { App } from "../../core/types.js";
import { LeaveLockPlugin } from "../../core/ui/leave-lock-plugin.js";
import { PageNoticePlugin } from "../../core/ui/page-notice-plugin.js";
import type { Notice } from "../../days/types.js";
import type { CatalogReader, NoticeTarget } from "../types.js";
import { resolveActiveGroupId } from "../utils/active-group.js";

type AddActivityProps = FrontendLogicProps<never, "device", "catalog"> &
  Pick<App, "catalogEvents" | "navigationLockEvents" | "pageNoticeEvents"> & {
    catalog: CatalogReader;
    /** The group from the address, if it names one. */
    requestedGroupId: string | undefined;
    /** The page that opened the form, and that shows the notice after the add. */
    returnTo: NoticeTarget;
  };

const DEFAULT_ICON = "category";

interface AddActivityState {
  groups: ActivityGroup[];
  name: string;
  /** The group that the owner picked. Empty until the owner picks one. */
  pickedGroupId: string;
  icon: string;
  iconPickerOpen: boolean;
  adding: boolean;
  notice: Notice | null;
  loadGroupsState: TaskState;
  loadGroupsError: string | null;
}

/** The form that adds one activity to a group. */
export class AddActivityLogic extends Logic<
  AddActivityProps,
  AddActivityState,
  never,
  {
    leaveLock: LeaveLockPlugin;
    pageNotice: PageNoticePlugin;
  }
> {
  constructor(deps: AddActivityProps) {
    super({
      deps,
      plugins: {
        leaveLock: (pluginDeps) =>
          new LeaveLockPlugin({
            navigationLockEvents: pluginDeps.navigationLockEvents,
            reason: "activity",
          }),
        pageNotice: (pluginDeps) =>
          new PageNoticePlugin({
            pageNoticeEvents: pluginDeps.pageNoticeEvents,
          }),
      },
      initialState: {
        groups: [],
        name: "",
        pickedGroupId: "",
        icon: DEFAULT_ICON,
        iconPickerOpen: false,
        adding: false,
        notice: null,
        loadGroupsState: "pristine",
        loadGroupsError: null,
      },
    });
  }

  protected override async onInitialize(): Promise<void> {
    this.registerCleanup(
      this.subscribe(() => {
        this.plugins.leaveLock.update({ busy: this.state.adding });
        this.plugins.pageNotice.follow({ notice: this.state.notice });
      }),
    );
    const { catalog } = this.deps;
    this.registerCleanup(catalog.holdCatalog());
    await this.executeTask("loadGroups", async () => {
      await catalog.ensureCatalog();
      if (catalog.state.loadCatalogState !== "success") {
        throw new Error(
          catalog.state.loadCatalogError ??
            "Could not connect to your journal.",
        );
      }
      this.setState({ groups: catalog.state.groups });
    });
  }

  /** The group that the form adds to. */
  get groupId(): string {
    return resolveActiveGroupId({
      groups: this.state.groups,
      requestedId: this.state.pickedGroupId || this.deps.requestedGroupId,
    });
  }

  setName({ name }: { name: string }): void {
    this.setState({ name });
  }

  chooseGroup({ groupId }: { groupId: string }): void {
    this.setState({ pickedGroupId: groupId });
  }

  openIconPicker(): void {
    this.setState({ iconPickerOpen: true });
  }

  closeIconPicker(): void {
    this.setState({ iconPickerOpen: false });
  }

  chooseIcon({ icon }: { icon: string }): void {
    this.setState({ icon, iconPickerOpen: false });
  }

  /** Adds the activity, and calls `onAdded` when it is added. */
  async submit({ onAdded }: { onAdded: () => void }): Promise<void> {
    if (await this.add()) {
      onAdded();
    }
  }

  /** True when the activity is added. */
  async add(): Promise<boolean> {
    const { groupId } = this;
    const name = this.state.name.trim();
    if (this.state.adding) {
      return false;
    }
    if (!name) {
      this.setState({
        notice: { kind: "error", text: "Activity name is required." },
      });
      return false;
    }
    if (!groupId) {
      this.setState({
        notice: {
          kind: "error",
          text: "Create an active activity group before adding an activity.",
        },
      });
      return false;
    }
    if (!this.deps.services.device.isOnline()) {
      this.setState({
        notice: {
          kind: "error",
          text: "You’re offline. Reconnect before adding an activity.",
        },
      });
      return false;
    }
    this.setState({
      adding: true,
      notice: { kind: "info", text: "Adding activity…" },
    });
    try {
      await this.deps.catalog.createActivity({
        name,
        groupId,
        icon: this.state.icon,
      });
    } catch (error) {
      this.setState({
        adding: false,
        notice: { kind: "error", text: failureMessage(error) },
      });
      return false;
    }
    this.setState({ adding: false, notice: null });
    // oxlint-disable-next-line architecture/logic-signal -- The server created the activity, so the other pages must learn of it also after cleanup.
    this.deps.catalogEvents.emitDetached({
      type: "catalogChanged",
      notice: { target: this.deps.returnTo, text: "Activity added." },
    });
    return true;
  }
}
