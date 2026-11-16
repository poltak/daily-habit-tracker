import { TriangleAlertIcon } from "lucide-react";
import { isOpenError } from "../../../../errors/types.js";
import { useLogicInstance } from "../../../logic/use-logic.js";
import { useErrors } from "../../error-tracking-provider.js";
import { Badge } from "../../coss/badge.js";
import { Button } from "../../coss/button.js";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "../../coss/sidebar.js";

export function ErrorsSidebarEntry() {
  const logic = useErrors();
  const state = useLogicInstance(logic);
  const { setOpenMobile } = useSidebar();
  const count = state.errors.filter(isOpenError).length;
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          render={<Button variant="ghost" />}
          className="justify-start"
          aria-label={
            count > 0 ? `Error history, ${count} open` : "Error history"
          }
          tooltip="Error history"
          onClick={() => {
            setOpenMobile(false);
            logic.setListOpen(true);
          }}
        >
          <TriangleAlertIcon aria-hidden="true" />
          {count > 0 && <Badge variant="warning">{count}</Badge>}
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
