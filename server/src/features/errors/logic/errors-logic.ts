import type { ErrorFilters } from "../storage/types.js";
import { Logic } from "@app/common/features/core/logic/logic";
import type { ErrorReport } from "@app/common/features/core/errors/types";
import type { AuthUser } from "../../auth/services/types.js";
import { AppError } from "../../core/errors/app-error.js";
import type { BackendLogicProps } from "../../core/logic/types.js";

export class ErrorsLogic extends Logic<
  BackendLogicProps<"errors">,
  Record<string, never>
> {
  constructor(deps: BackendLogicProps<"errors">) {
    super({ deps, initialState: {} });
  }

  list({ user, ...filters }: ErrorFilters & { user: AuthUser }) {
    return this.deps.storage.errors.list({ ...filters, userId: user.id });
  }

  capture({ user, ...report }: ErrorReport & { user: AuthUser }) {
    return this.deps.storage.errors.capture({ ...report, userId: user.id });
  }

  resolve({ user, key }: { user: AuthUser; key: string }) {
    return this.deps.storage.errors.resolve({ userId: user.id, key });
  }

  async dismiss({ user, id }: { user: AuthUser; id: string }) {
    const error = await this.deps.storage.errors.dismiss({
      userId: user.id,
      id,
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
