import { Tooltip, TooltipTrigger, TooltipPopup } from "../../coss/tooltip.js";
import { TriangleAlertIcon } from "lucide-react";
import { isOpenError } from "./types.js";
import { useLogicInstance } from "../../../logic/use-logic.js";
import { useErrors } from "./error-tracking-provider.js";
import { Badge } from "../../coss/badge.js";
import { Button } from "../../coss/button.js";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuBadge,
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
        <Tooltip>
          <TooltipTrigger
            render={
              <SidebarMenuButton
                render={<Button variant="ghost" />}
                className="justify-start"
                aria-label={`Error history, ${count} open`}
                onClick={() => {
                  setOpenMobile(false);
                  logic.setListOpen(true);
                }}
              >
                <TriangleAlertIcon aria-hidden="true" />
              </SidebarMenuButton>
            }
          />
          <TooltipPopup>Error history</TooltipPopup>
        </Tooltip>
        {count > 0 && (
          <SidebarMenuBadge aria-label="Open error count">
            <Badge variant="warning">{count}</Badge>
          </SidebarMenuBadge>
        )}
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
