import type { ErrorFilters } from "../storage/types.js";
import { Logic } from "@app/common/features/core/logic/logic";
import type { ErrorReport } from "@app/common/features/core/errors/types";
import { AppError } from "../../core/errors/app-error.js";
import type { BackendLogicProps } from "../../core/logic/types.js";

type ErrorsProps = BackendLogicProps<"errors", "clock">;

export class ErrorsLogic extends Logic<ErrorsProps, Record<string, never>> {
  constructor(deps: ErrorsProps) {
    super({ deps, initialState: {} });
  }

  list(filters: ErrorFilters) {
    return this.deps.storage.errors.list(filters);
  }

  capture(report: ErrorReport) {
    return this.deps.storage.errors.capture({
      id: crypto.randomUUID(),
      now: this.deps.services.clock.now(),
      report,
    });
  }

  resolve({ key }: { key: string }) {
    return this.deps.storage.errors.resolve({
      key,
      now: this.deps.services.clock.now(),
    });
  }

  async dismiss({ id }: { id: string }) {
    const error = await this.deps.storage.errors.dismiss({
      id,
      now: this.deps.services.clock.now(),
    });
    if (!error) {
      throw new AppError({
        code: "NOT_FOUND",
        message: "This open error does not exist",
      });
    }
    return error;
  }
}
