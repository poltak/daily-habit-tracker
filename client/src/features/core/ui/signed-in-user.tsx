import { useOutletContext } from "react-router";

/** What the protected layout in `routes.tsx` supplies to the page in its outlet. */
export interface ProtectedPageContext {
  user: { id: string };
}

export function useSignedInUser(): ProtectedPageContext["user"] {
  return useOutletContext<ProtectedPageContext>().user;
}
