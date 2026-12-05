import { formatLogicalDate } from "@app/common/features/core/utils/logical-date";

interface SaveBarProps {
  logicalDate: string;
  activityCount: number;
  saved: boolean;
  deleting: boolean;
  /** True while the day is not ready, or a change waits for the server. */
  blocked: boolean;
  onDelete: () => void;
}

export function SaveBar({
  logicalDate,
  activityCount,
  saved,
  deleting,
  blocked,
  onDelete,
}: SaveBarProps) {
  const busy = deleting || blocked;
  return (
    <div className="save-bar" aria-busy={busy}>
      <div>
        <strong>
          {saved ? "Your entry is saved" : "Pick a mood to log this day"}
        </strong>
        <span>
          {formatLogicalDate({ date: logicalDate, style: "friendly" })} ·{" "}
          {activityCount} {activityCount === 1 ? "activity" : "activities"}
        </span>
      </div>
      {saved && (
        <div className="save-actions">
          <button
            type="button"
            className="ghost-button danger compact-button"
            disabled={busy}
            aria-busy={deleting}
            onClick={onDelete}
          >
            {deleting ? "Deleting…" : "Delete"}
          </button>
        </div>
      )}
    </div>
  );
}
