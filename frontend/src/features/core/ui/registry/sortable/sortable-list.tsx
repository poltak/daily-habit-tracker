import { useId } from "react";
import type { CSSProperties, JSX as ReactJSX, ReactNode } from "react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import type { Announcements, UniqueIdentifier } from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { Button } from "../../coss/button.js";
import { cn } from "../../coss/lib/utils.js";

declare global {
  namespace JSX {
    type Element = ReactJSX.Element;
    type IntrinsicElements = ReactJSX.IntrinsicElements;
  }
}

export interface SortableListProps<Item> {
  items: Item[];
  getId: (item: Item) => UniqueIdentifier;
  renderItem: (item: Item) => ReactNode;
  onReorder: (items: Item[]) => void;
  label?: string;
}

export function SortableList<Item>({
  items,
  getId,
  renderItem,
  onReorder,
  label = "Sortable list",
}: SortableListProps<Item>) {
  const contextId = useId();
  const ids = items.map(getId);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const position = (id: UniqueIdentifier) => ids.indexOf(id) + 1;
  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      `Picked up ${active.id}, position ${position(active.id)} of ${ids.length}.`,
    onDragOver: ({ active, over }) =>
      over
        ? `${active.id} moved to position ${position(over.id)} of ${ids.length}.`
        : `${active.id} is outside the list.`,
    onDragEnd: ({ active, over }) =>
      over
        ? `Dropped ${active.id} at position ${position(over.id)} of ${ids.length}.`
        : `Dropped ${active.id}. The order did not change.`,
    onDragCancel: ({ active }) =>
      `Cancelled moving ${active.id}. The order did not change.`,
  };

  return (
    <DndContext
      id={contextId}
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis]}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable:
            "To pick up an item, press Space. Use the up and down arrow keys to move it. Press Space to drop it, or Escape to cancel.",
        },
      }}
      onDragEnd={({ active, over }) => {
        if (!over || active.id === over.id) {
          return;
        }
        const from = ids.indexOf(active.id);
        const to = ids.indexOf(over.id);
        if (from !== -1 && to !== -1) {
          onReorder(arrayMove(items, from, to));
        }
      }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul aria-label={label} className="flex flex-col gap-2">
          {items.map((item) => (
            <SortableListItem key={getId(item)} id={getId(item)}>
              {renderItem(item)}
            </SortableListItem>
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function SortableListItem({
  id,
  children,
}: {
  id: UniqueIdentifier;
  children: ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });
  const style = {
    "--sortable-transform": CSS.Transform.toString(transform),
    "--sortable-transition": transition,
  } as CSSProperties;
  return (
    <li
      ref={setNodeRef}
      style={style}
      className={cn(
        "relative flex items-center gap-2 rounded-lg border bg-card p-2 text-sm transform-(--sortable-transform) transition-(--sortable-transition)",
        isDragging && "z-10 opacity-64",
      )}
    >
      <Button
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        variant="ghost"
        size="icon"
        className="touch-none text-muted-foreground"
        aria-label={`Move ${id}`}
      >
        <GripVertical aria-hidden="true" />
      </Button>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}
