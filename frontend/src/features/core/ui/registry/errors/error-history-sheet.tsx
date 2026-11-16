import { CircleXIcon } from "lucide-react";
import { useLogicInstance } from "../../../logic/use-logic.js";
import type { ErrorsLogic } from "./errors-logic.js";
import { Alert, AlertAction, AlertDescription } from "../../coss/alert.js";
import { Button } from "../../coss/button.js";
import {
  Sheet,
  SheetDescription,
  SheetHeader,
  SheetPanel,
  SheetPopup,
  SheetTitle,
} from "../../coss/sheet.js";
import { Spinner } from "../../coss/spinner.js";
import { ErrorHistory } from "./error-history.js";

export function ErrorHistorySheet({ logic }: { logic: ErrorsLogic }) {
  const state = useLogicInstance(logic);
  return (
    <Sheet
      open={state.listOpen}
      onOpenChange={(open) => logic.setListOpen(open)}
    >
      <SheetPopup className="sm:max-w-3xl">
        <SheetHeader>
          <SheetTitle>Error history</SheetTitle>
          <SheetDescription>
            Review errors from your account. Only you can see these details.
          </SheetDescription>
        </SheetHeader>
        <SheetPanel>
          <div className="flex min-w-0 flex-col gap-4">
            {state.loadState === "running" && (
              <output className="flex items-center gap-2 text-sm">
                <Spinner aria-hidden="true" />
                Loading error history…
              </output>
            )}
            {(state.loadError || state.syncError) && (
              <Alert variant="error">
                <CircleXIcon aria-hidden="true" />
                <AlertDescription>
                  {state.syncError
                    ? `The server did not save this change. ${state.syncError}`
                    : state.loadError}
                </AlertDescription>
                <AlertAction>
                  <Button
                    size="sm"
                    variant="outline"
                    loading={
                      state.loadState === "running" ||
                      state.syncState === "running"
                    }
                    onClick={() => {
                      void logic.load();
                    }}
                  >
                    Reload history
                  </Button>
                </AlertAction>
              </Alert>
            )}
            {state.retryError && state.retryKey && (
              <Alert variant="error">
                <CircleXIcon aria-hidden="true" />
                <AlertDescription>{state.retryError}</AlertDescription>
                <AlertAction>
                  <Button
                    size="sm"
                    variant="outline"
                    loading={state.retryState === "running"}
                    onClick={() => {
                      if (state.retryKey) {
                        void logic.retry(state.retryKey);
                      }
                    }}
                  >
                    Try again
                  </Button>
                </AlertAction>
              </Alert>
            )}
            <ErrorHistory
              errors={state.errors}
              retryKeys={state.retryKeys}
              busyKey={state.retryState === "running" ? state.retryKey : null}
              busy={
                state.syncState === "running" || state.retryState === "running"
              }
              onDismiss={(id) => {
                void logic.dismiss(id);
              }}
              onRetry={(key) => {
                void logic.retry(key);
              }}
            />
          </div>
        </SheetPanel>
      </SheetPopup>
    </Sheet>
  );
}
