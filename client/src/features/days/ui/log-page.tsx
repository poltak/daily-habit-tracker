import { useMemo } from "react";
import { formatLogicalDate } from "@app/common/features/core/utils/logical-date";
import { useLogic } from "../../core/logic/use-logic.js";
import { useLogicState } from "../../core/logic/use-logic-state.js";
import { useFrontendApp } from "../../core/ui/frontend-app-context.js";
import { JournalLoadingShell } from "../../core/ui/journal-loading-shell.js";
import { MaterialIcon } from "../../core/ui/material-icon.js";
import { noticeText } from "../utils/journal-messages.js";
import { activityKey, goalKey, MOOD_KEY } from "../utils/selection-keys.js";
import { ActivitiesPanel } from "./activities-panel.js";
import { CatalogReloadNotice } from "./catalog-reload-notice.js";
import { GoalsPanel } from "./goals-panel.js";
import { useJournal } from "./journal-context.js";
import { MoodPanel } from "./mood-panel.js";
import { SaveBar } from "./save-bar.js";
import { ScrollTopLogic } from "./scroll-top-logic.js";

interface LogPageProps {
  onOpenGoal: (goalId: string) => void;
  onAddActivity: (groupId: string) => void;
}

function heading({
  selectedDate,
  today,
  yesterday,
}: {
  selectedDate: string;
  today: string;
  yesterday: string;
}): string {
  if (selectedDate === today) {
    return "How was your day?";
  }
  if (selectedDate === yesterday) {
    return "How was yesterday?";
  }
  return `How was ${formatLogicalDate({ date: selectedDate, style: "long" })}?`;
}

/** The daily entry: the mood, the goals, the activities, and the status bar. */
export function LogPage({ onOpenGoal, onAddActivity }: LogPageProps) {
  const app = useFrontendApp();
  const scrollDeps = useMemo(
    () => ({ storage: {}, services: { device: app.services.device }, api: {} }),
    [app],
  );
  const { logic: scrollTop, state: scrollState } = useLogic({
    LogicClass: ScrollTopLogic,
    deps: scrollDeps,
  });
  const { logic, state } = useJournal();
  const catalog = useLogicState(logic.plugins.catalog);
  const selection = useLogicState(logic.plugins.selection);
  const actions = useLogicState(logic.plugins.entryActions);
  const { selectedDate, loadedDate, loadDayState, draft, notice } = state;

  // The frame shows the loading shell until the first read of the catalog.
  if (!selectedDate) {
    return <JournalLoadingShell view="log" />;
  }

  const loading = loadDayState === "running";
  const ready = loadedDate === selectedDate;
  const saving = actions.saveState === "running";
  const deleting = actions.deleteState === "running";
  const formBusy = saving || deleting;
  const selecting = selection.pendingKeys.length > 0;
  const pendingKeys = new Set(selection.pendingKeys);
  const pendingMood = pendingKeys.has(MOOD_KEY);
  const pendingGoalIds = new Set(
    catalog.goals
      .filter((goal) => pendingKeys.has(goalKey(goal.id)))
      .map((goal) => goal.id),
  );
  const pendingActivityIds = new Set(
    catalog.activities
      .filter((activity) => pendingKeys.has(activityKey(activity.id)))
      .map((activity) => activity.id),
  );
  return (
    <>
      <CatalogReloadNotice />
      <fieldset className="log-form" disabled={formBusy} aria-busy={formBusy}>
        <legend className="sr-only">Daily entry form</legend>
        {selecting && (
          <output className="sr-only">
            Saving your mood or activity selection…
          </output>
        )}
        {formBusy && (
          <output className="sr-only">
            Daily entry form disabled while {deleting ? "deleting" : "saving"}.
          </output>
        )}
        <section className="hero-card">
          <div>
            <p className="eyebrow">Your daily check-in</p>
            <h1>{heading(state)}</h1>
            <p className="muted">Take a breath. Unclench.</p>
          </div>
        </section>
        {notice && (
          <output className={`notice ${notice.kind}`}>
            {noticeText(notice)}
          </output>
        )}
        {!loading && !ready && (
          <button
            type="button"
            className="secondary-button"
            onClick={() => void logic.chooseDate({ logicalDate: selectedDate })}
          >
            Retry day
          </button>
        )}
        <div className="log-side">
          <MoodPanel
            moods={catalog.moods}
            chosenMoodId={draft.moodId}
            busy={loading || pendingMood}
            unavailable={loading || !ready || pendingMood}
            onChoose={(moodId) => void logic.toggleMood({ moodId })}
          />
          <GoalsPanel
            goals={catalog.goals}
            activities={catalog.activities}
            completedGoalIds={draft.completedGoalIds}
            pendingGoalIds={pendingGoalIds}
            loading={loading || !ready}
            onOpen={onOpenGoal}
            onToggle={(goalId) => void logic.toggleGoal({ goalId })}
          />
        </div>
        <ActivitiesPanel
          groups={catalog.groups}
          activities={catalog.activities}
          selectedActivityIds={draft.activityIds}
          query={state.activityQuery}
          openGroupIds={state.openGroupIds}
          pendingActivityIds={pendingActivityIds}
          loading={loading}
          unavailable={loading || !ready}
          onQueryChange={(query) => logic.setActivityQuery({ query })}
          onToggle={(activityId) => void logic.toggleActivity({ activityId })}
          onGroupOpen={(input) => logic.setGroupOpen(input)}
          onAddActivity={onAddActivity}
        />
      </fieldset>
      <SaveBar
        logicalDate={selectedDate}
        activityCount={draft.activityIds.length}
        saved={state.entry !== null}
        deleting={deleting}
        blocked={!ready || loading || selecting || saving}
        onDelete={() => void logic.deleteEntry()}
      />
      {scrollState.visible && (
        <button
          type="button"
          className="scroll-top-button"
          onClick={() => scrollTop.scrollToTop()}
        >
          <MaterialIcon name="arrow_upward" />
          <span>Back to top</span>
        </button>
      )}
    </>
  );
}
