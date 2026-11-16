import {
  Card,
  CardDescription,
  CardHeader,
  CardPanel,
  CardTitle,
} from "../../core/ui/coss/card.js";
import { ChatMessage } from "../../core/ui/coss/chat/chat-message.js";
import { ChatMessageText } from "../../core/ui/coss/chat/chat-message-text.js";
import { ChatTypingIndicator } from "../../core/ui/coss/chat/chat-typing-indicator.js";
import { SortableList } from "../../core/ui/registry/sortable/sortable-list.js";
import { useLogicInstance } from "../../core/logic/use-logic.js";
import type { ComponentLibraryLogic } from "./component-library-logic.js";

export function StandardPartExamples({
  logic,
}: {
  logic: ComponentLibraryLogic;
}) {
  const state = useLogicInstance(logic);
  return (
    <>
      <section aria-label="Chat">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Chat</h2>
            </CardTitle>
            <CardDescription>
              Stock coss messages and typing indicator.
            </CardDescription>
          </CardHeader>
          <CardPanel className="flex flex-col gap-4">
            <ChatMessage side="incoming" author="Ada">
              <ChatMessageText text="The draft is ready for review." />
            </ChatMessage>
            <ChatMessage side="outgoing">
              <ChatMessageText text="I will review it today." />
            </ChatMessage>
            <ChatTypingIndicator label="Ada is typing" />
          </CardPanel>
        </Card>
      </section>
      <section aria-label="Sortable list">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Sortable list</h2>
            </CardTitle>
            <CardDescription>
              Drag a handle, or focus it and press Space. Use the arrow keys to
              move the item, then press Space to drop it.
            </CardDescription>
          </CardHeader>
          <CardPanel>
            <SortableList
              items={state.sortableItems}
              getId={(item) => item.toLowerCase()}
              getLabel={(item) => item}
              renderItem={(item) => item}
              onReorder={(items) => logic.reorderItems(items)}
              label="Publishing steps"
            />
          </CardPanel>
        </Card>
      </section>
    </>
  );
}
