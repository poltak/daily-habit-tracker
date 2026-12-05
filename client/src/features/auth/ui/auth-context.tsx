import { useGlobalPlugin } from "../../core/ui/global-logic-provider.js";

/** The session of the owner. GlobalLogicProvider in `main.tsx` owns it. */
export function useAuth() {
  return useGlobalPlugin("auth");
}
