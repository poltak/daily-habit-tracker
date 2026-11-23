import type { ReactNode } from "react";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../../coss/empty.js";
import { cn } from "../../coss/lib/utils.js";

export interface EmptyStateProps {
  /** An icon element, shown on the stacked-cards tile above the title. */
  icon?: ReactNode;
  title: ReactNode;
  /** Wraps anywhere, so long words such as error identifiers stay inside. */
  description?: ReactNode;
  /** Buttons and other actions under the text. */
  actions?: ReactNode;
  /** `compact` uses less padding, for side panels, lists and small surfaces. */
  size?: "default" | "compact";
  className?: string;
}

/**
 * An empty, error or not-yet-available state: optional icon, title, optional
 * description and optional actions, in the stock coss `Empty` composition.
 */
export function EmptyState({
  icon,
  title,
  description,
  actions,
  size = "default",
  className,
}: EmptyStateProps) {
  return (
    <Empty
      data-size={size}
      className={cn(size === "compact" && "gap-4 py-6 md:py-6", className)}
    >
      <EmptyHeader>
        {icon != null ? <EmptyMedia variant="icon">{icon}</EmptyMedia> : null}
        <EmptyTitle>{title}</EmptyTitle>
        {description != null ? (
          <EmptyDescription className="wrap-anywhere">
            {description}
          </EmptyDescription>
        ) : null}
      </EmptyHeader>
      {actions != null ? <EmptyContent>{actions}</EmptyContent> : null}
    </Empty>
  );
}
