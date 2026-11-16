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
    <>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton
            render={<Button variant="ghost" />}
            className="w-fit"
            aria-label="Error history"
            tooltip="Error history"
            onClick={() => {
              setOpenMobile(false);
              logic.setListOpen(true);
            }}
          >
            <TriangleAlertIcon aria-hidden="true" />
            <span className="sr-only">Error history</span>
            {count > 0 && (
              <Badge variant="warning" aria-label={`${count} open errors`}>
                {count}
              </Badge>
            )}
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </>
  );
}
